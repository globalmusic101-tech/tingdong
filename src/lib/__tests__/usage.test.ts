import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelUsage, sendUsage, setUsageNoticeVisible, setUsageOffline } from '../usage';
const values = new Map<string, string>();
beforeEach(() => {
  values.clear(); vi.useFakeTimers(); vi.stubEnv('DEV', false);
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null });
  vi.stubGlobal('location', { origin: 'file://' });
  vi.stubGlobal('window', { electronAPI: {}, dispatchEvent: vi.fn(), addEventListener: vi.fn(), setInterval });
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  setUsageOffline(false); cancelUsage(); setUsageNoticeVisible();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('batched usage', () => {
  it('does not wait for a failed statistics request to let the caller continue', async () => {
    expect(sendUsage({ kind: 'passage', range: 'MRK:1:1-5' })).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('stops and clears queued events immediately when offline', async () => {
    expect(sendUsage({kind:'passage',range:'MRK:1:1-5'})).toBe(true);
    setUsageOffline(true);
    expect(sendUsage({kind:'passage',range:'MRK:1:1-5'})).toBe(false);
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('does not send from development builds', () => {
    vi.stubEnv('DEV', true);
    expect(sendUsage({kind:'feature',mode:'bible'})).toBe(false);
  });
});
