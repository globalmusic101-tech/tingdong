import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';

const ranges = new Set(JSON.parse(readFileSync(new URL('./usage-ranges.json', import.meta.url), 'utf8')));
const modes = new Set(['bible', 'translate', 'prompter']);
const platforms = new Set(['web', 'mac']);
const allowedOrigin = 'https://tingdong-liart.vercel.app';
const MONTHLY_BATCH_LIMIT = 125;
const MAX_BLOB_BYTES = 1024 * 1024;

export function dateParts(now = new Date()) {
  const iso = new Date(now.getTime() + 9 * 3600000).toISOString();
  return { day: iso.slice(0, 10), month: iso.slice(0, 7) };
}
export function previousMonth(month) {
  const [year, m] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 2, 1)).toISOString().slice(0, 7);
}
export function ttlForMonth(month, now = Date.now()) {
  const [year, m] = month.split('-').map(Number);
  const target = Date.UTC(year, m, 1) - 9 * 3600000 + 60 * 86400000;
  return Math.max(1, Math.ceil((target - now) / 86400000));
}
export function validEvent(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const keys = Object.keys(body).sort().join(',');
  if (body.kind === 'feature') {
    if (keys !== 'items,kind,platform' || !platforms.has(body.platform)) return false;
  } else if (body.kind === 'passage') {
    if (keys !== 'items,kind') return false;
  } else return false;
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100) return false;
  const seen = new Set();
  return body.items.every(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).sort().join(',') !== 'count,key') return false;
    if (typeof item.key !== 'string' || seen.has(item.key) || !Number.isInteger(item.count) || item.count < 1 || item.count > 100) return false;
    seen.add(item.key);
    return body.kind === 'feature' ? modes.has(item.key) : ranges.has(item.key);
  });
}
export function filteredRanges(entries) {
  const result = Object.entries(entries).filter(([key, count]) => ranges.has(key) && Number.isSafeInteger(count) && count >= 5)
    .map(([range, count]) => ({ range, count })).sort((a, b) => b.count - a.count || a.range.localeCompare(b.range));
  return { items: result.slice(0, 200), truncated: result.length > 200 };
}
function config() {
  const token = process.env.USAGE_BLOB_TOKEN;
  const password = process.env.USAGE_ADMIN_PASSWORD;
  const started = process.env.USAGE_STARTED_AT;
  if (process.env.USAGE_ENABLED !== 'true' || process.env.USAGE_WAF_VERIFIED !== 'true' || !token || !password || password.length < 32 || !started || !/^\d{4}-\d{2}-\d{2}$/.test(started) || !Number.isFinite(Date.parse(started))) return null;
  return { token, password, started };
}
function cors(req, res, allowMac = true) {
  const origin = req.headers.origin;
  if (origin !== allowedOrigin && !(allowMac && origin === 'null')) return false;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  return true;
}
function isRecord(data, kind) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).sort().join(',') !== 'counts,writes' || !Number.isInteger(data.writes) || data.writes < 0 || data.writes > MONTHLY_BATCH_LIMIT || !data.counts || typeof data.counts !== 'object' || Array.isArray(data.counts)) return false;
  const entries = Object.entries(data.counts);
  return entries.length <= (kind === 'passage' ? ranges.size : 26 * 26 * 2 * 3 + 6) && entries.every(([key, value]) => (kind === 'passage' ? ranges.has(key) : /^(?:[A-Z]{2}|unknown):(web|mac):(bible|translate|prompter)$/.test(key)) && Number.isSafeInteger(value) && value >= 0 && value <= 1000000);
}
async function readRecord(path, cfg, kind) {
  const result = await get(path, { access: 'private', token: cfg.token, useCache: false });
  if (!result) return { data: { writes: 0, counts: {} }, etag: null };
  if (result.statusCode !== 200 || !result.stream || !result.blob.size || result.blob.size > MAX_BLOB_BYTES) throw new Error('invalid-storage');
  const data = JSON.parse(await new Response(result.stream).text());
  if (!isRecord(data, kind)) throw new Error('invalid-storage');
  return { data, etag: result.blob.etag };
}
async function updateRecord(path, cfg, kind, month, increments) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, etag } = await readRecord(path, cfg, kind);
    if (data.writes >= MONTHLY_BATCH_LIMIT) return false;
    for (const [key, count] of Object.entries(increments)) {
      const next = (data.counts[key] || 0) + count;
      if (next > 1000000) throw new Error('count-limit');
      data.counts[key] = next;
    }
    data.writes += 1;
    const serialized = JSON.stringify(data);
    if (Buffer.byteLength(serialized) > MAX_BLOB_BYTES) throw new Error('size-limit');
    try {
      await put(path, serialized, { access: 'private', token: cfg.token, contentType: 'application/json', addRandomSuffix: false, allowOverwrite: !!etag, ...(etag ? { ifMatch: etag } : {}), ttlDays: ttlForMonth(month) });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError && attempt < 2) continue;
      // 결과가 불확실한 실패 및 최초 생성 충돌은 재전송하지 않는다.
      throw error;
    }
  }
  return false;
}
export async function event(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!cors(req, res)) return res.status(403).end();
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).end();
  if (Number(req.headers['content-length'] || 0) > 16384 || Buffer.byteLength(JSON.stringify(req.body ?? null)) > 16384 || !validEvent(req.body)) return res.status(400).json({ error: 'invalid' });
  const cfg = config();
  if (!cfg) return res.status(503).json({ error: 'not_configured' });
  const { month } = dateParts();
  const countryValue = req.headers['x-vercel-ip-country'];
  const country = typeof countryValue === 'string' && /^[A-Z]{2}$/.test(countryValue) ? countryValue : 'unknown';
  const { kind, items } = req.body;
  const increments = Object.fromEntries(items.map(item => [kind === 'feature' ? `${country}:${req.body.platform}:${item.key}` : item.key, item.count]));
  try {
    const ok = await updateRecord(`usage/${kind}/${month}.json`, cfg, kind, month, increments);
    return ok ? res.status(204).end() : res.status(429).json({ error: 'limit' });
  } catch { return res.status(503).json({ error: 'unavailable' }); }
}
export async function report(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!cors(req, res, false)) return res.status(403).end();
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).end();
  if (Number(req.headers['content-length'] || 0) > 2048 || !req.body || Object.keys(req.body).sort().join(',') !== 'password' || typeof req.body.password !== 'string' || req.body.password.length > 1024) return res.status(400).json({ error: 'invalid' });
  const cfg = config();
  if (!cfg) return res.status(503).json({ error: 'not_configured' });
  const supplied = Buffer.from(req.body.password); const expected = Buffer.from(cfg.password);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return res.status(401).json({ error: 'unauthorized' });
  const months = [dateParts().month, previousMonth(dateParts().month)];
  try {
    const records = await Promise.all(months.flatMap(month => ['feature', 'passage'].map(kind => readRecord(`usage/${kind}/${month}.json`, cfg, kind))));
    return res.status(200).json({ generatedAt: new Date().toISOString(), startedAt: cfg.started, months: months.map((month, i) => ({ month, featureLimitReached: records[i * 2].data.writes >= MONTHLY_BATCH_LIMIT, passageLimitReached: records[i * 2 + 1].data.writes >= MONTHLY_BATCH_LIMIT, features: Object.entries(records[i * 2].data.counts).map(([key, count]) => ({ key, count })), ...filteredRanges(records[i * 2 + 1].data.counts) })) });
  } catch { return res.status(503).json({ error: 'unavailable' }); }
}
