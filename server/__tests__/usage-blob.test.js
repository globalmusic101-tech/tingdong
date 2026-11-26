import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({get:vi.fn(),put:vi.fn()}));
vi.mock('@vercel/blob', () => ({get:mock.get,put:mock.put,BlobPreconditionFailedError:class extends Error{}}));
import { event } from '../usage.js';
import ranges from '../usage-ranges.json';
const req = { method:'POST', headers:{origin:'https://tingdong-liart.vercel.app'}, body:{kind:'passage',items:[{key:ranges[0],count:1}]} };
const response = () => ({ statusCode:200, setHeader(){return this}, status(v){this.statusCode=v;return this}, json(){return this}, end(){return this} });
function record(writes, etag='etag') { const json=JSON.stringify({writes,counts:{}}); return {statusCode:200,blob:{size:json.length,etag},stream:new Response(json).body}; }
beforeEach(() => { vi.stubEnv('USAGE_ENABLED','true'); vi.stubEnv('USAGE_WAF_VERIFIED','true'); vi.stubEnv('USAGE_BLOB_TOKEN','fake'); vi.stubEnv('USAGE_ADMIN_PASSWORD','x'.repeat(32)); vi.stubEnv('USAGE_STARTED_AT','2026-11-01'); mock.get.mockReset();mock.put.mockReset(); });
afterEach(() => vi.unstubAllEnvs());
describe('Blob batch limit and failures', () => {
  it('records a capped batch and uses conditional write with TTL',async()=>{mock.get.mockResolvedValue(record(124));mock.put.mockResolvedValue({});const res=response();await event(req,res);expect(res.statusCode).toBe(204);expect(mock.put).toHaveBeenCalledOnce();expect(mock.put.mock.calls[0][2]).toMatchObject({ifMatch:'etag',access:'private',allowOverwrite:true});expect(mock.put.mock.calls[0][2].ttlDays).toBeGreaterThan(0);});
  it('drops statistics at the local cap without writing',async()=>{mock.get.mockResolvedValue(record(125));const res=response();await event(req,res);expect(res.statusCode).toBe(429);expect(mock.put).not.toHaveBeenCalled();});
  it('returns failure without retry on an ambiguous store error',async()=>{mock.get.mockResolvedValue(record(0));mock.put.mockRejectedValue(new Error('timeout'));const res=response();await event(req,res);expect(res.statusCode).toBe(503);expect(mock.put).toHaveBeenCalledOnce();});
});
