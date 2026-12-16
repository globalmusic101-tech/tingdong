import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScriptInput } from './ScriptInput';
import { PrompterView } from './PrompterView';
import { MenuBar } from './MenuBar';
import { Mp3Export } from './Mp3Export';
import { splitParagraphs } from './lib/splitSentences';
import { scriptTranslations } from './lib/scriptTranslations';
import { estimatedDuration } from './lib/estimatedDuration';
import { loadFormatting, rebaseFormatting, replaceFormattingRange, saveFormatting, sentenceStyles, type FormatSpan } from './lib/scriptFormatting';
import { usePrompter } from './hooks/usePrompter';
import { useHotkeys } from './hooks/useHotkeys';
import { startIndexFor } from './lib/startPosition';
import {
  loadScript, loadSettings, saveIndex, saveScript, saveSettings,
  type PrompterSettings,
} from './lib/settings';
import { useLang } from '../lib/i18nContext';
import { useKeepAwake } from '../lib/useKeepAwake';
import './prompter.css';

export function PrompterApp() {
  const { t } = useLang();
  const saved = useMemo(() => loadScript(), []);
  const [text, setText] = useState(saved.text);
  const [formatting, setFormatting] = useState<FormatSpan[]>(() => loadFormatting(saved.text));
  const [running, setRunning] = useState(false);
  const [settings, setSettings] = useState<PrompterSettings>(loadSettings);
  const wakeStatus = useKeepAwake(running && settings.keepAwake);
  /** 메뉴가 열려 있으면 화살표·Enter가 메뉴 조작을 방해하지 않도록 단축키를 멈춘다 */
  const [menuOpen, setMenuOpen] = useState(false);
  /** 원고로 돌아갈 때, 읽고 있던 문장이 원고의 어디였는지 */
  const [focusRange, setFocusRange] = useState<{ start: number; end: number } | null>(null);

  const edgeAvailable = true;

  const { sentences, skippedLines } = useMemo(
    () => splitParagraphs(text, {
      readMode: settings.readMode,
      ignoreSlashes: true,
      skipBracketedLines: true,
    }),
    [text, settings.readMode],
  );
  const suppliedTranslations = useMemo(() => scriptTranslations(text, sentences), [text, sentences]);
  const styles = useMemo(() => sentenceStyles(text, sentences, formatting), [text, sentences, formatting]);

  const {
    index, status, fallbackReason, playbackError, range, pendingStart, pace,
    goto, next, prev, repeat, stop, markStart, markEnd, clearRange,
  } = usePrompter(sentences, settings, Math.min(saved.index, Math.max(0, sentences.length - 1)));

  /** 원고의 글자 위치를 감싸는(또는 그 앞의 마지막) 문장을 찾는다 */
  const indexAtSource = useCallback((caret: number) => {
    if (sentences.length === 0) return 0;

    let found = 0;
    for (const sentence of sentences) {
      if (sentence.sourceStart > caret) break;
      found = sentence.index;
    }
    return found;
  }, [sentences]);

  const patch = useCallback((changes: Partial<PrompterSettings>) => {
    setSettings((current) => {
      const merged = { ...current, ...changes };
      saveSettings(merged);
      return merged;
    });
  }, []);

  useEffect(() => { saveScript(text); }, [text]);
  useEffect(() => { saveFormatting(text, formatting); }, [text, formatting]);
  useEffect(() => { saveIndex(index); }, [index]);

  const handlers = useMemo(() => ({
    next, prev, repeat, stop, markStart, markEnd, clearRange,
    biggerFont: () => patch({ fontSize: Math.min(160, settings.fontSize + 4) }),
    smallerFont: () => patch({ fontSize: Math.max(24, settings.fontSize - 4) }),
    faster: () => patch({ rate: Math.min(1.5, Number((settings.rate + 0.05).toFixed(2))) }),
    slower: () => patch({ rate: Math.max(0.5, Number((settings.rate - 0.05).toFixed(2))) }),
  }), [next, prev, repeat, stop, markStart, markEnd, clearRange, patch, settings.fontSize, settings.rate]);

  useHotkeys(handlers, running && !menuOpen);

  if (!running) {
    return (
      <ScriptInput
        text={text}
        sentenceCount={sentences.length}
        skippedLines={skippedLines}
        readMode={settings.readMode}
        onChangeReadMode={(mode) => patch({ readMode: mode })}
        onChange={(next) => { setFormatting(current => rebaseFormatting(text, next, current)); setText(next); }}
        onFormattedChange={(next, spans) => { setFormatting(spans); setText(next); }}
        onFormattedPaste={(start, end, inserted, spans) => {
          const next = text.slice(0, start) + inserted + text.slice(end);
          setFormatting(current => [...replaceFormattingRange(current, start, end, inserted.length), ...spans.map(span => ({ ...span, start: span.start + start, end: span.end + start }))]);
          setText(next);
        }}
        focusRange={focusRange}
        onStart={(caret) => {
          setRunning(true);
          setFocusRange(null);
          // 커서를 고르지 않았으면 저장된 위치와 무관하게 원고 첫 문장부터 읽는다.
          const target = startIndexFor(caret, indexAtSource);
          goto(target);
        }}
      />
    );
  }

  return (
    <div className="pr-root">
      <header className="pr-bar">
        <div className="pr-bar-actions">
        <button
          className="pr-btn pr-btn-edit"
          onClick={() => {
            stop();
            const here = sentences[index];
            setFocusRange(here ? { start: here.sourceStart, end: here.sourceEnd } : null);
            setRunning(false);
          }}
        >
          {t.backToScript}
        </button>
        <button className="pr-btn pr-btn-awake" aria-pressed={settings.keepAwake} onClick={() => patch({ keepAwake: !settings.keepAwake })}>{t.keepAwake} {settings.keepAwake ? '✓' : ''}</button>
        {settings.keepAwake && <span role="status" className={wakeStatus === 'active' ? 'pr-awake-active' : undefined}>{wakeStatus === 'active' ? t.keepAwakeActive : wakeStatus === 'unavailable' ? t.keepAwakeUnavailable : ''}</span>}
        </div>

        <div className="pr-progress">
          <strong>{index + 1}</strong> / {sentences.length}
          <span className={`pr-status pr-status-${status}`}>
            {status === 'playing' ? t.statusPlaying : status === 'loading' ? t.statusLoadingAudio : t.statusStopped}
          </span>

          {range ? (
            <span className="pr-range-chip">
              {t.rangeChip(range.a + 1, range.b + 1)}
              <button onClick={clearRange} title={t.rangeClear}>✕</button>
            </span>
          ) : pendingStart !== null ? (
            <span className="pr-range-chip is-pending">
              {t.rangePendingLead(pendingStart + 1)} <kbd>B</kbd> {t.rangePendingTail}
              <button onClick={clearRange} title={t.rangeCancel}>✕</button>
            </span>
          ) : (
            <button className="pr-range-set" onClick={markStart} title={t.rangeSetHint}>
              {t.rangeSet}
            </button>
          )}
        </div>

        <div className="pr-speed-readout" title={t.paceTitle}>
          <span className="pr-speed-rate">{settings.rate.toFixed(2)}x</span>
          <span className="pr-speed-pace">
            {settings.muted ? t.paceMuted : pace !== null ? t.paceUnit(pace) : t.paceMeasuring}
          </span>
        </div>
      </header>

      {!edgeAvailable && (
        <div className="pr-banner">
          {t.bannerNoBridge} (<code>npm run app:dev</code>).
        </div>
      )}
      {settings.engine === 'edge' && <p className="pr-banner">{t.onlineVoiceNotice}</p>}
      {fallbackReason && !playbackError && (
        <div className="pr-banner pr-banner-warn">
          {t.bannerFallback(fallbackReason)}
        </div>
      )}
      {playbackError && (
        <div className="pr-banner pr-banner-warn" role="alert">
          {playbackError === 'text-too-long' ? t.voiceTextTooLong : playbackError === 'chinese-voice-unavailable' ? t.bibleNoVoice : t.audioFailed(playbackError)}
        </div>
      )}

      <MenuBar
        settings={settings}
        onChange={patch}
        edgeAvailable={edgeAvailable}
        pace={pace}
        duration={estimatedDuration(sentences, { muted: settings.muted, rate: settings.rate, pace, autoAdvance: settings.autoAdvance, gapMs: settings.gapMs })}
        exportControl={<Mp3Export sentences={sentences} settings={settings} fallback={!!fallbackReason} />}
        onOpenChange={setMenuOpen}
      />


      <PrompterView
        sentences={sentences}
        suppliedTranslations={suppliedTranslations}
        styles={styles}
        sourceText={text}
        formatting={formatting}
        index={index}
        status={status}
        settings={settings}
        range={range}
        pendingStart={pendingStart}
        onSelect={(i) => goto(i)}
      />

      <footer className="pr-hints">
        <span>{t.bracketSkipHint}</span>
        <span><kbd>Space</kbd> {t.hintNext}</span>
        <span><kbd>↑</kbd><kbd>↓</kbd> {t.hintMove}</span>
        <span><kbd>Enter</kbd> {t.hintRepeat}</span>
        <span><kbd>Esc</kbd> {t.hintStop}</span>
        <span>{t.hintHover}</span>
        <span><kbd>Shift</kbd>+{t.hintSilent}</span>
        <span><kbd>[</kbd><kbd>]</kbd> {t.hintSpeed}</span>
        <span>{t.hintScroll}</span>
        <span><kbd>+</kbd><kbd>-</kbd> {t.hintFont}</span>
        <span className="pr-hint-strong"><kbd>A</kbd>~<kbd>B</kbd> {t.hintRange} <kbd>C</kbd> {t.hintRangeClear}</span>
      </footer>
    </div>
  );
}
