import { useEffect, useState } from 'react';

type Status = 'off' | 'active' | 'unavailable';

/** 화면을 떠나거나 비동기 요청이 늦게 끝나도 잠금을 해제한다. */
export function useKeepAwake(enabled: boolean): Status {
  const [status, setStatus] = useState<Status>('off');
  useEffect(() => {
    let generation = 0;
    let release: (() => void) | undefined;
    let disposed = false;
    const clear = () => { generation++; release?.(); release = undefined; };
    const acquire = async () => {
      clear();
      if (!enabled || document.visibilityState !== 'visible') { if (!disposed) setStatus('off'); return; }
      const current = generation;
      try {
        const electron = window.electronAPI?.setDisplayLock;
        if (electron) {
          const token = `${Date.now()}-${Math.random()}`;
          const ok = await electron(token, true);
          if (!ok) throw new Error('display lock unavailable');
          if (disposed || current !== generation) { void electron(token, false); return; }
          release = () => { void electron(token, false); };
        } else {
          if (!navigator.wakeLock) throw new Error('wake lock unavailable');
          const lock = await navigator.wakeLock.request('screen');
          if (disposed || current !== generation) { void lock.release(); return; }
          release = () => { void lock.release(); };
          lock.addEventListener('release', () => {
            if (!disposed && current === generation) { release = undefined; setStatus('unavailable'); }
          });
        }
        setStatus('active');
      } catch {
        if (!disposed && current === generation) setStatus('unavailable');
      }
    };
    const visibility = () => { void acquire(); };
    document.addEventListener('visibilitychange', visibility);
    void acquire();
    return () => { disposed = true; document.removeEventListener('visibilitychange', visibility); clear(); };
  }, [enabled]);
  return status;
}
