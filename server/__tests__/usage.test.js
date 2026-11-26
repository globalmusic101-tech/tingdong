import { describe, expect, it } from 'vitest';
import { validEvent, filteredRanges, dateParts, previousMonth, ttlForMonth, event, report } from '../usage.js';
import ranges from '../usage-ranges.json';
const response = () => { const r = { headers: {}, statusCode: 200, data: undefined, setHeader(k,v){this.headers[k]=v;return this;}, status(v){this.statusCode=v;return this;}, json(v){this.data=v;return this;}, end(){return this;} }; return r; };
describe('usage endpoint safeguards', () => {
  it('accepts only fixed event fields and actual partition ranges', () => {
    expect(validEvent({ kind: 'passage', items: [{key:ranges[0],count:1}] })).toBe(true);
    expect(validEvent({ kind: 'passage', items: [{key:ranges[0],count:1}], text: 'secret' })).toBe(false);
    expect(validEvent({ kind: 'passage', items: [{key:'MRK:1:1-999',count:1}] })).toBe(false);
    expect(validEvent({ kind: 'feature', items: [{key:'bible',count:1}], platform: 'web' })).toBe(true);
    expect(validEvent({ kind: 'feature', items: [{key:'bible',count:1}], platform: 'web', country: 'KR' })).toBe(false);
  });
  it('suppresses every small count before reporting', () => {
    expect(filteredRanges({[ranges[0]]:4,[ranges[1]]:5})).toEqual({items:[{range:ranges[1],count:5}],truncated:false});
    expect(filteredRanges({'MRK:1:1-999':10}).items).toEqual([]);
  });
  it('uses Seoul calendar boundaries and TTL', () => {
    expect(dateParts(new Date('2026-11-30T15:00:00Z'))).toEqual({ day: '2026-12-01', month: '2026-12' });
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(ttlForMonth('2026-11', Date.parse('2026-11-30T15:00:00Z'))).toBe(60);
  });
  it('fails closed without configuration and denies untrusted origins', async () => {
    const base = { method: 'POST', headers: { origin: 'https://tingdong-liart.vercel.app' }, body: {kind:'passage',items:[{key:ranges[0],count:1}]} };
    const result=response(); await event(base,result); expect(result.statusCode).toBe(503);
    const denied=response(); await event({...base,headers:{origin:'https://bad.example'}},denied); expect(denied.statusCode).toBe(403);
    const admin=response(); await report({...base,body:{password:'x'}},admin); expect(admin.statusCode).toBe(503);
    const macAdmin=response(); await report({...base,headers:{origin:'null'},body:{password:'x'}},macAdmin); expect(macAdmin.statusCode).toBe(403);
  });
});
