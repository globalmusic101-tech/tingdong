import { useEffect, useId, useRef, useState } from 'react';
import { useLang } from '../lib/i18nContext';
import type { Sentence } from './lib/splitSentences';
import type { PrompterSettings } from './lib/settings';
import { buildParams } from './lib/tts/player';
import { synthEdge } from './lib/tts/edgeTts';
import { createWebMp3, webLimit } from './lib/webMp3';

export function Mp3Export({ sentences, settings, fallback }: { sentences: Sentence[]; settings: PrompterSettings; fallback: boolean }) {
  const { t } = useLang();
  const [state, setState] = useState<'idle' | 'working' | 'saving' | 'success' | 'cancelled' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);
  const [available, setAvailable] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [first, setFirst] = useState('1');
  const [last, setLast] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const [download, setDownload] = useState('');
  useEffect(() => () => { if (download) URL.revokeObjectURL(download); }, [download]);
  const isWeb = !window.electronAPI;
  const webSupported = typeof AudioContext !== 'undefined' && typeof ReadableStream !== 'undefined';
  useEffect(() => {
    let active = true;
    void window.electronAPI?.mp3Available?.().then(ok => { if (active) setAvailable(ok); }).catch(() => {});
    return () => { active = false; controller.current?.abort(); window.electronAPI?.cancelMp3?.(); };
  }, []);
  const count = sentences.length;
  const from = isWeb ? Number(first) : 1;
  const to = isWeb ? Number(last ?? count) : count;
  const valid = Number.isInteger(from) && Number.isInteger(to) && from >= 1 && from <= to && to <= count;
  const selected = valid ? sentences.slice(from - 1, to) : [];
  const chars = sentences.reduce((n, s) => n + s.text.length, 0);
  const longParagraph = sentences.some(s => s.text.length > 2000);
  const showRange = isWeb && (count > 100 || chars > 20000 || longParagraph || failure || first !== '1' || last !== null);
  const limit = isWeb && valid ? webLimit(selected.map(s => s.text)) : null;
  const tooLong = isWeb ? !valid || !!limit : count > 500 || chars > 100000 || longParagraph;
  const rangeMessage = !valid ? t.mp3InvalidRange(count)
    : limit === 'paragraphs' ? t.mp3ParagraphLimit(selected.length)
    : limit === 'characters' ? t.mp3CharLimit
    : limit === 'requests' ? t.mp3RequestLimit : '';
  const blocked = (isWeb ? !webSupported : !available) || settings.engine !== 'edge' || fallback || tooLong || !sentences.length;
  const start = async () => {
    if (blocked || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    const snapshot = { ...settings };
    setDownload('');
    const texts = selected.map(sentence => sentence.text);
    setProgress(0); setTotal(texts.length); setState('working');
    try {
      if (isWeb) {
        const blob = await createWebMp3(texts.map(text => buildParams(text, snapshot)), snapshot.autoAdvance ? snapshot.gapMs : 0, abort.signal, setProgress);
        abort.signal.throwIfAborted();
        const url = URL.createObjectURL(blob);
        setDownload(url);
        const anchor = document.createElement('a');
        anchor.href = url; anchor.download = 'tingdong-reading.mp3';
        document.body.appendChild(anchor);
        try { anchor.click(); } finally { anchor.remove(); }
        setState('success');
        return;
      }
      const chunks: Uint8Array[] = [];
      for (let i = 0; i < texts.length; i++) {
        abort.signal.throwIfAborted();
        const url = await synthEdge(buildParams(texts[i], snapshot));
        abort.signal.throwIfAborted();
        const response = await fetch(url, { signal: abort.signal });
        if (!response.ok) throw new Error('audio-unavailable');
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!bytes.length) throw new Error('audio-empty');
        chunks.push(bytes); setProgress(i + 1);
      }
      abort.signal.throwIfAborted();
      setState('saving');
      const result = await window.electronAPI!.saveMp3!(chunks, snapshot.autoAdvance ? snapshot.gapMs : 0);
      if (abort.signal.aborted || result.code === 'cancelled') setState('cancelled');
      else if (!result.ok) setState('error');
      else setState('success');
    } catch (error) {
      if (!abort.signal.aborted) setFailure(error instanceof Error ? error.message : 'unknown');
      setState(abort.signal.aborted ? 'cancelled' : 'error');
    }
    finally { if (controller.current === abort) controller.current = null; }
  };
  const cancel = () => { controller.current?.abort(); window.electronAPI?.cancelMp3?.(); };
  const working = state === 'working' || state === 'saving';
  const hintId = useId();
  const hint = tooLong ? (isWeb ? rangeMessage : t.mp3Limit)
    : settings.engine !== 'edge' || fallback ? t.mp3VoiceUnavailable
    : isWeb ? (webSupported ? t.mp3WebNotice : t.mp3WebUnsupported)
    : available ? t.mp3Notice : t.mp3PlatformUnavailable;
  const errorMessage = failure === 'audio-too-long' ? t.mp3TimeLimit
    : failure === 'output-too-large' ? t.mp3OutputLimit : t.mp3WebFailed(Math.min(to, from + progress));
  const status = isWeb && tooLong ? rangeMessage
    : state === 'working' ? t.mp3Progress(progress, total)
    : state === 'saving' ? t.mp3Saving
    : state === 'success' ? (isWeb ? t.mp3WebDone : t.mp3Done)
    : state === 'error' ? (isWeb ? errorMessage : t.mp3Error)
    : state === 'cancelled' ? t.mp3Cancelled : '';
  const positionHint = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left + (rect.width - width) / 2, window.innerWidth - width - 12));
    element.style.setProperty('--hint-left', (left - rect.left) + 'px');
  };
  return <div className="pr-export" onKeyDown={event => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  }}>
    <span className="pr-export-trigger" onMouseEnter={e => positionHint(e.currentTarget)}
      onFocus={e => positionHint(e.currentTarget)} tabIndex={blocked ? 0 : undefined}
      aria-describedby={blocked ? hintId : undefined}>
      <button className="pr-menu-btn pr-menu-value" aria-describedby={hintId}
        onClick={() => void start()} disabled={blocked || working}>{t.mp3Save}</button>
      <span role="tooltip" id={hintId}>{hint}</span>
    </span>
    {working && <button className="pr-menu-btn" onClick={cancel}>{t.mp3Cancel}</button>}
    {showRange && <span className="pr-export-range">
      {t.mp3Range(count)}
      <input aria-label={t.mp3First} type="number" min={1} max={count} disabled={working} value={first}
        onChange={e => { setFirst(e.target.value); setState('idle'); setDownload(''); }} />
      –
      <input aria-label={t.mp3Last} type="number" min={1} max={count} disabled={working} value={last ?? count}
        onChange={e => { setLast(e.target.value); setState('idle'); setDownload(''); }} />
    </span>}
    {download && <a href={download} download="tingdong-reading.mp3">{t.mp3Again}</a>}
    <span role="status">{status}</span>
  </div>;
}
