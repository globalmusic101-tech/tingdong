export type UsageKind = 'feature' | 'passage';
type Feature = 'bible' | 'translate' | 'prompter';
const queues: Record<UsageKind, Map<string, number>> = { feature: new Map(), passage: new Map() };
const pending = new Set<AbortController>();
let runtimeOffline = false;
let initialized = false;
let noticeVisible = false;
export const usageChanged = 'tingdong-usage-changed';
export function setUsageNoticeVisible(): void {
  if (noticeVisible) return;
  noticeVisible = true;
  window.dispatchEvent(new Event(usageChanged));
}
function offline(): boolean {
  if (!window.electronAPI) return false;
  if (runtimeOffline) return true;
  try {
    const raw = localStorage.getItem('prompter.settings');
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return !parsed || typeof parsed !== 'object' || parsed.engine !== 'edge';
  } catch { return true; }
}
function supported(): boolean {
  return !import.meta.env.DEV && (!!window.electronAPI || location.origin === 'https://tingdong-liart.vercel.app');
}
export function setUsageOffline(value: boolean): void {
  runtimeOffline = value;
  if (value) cancelUsage();
}
export function cancelUsage(): void {
  for (const controller of pending) controller.abort();
  queues.feature.clear(); queues.passage.clear();
}
function flush(kind: UsageKind, keepalive = false): void {
  if (!supported() || offline()) { queues[kind].clear(); return; }
  const items = Array.from(queues[kind], ([key, count]) => ({ key, count }));
  queues[kind].clear();
  if (!items.length) return;
  const mac = !!window.electronAPI;
  const body = kind === 'feature' ? { kind, platform: mac ? 'mac' : 'web', items } : { kind, items };
  const controller = new AbortController();
  pending.add(controller);
  void fetch(mac ? 'https://tingdong-liart.vercel.app/api/usage/event' : '/api/usage/event', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', keepalive,
  }).catch(() => {}).finally(() => pending.delete(controller));
}
function setup(): void {
  if (initialized) return;
  initialized = true;
  window.setInterval(() => { flush('feature'); flush('passage'); }, 30 * 60 * 1000);
  window.addEventListener('pagehide', () => { flush('feature', true); flush('passage', true); });
}
export function sendUsage(event: { kind: 'feature'; mode: Feature } | { kind: 'passage'; range: string }): boolean {
  if (!noticeVisible || !supported() || offline()) return false;
  setup();
  const key = event.kind === 'feature' ? event.mode : event.range;
  const queue = queues[event.kind];
  if (!queue.has(key) && queue.size >= 100) return false;
  const count = queue.get(key) ?? 0;
  if (count >= 100) return false;
  queue.set(key, count + 1);
  return true;
}
