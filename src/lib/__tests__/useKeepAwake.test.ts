import { afterEach, describe, expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({ effect: undefined as undefined | (() => void | (() => void)), setStatus: vi.fn() }));
vi.mock('react', () => ({
  useState: () => ['off', hooks.setStatus],
  useEffect: (effect: () => void | (() => void)) => { hooks.effect = effect; },
}));
import { useKeepAwake } from '../useKeepAwake';

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

function setup(request?: () => Promise<unknown>) {
  const doc = new EventTarget() as EventTarget & { visibilityState: string };
  doc.visibilityState = 'visible';
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', {});
  vi.stubGlobal('navigator', request ? { wakeLock: { request } } : {});
  return doc;
}

describe('화면 꺼짐 방지', () => {
  it('늦게 획득한 잠금도 화면을 떠났으면 해제한다', async () => {
    let resolve!: (value: unknown) => void;
    const pending = new Promise(value => { resolve = value; });
    setup(() => pending);
    useKeepAwake(true);
    const cleanup = hooks.effect!();
    if (cleanup) cleanup();
    const release = vi.fn();
    resolve({ release });
    await Promise.resolve();
    expect(release).toHaveBeenCalledOnce();
  });
  it('화면을 숨기면 해제하고 다시 보이면 다시 획득한다', async () => {
    const release = vi.fn();
    const request = vi.fn(async () => ({ release, addEventListener: vi.fn() }));
    const doc = setup(request);
    useKeepAwake(true);
    const cleanup = hooks.effect!();
    await Promise.resolve();
    doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'));
    expect(release).toHaveBeenCalledOnce();
    doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
    if (cleanup) cleanup();
  });
  it('미지원 환경을 알린다', async () => {
    setup();
    useKeepAwake(true);
    const cleanup = hooks.effect!();
    expect(hooks.setStatus).toHaveBeenCalledWith('unavailable');
    if (cleanup) cleanup();
  });
});
