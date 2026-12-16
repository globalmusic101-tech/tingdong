import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { scriptPinyin } from '../prompter/lib/pinyin';
import { SentencePlayer } from '../prompter/lib/tts/player';
import { loadSettings } from '../prompter/lib/settings';
import { useScriptTranslation } from './useScriptTranslation';
import { scrollSentenceIndex } from './scrollPosition';
import { clipboardHtml } from './clipboard';
import { presentationSentences } from './presentationSentences';
import { scriptTranslations } from '../prompter/lib/scriptTranslations';
import { useLang } from '../lib/i18nContext';
import { useKeepAwake } from '../lib/useKeepAwake';
import './scriptPrompter.css';

type Mark = { color?: string; backgroundColor?: string; fontFamily?: string; fontWeight?: string; fontStyle?: string; textDecoration?: string };
type Piece = { text: string; mark: Mark };
type Settings = { size: number; pinyinSize: number; pinyinColor: string; pinyinPosition: 'above' | 'below' | 'off'; position: number; translation: 'off' | 'sentence' | 'paragraph'; speed: number; align: 'left' | 'center'; mirrorX: boolean; mirrorY: boolean; background: string; baseColor: string; margin: number; keepAwake: boolean };
const defaults: Settings = { size: 42, pinyinSize: 16, pinyinColor: '#1a73e8', pinyinPosition: 'above', position: 50, translation: 'off', speed: 10, align: 'left', mirrorX: false, mirrorY: false, background: '#ffffff', baseColor: '#202124', margin: 2, keepAwake: false };
const key = 'scriptPrompter.v1';
const highlightColors = ['#fff176', '#a5e8a4', '#a9dcff', '#ff7583', '#d4b5f7'];

function readSaved(): { html: string; settings: Settings; index: number } {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    const number = (value: unknown, fallback: number, min: number, max: number) =>
      typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
    return {
      html: typeof data.html === 'string' ? data.html : '',
      index: Math.floor(number(data.index, 0, 0, 100000)),
      settings: {
        size: number(data.settings?.size, defaults.size, 20, 90),
        pinyinSize: number(data.settings?.pinyinSize, defaults.pinyinSize, 9, 40),
        position: number(data.settings?.position, defaults.position, 0, 100),
        pinyinColor: /^#[0-9a-f]{6}$/i.test(data.settings?.pinyinColor) ? data.settings.pinyinColor : defaults.pinyinColor,
        pinyinPosition: ['above', 'below', 'off'].includes(data.settings?.pinyinPosition) ? data.settings.pinyinPosition : 'above',
        translation: ['sentence', 'paragraph'].includes(data.settings?.translation) ? data.settings.translation : 'off',
        speed: number(data.settings?.speed, defaults.speed, 1, 40),
        align: data.settings?.align === 'center' ? 'center' : 'left',
        mirrorX: data.settings?.mirrorX === true,
        mirrorY: data.settings?.mirrorY === true,
        background: /^#[0-9a-f]{6}$/i.test(data.settings?.background) ? data.settings.background : defaults.background,
        baseColor: /^#[0-9a-f]{6}$/i.test(data.settings?.baseColor) ? data.settings.baseColor : defaults.baseColor,
        margin: number(data.settings?.margin, defaults.margin, 0, 35),
        keepAwake: data.settings?.keepAwake === true,
      },
    };
  } catch { return { html: '', settings: defaults, index: 0 }; }
}

/** 편집기의 텍스트와 화면에 안전하게 옮길 수 있는 서식만 추출합니다. */
function extract(html: string): Piece[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const pieces: Piece[] = [];
  function walk(node: Node, mark: Mark) {
    if (node.nodeType === Node.TEXT_NODE) {
      pieces.push({ text: node.textContent || '', mark });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === 'BR') { pieces.push({ text: '\n', mark }); return; }
    if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(node.tagName)) return;
    const block = node.tagName === 'DIV' || node.tagName === 'P';
    if (block && pieces.length && !pieces[pieces.length - 1].text.endsWith('\n')) pieces.push({ text: '\n', mark });
    const next = { ...mark };
    if (node instanceof HTMLFontElement && node.color) next.color = node.color;
    if (node instanceof HTMLFontElement && node.face) next.fontFamily = node.face;
    if (node.style.color) next.color = node.style.color;
    if (node.style.backgroundColor) next.backgroundColor = node.style.backgroundColor;
    if (node.style.fontFamily) next.fontFamily = node.style.fontFamily;
    if (node.style.fontWeight) next.fontWeight = node.style.fontWeight;
    if (node.style.fontStyle) next.fontStyle = node.style.fontStyle;
    if (node.style.textDecoration) next.textDecoration = node.style.textDecoration;
    else if (node.style.textDecorationLine) next.textDecoration = node.style.textDecorationLine;
    if (node.tagName === 'I' || node.tagName === 'EM') next.fontStyle = 'italic';
    if (node.tagName === 'U') next.textDecoration = 'underline';
    if (node.tagName === 'B' || node.tagName === 'STRONG') next.fontWeight = 'bold';
    for (const child of node.childNodes) walk(child, next);
  }
  for (const node of doc.body.childNodes) walk(node, {});
  return pieces;
}

export function ScriptPrompter() {
  const { t, lang } = useLang();
  const initial = useMemo(readSaved, []);
  const [html, setHtml] = useState(initial.html);
  const [settings, setSettings] = useState(initial.settings);
  const [index, setIndex] = useState(initial.index);
  const [editing, setEditing] = useState(true);
  const wakeStatus = useKeepAwake(!editing && settings.keepAwake);
  const [saveError, setSaveError] = useState(false);
  const [textColor, setTextColor] = useState('#222222');
  const [menu, setMenu] = useState<{ x: number; y: number; start?: number; end?: number } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const scrollingRef = useRef(false);
  const [voiceError, setVoiceError] = useState(false);
  const [voiceFallback, setVoiceFallback] = useState(false);

  const soundRef = useRef(false);
  const player = useMemo(() => new SentencePlayer({
    onStatus: () => {},
    onEnded: () => {},
    onFallback: () => setVoiceFallback(true),
    onPace: () => {},
    onError: () => setVoiceError(true),
  }), []);
  useEffect(() => () => { soundRef.current = false; player.stop(); }, [player]);
  const editor = useRef<HTMLDivElement>(null);
  const selection = useRef<Range | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  const pieces = useMemo(() => extract(html), [html]);
  const text = useMemo(() => pieces.map(piece => piece.text).join(''), [pieces]);
  const sentences = useMemo(() => presentationSentences(text), [text]);
  const suppliedTranslations = useMemo(() => lang === 'ko' ? scriptTranslations(text, sentences) : [], [text, sentences, lang]);
  const safeIndex = Math.min(index, Math.max(0, sentences.length - 1));
  const currentIndexRef = useRef(safeIndex);
  currentIndexRef.current = safeIndex;
  const translation = useScriptTranslation(
    sentences.map(sentence => sentence.text), lang, !editing && settings.translation !== 'off', safeIndex, suppliedTranslations,
  );
  const translationRows = settings.translation === 'sentence'
    ? [safeIndex]
    : Array.from({ length: Math.min(3, sentences.length - safeIndex) }, (_, offset) => safeIndex + offset);
  const visibleTranslationKey = translationRows.map(row => translation.translations[row] || '').join('\n');
  const translationContent = <>
    {translationRows.map(row => <span key={row} className="script-translation-sentence">
      {translation.translations[row] || (translation.failed ? t.statusError : t.scriptTranslationWaiting)}
    </span>)}
    {translation.failed && <button onClick={() => translation.retry()}>{t.retry}</button>}
  </>;

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ html, settings, index: safeIndex }));
      setSaveError(false);
    } catch { setSaveError(true); }
  }, [html, settings, safeIndex]);

  useEffect(() => {
    if (editing && editor.current) {
      const fragment = document.createDocumentFragment();
      for (const piece of extract(html)) {
        const span = document.createElement('span');
        Object.assign(span.style, piece.mark);
        span.textContent = piece.text;
        fragment.appendChild(span);
      }
      editor.current.replaceChildren(fragment);
      selection.current = null;
    }
    // 편집 중 입력마다 DOM을 교체하면 커서와 선택 범위가 사라집니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  useLayoutEffect(() => {
    const box = viewport.current;
    const row = rows.current[safeIndex];
    if (!editing && box && row) {
      const align = () => {
        if (scrollingRef.current) return;
        const last = rows.current[Math.min(safeIndex + 2, sentences.length - 1)] || row;
        const groupHeight = last.offsetTop + last.offsetHeight - row.offsetTop;
        const maxPosition = Math.max(0, box.clientHeight - groupHeight);
        const desired = maxPosition * settings.position / 100;
        box.scrollTop = row.offsetTop - desired;
      };
      align();
      const observer = new ResizeObserver(align);
      observer.observe(box);
      observer.observe(row);
      return () => observer.disconnect();
    }
  }, [editing, safeIndex, settings, sentences, visibleTranslationKey]);

  useEffect(() => {
    if (editing) return;
    const move = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, select, textarea, [contenteditable="true"], .script-translation-fixed')) return;
      if (event.key === ' ') {
        if (target.closest('button')) return;
        const selected = window.getSelection();
        if (selected && !selected.isCollapsed && viewport.current?.contains(selected.anchorNode)) return;
        event.preventDefault();
        if (!event.repeat) {
          scrollingRef.current = !scrollingRef.current;
          setScrolling(scrollingRef.current);
        }
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        scrollingRef.current = false;
        setScrolling(false);
        setIndex(current => Math.max(0, Math.min(sentences.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))));
      }
    };
    window.addEventListener('keydown', move);
    return () => window.removeEventListener('keydown', move);
  }, [editing, sentences.length]);

  useEffect(() => {
    if (!scrolling || editing) return;
    const box = viewport.current;
    if (!box || !sentences.length) return;
    let frame = 0;
    let previous = 0;
    let position = box.scrollTop;
    let currentIndex = currentIndexRef.current;
    let previousRowTop = rows.current[currentIndex]?.offsetTop ?? 0;
    const focusRow = rows.current[currentIndex];
    const focusLast = rows.current[Math.min(currentIndex + 2, sentences.length - 1)];
    const groupHeight = focusRow && focusLast ? focusLast.offsetTop + focusLast.offsetHeight - focusRow.offsetTop : 0;
    const anchor = Math.max(0, box.clientHeight - groupHeight) * settings.position / 100;
    const onVisibility = () => {
      if (document.hidden) {
        scrollingRef.current = false;
        setScrolling(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const tick = (now: number) => {
      if (!scrollingRef.current || document.hidden) {
        scrollingRef.current = false;
        setScrolling(false);
        return;
      }
      const elapsed = previous ? Math.min(now - previous, 100) : 0;
      previous = now;
      const rowTop = rows.current[currentIndex]?.offsetTop ?? previousRowTop;
      position += rowTop - previousRowTop + settings.speed * 3 * elapsed / 1000;
      previousRowTop = rowTop;
      const last = rows.current[sentences.length - 1];
      if (!last) return;
      const visibleAnchor = Math.min(anchor, Math.max(0, box.clientHeight - 1));
      const end = Math.max(last.offsetTop - visibleAnchor, last.offsetTop + last.offsetHeight - box.clientHeight);
      position = Math.min(position, end);
      box.scrollTop = position;
      currentIndex = scrollSentenceIndex(currentIndex, sentences.length, position, visibleAnchor,
        index => rows.current[index]?.offsetTop ?? Infinity);
      previousRowTop = rows.current[currentIndex]?.offsetTop ?? previousRowTop;
      setIndex(current => current === currentIndex ? current : currentIndex);
      if (position >= end) {
        scrollingRef.current = false;
        setScrolling(false);
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => { window.cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', onVisibility); };
  }, [scrolling, editing, settings.speed, settings.position, sentences]);

  const pauseScroll = () => {
    scrollingRef.current = false;
    setScrolling(false);
  };
  const toggleScroll = () => {
    scrollingRef.current = !scrollingRef.current;
    setScrolling(scrollingRef.current);
  };

  const rememberSelection = () => {
    const selected = window.getSelection();
    if (selected?.rangeCount && editor.current?.contains(selected.anchorNode)) selection.current = selected.getRangeAt(0).cloneRange();
  };
  useEffect(() => {
    document.addEventListener('selectionchange', rememberSelection);
    return () => document.removeEventListener('selectionchange', rememberSelection);
  }, []);
  const command = (name: string, value?: string) => {
    if (!editor.current || !selection.current || selection.current.collapsed || !editor.current.contains(selection.current.commonAncestorContainer)) return;
    editor.current.focus();
    const selected = window.getSelection();
    selected?.removeAllRanges();
    selected?.addRange(selection.current);
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(name, false, value);
    rememberSelection();
    setHtml(editor.current.innerHTML);
  };
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(null); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', escape); };
  }, [menu]);

  const toggleSound = () => {
    const enabled = !soundRef.current;
    soundRef.current = enabled;
    setSoundEnabled(enabled);
    setVoiceError(false);
    setVoiceFallback(false);
    if (!enabled) player.stop();
  };
  const toggleEditing = () => {
    if (editing && !sentences.length) return;
    pauseScroll();
    soundRef.current = false;
    setSoundEnabled(false);
    setVoiceError(false);
    setVoiceFallback(false);
    player.stop();
    setEditing(!editing);
  };
  const clickSentence = (i: number) => {
    const selected = window.getSelection();
    if (selected && !selected.isCollapsed && viewport.current?.contains(selected.anchorNode)) return;
    pauseScroll();
    setIndex(i);
    if (!soundRef.current) return;
    setVoiceError(false);
    setVoiceFallback(false);
    const voiceSettings = loadSettings();
    void player.play(sentences[i].text, { ...voiceSettings, muted: false, language: 'zh-CN' });
  };
  const applyPresentationStyle = (name: string, value?: string) => {
    if (menu?.start === undefined || menu.end === undefined) return;
    const { start, end } = menu;
    const overlapping: Mark[] = [];
    let offset = 0;
    for (const piece of pieces) {
      if (offset < end && offset + piece.text.length > start) overlapping.push(piece.mark);
      offset += piece.text.length;
    }
    const disable = name === 'italic'
      ? overlapping.every(mark => mark.fontStyle === 'italic')
      : name === 'underline' && overlapping.every(mark => mark.textDecoration?.includes('underline'));
    const container = document.createElement('div');
    const append = (content: string, mark: Mark) => {
      if (!content) return;
      const span = document.createElement('span');
      Object.assign(span.style, mark);
      span.textContent = content;
      container.appendChild(span);
    };
    offset = 0;
    for (const piece of pieces) {
      const localStart = Math.max(0, Math.min(piece.text.length, start - offset));
      const localEnd = Math.max(localStart, Math.min(piece.text.length, end - offset));
      append(piece.text.slice(0, localStart), piece.mark);
      const mark = { ...piece.mark };
      if (name === 'removeFormat') {
        for (const key of Object.keys(mark) as (keyof Mark)[]) delete mark[key];
      } else if (name === 'hiliteColor') {
        mark.backgroundColor = value;
      } else if (name === 'italic') {
        mark.fontStyle = disable ? '' : 'italic';
      } else if (name === 'underline') {
        mark.textDecoration = disable ? '' : 'underline';
      }
      append(piece.text.slice(localStart, localEnd), mark);
      append(piece.text.slice(localEnd), piece.mark);
      offset += piece.text.length;
    }
    setHtml(container.innerHTML);
    window.getSelection()?.removeAllRanges();
  };
  const applyStyle = (name: string, value?: string) => {
    if (menu?.start !== undefined) applyPresentationStyle(name, value);
    else command(name, value);
    setMenu(null);
  };
  const showPresentationMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    const selected = window.getSelection();
    if (!selected?.rangeCount || selected.isCollapsed || !viewport.current) return;
    const range = selected.getRangeAt(0);
    if (!viewport.current.contains(range.commonAncestorContainer)) return;
    if (!Array.from(range.getClientRects()).some(rect =>
      event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom)) return;
    const chars = Array.from(viewport.current.querySelectorAll<HTMLElement>('[data-source-start]'))
      .filter(element => {
        const node = element.firstChild;
        if (!node || node.nodeType !== Node.TEXT_NODE || !range.intersectsNode(node)) return false;
        if (range.startContainer === node && range.startOffset >= (node.textContent?.length ?? 0)) return false;
        if (range.endContainer === node && range.endOffset === 0) return false;
        return true;
      });
    if (!chars.length) return;
    const start = Number(chars[0].dataset.sourceStart);
    const end = Number(chars[chars.length - 1].dataset.sourceEnd);
    event.preventDefault();
    setMenu({ x: Math.max(8, Math.min(event.clientX, window.innerWidth - 260)), y: Math.max(8, Math.min(event.clientY, window.innerHeight - 200)), start, end });
  };
  const palette = (context = false) => <span className="script-palette">
    {highlightColors.map((color, i) => <button
      key={color}
      type="button"
      className="script-swatch"
      style={{ backgroundColor: color }}
      aria-label={`${t.scriptHighlightColor} ${t.scriptColorNames[i]}`}
      title={`${t.scriptHighlightColor} ${t.scriptColorNames[i]}`}
      onMouseDown={event => event.preventDefault()}
      onClick={() => { if (context) applyStyle('hiliteColor', color); else command('hiliteColor', color); }}
    />)}
  </span>;
  const update = <K extends keyof Settings>(name: K, value: Settings[K]) => setSettings(current => ({ ...current, [name]: value }));
  const selectSentence = (delta: number) => { pauseScroll(); setIndex(current => Math.max(0, Math.min(sentences.length - 1, current + delta))); };

  const renderedSentences = useMemo(() => {
    let offset = 0;
    const characters = pieces.flatMap(piece => Array.from(piece.text, char => {
      const item = { char, mark: piece.mark, offset };
      offset += char.length;
      return item;
    }));
    let characterIndex = 0;
    return sentences.map(sentence => {
      const source = text.slice(sentence.sourceStart, sentence.sourceEnd);
      const start = sentence.sourceStart + source.length - source.trimStart().length;
      const end = sentence.sourceEnd;
      while (characterIndex < characters.length && characters[characterIndex].offset < start) characterIndex++;
      const chars = [];
      while (characterIndex < characters.length && characters[characterIndex].offset < end) {
        const item = characters[characterIndex++];
        if (!/[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]/.test(item.char)) chars.push(item);
      }
      while (chars.length && /\s/.test(chars[chars.length - 1].char)) chars.pop();
      return { chars, readings: scriptPinyin(sentence.text) };
    });
  }, [pieces, sentences, text]);

  return <div className="script-prompter">
    <div className="script-toolbar">
      <button className="script-screen-switch" onClick={toggleEditing}>{!editing && <span aria-hidden="true">⬅</span>}{editing ? t.scriptPresent : t.scriptEdit}{editing && <span aria-hidden="true">➡</span>}</button>
      <button aria-pressed={settings.keepAwake} className="script-keep-awake" onClick={() => update('keepAwake', !settings.keepAwake)}>{t.keepAwake} {settings.keepAwake ? '✓' : ''}</button>
      {!editing && settings.keepAwake && <span role="status" className={wakeStatus === 'active' ? 'script-awake-active' : undefined}>{wakeStatus === 'active' ? t.keepAwakeActive : wakeStatus === 'unavailable' ? t.keepAwakeUnavailable : ''}</span>}
      {!editing && <button className={soundEnabled ? 'script-sound is-on' : 'script-sound'} aria-pressed={soundEnabled} onClick={toggleSound}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z" />{soundEnabled ? <><path d="M15 9a4 4 0 0 1 0 6" /><path d="M18 6a8 8 0 0 1 0 12" /></> : <><path d="m16 9 5 6" /><path d="m21 9-5 6" /></>}</svg>{soundEnabled ? t.scriptSoundOff : t.scriptSoundOn}</button>}
      {!editing && <button onClick={toggleScroll} aria-pressed={scrolling}>{scrolling ? t.scriptPause : t.scriptPlay}</button>}
      {editing ? <>
        <label>{t.scriptFont} <select defaultValue="" onChange={e => { command('fontName', e.target.value); e.target.value = ''; }}><option value="" disabled>—</option><option value="sans-serif">Sans-serif</option><option value="serif">Serif</option><option value="monospace">Monospace</option></select></label>
        <button onMouseDown={e => e.preventDefault()} onClick={() => command('bold')}>{t.scriptBold}</button>
        <button onMouseDown={e => e.preventDefault()} onClick={() => command('underline')}>{t.scriptUnderline}</button>
        <button onMouseDown={e => e.preventDefault()} onClick={() => command('italic')}>{t.scriptItalic}</button>
        <label>{t.scriptTextColor} <input type="color" value={textColor} onChange={e => setTextColor(e.target.value)} /></label><button onMouseDown={e => e.preventDefault()} onClick={() => command('foreColor', textColor)}>{t.scriptApply}</button>
        <span className="script-highlight-label">{t.scriptHighlight} {palette()}</span>
        <button onMouseDown={e => e.preventDefault()} onClick={() => command('removeFormat')}>{t.scriptClear}</button>
        <label>{t.scriptTranslation} <select value={settings.translation} onChange={e => update('translation', e.target.value as Settings['translation'])}><option value="off">{t.scriptTranslationOff}</option><option value="sentence">{t.scriptTranslationSentence}</option><option value="paragraph">{t.scriptTranslationParagraph}</option></select></label>
      </> : <>
        <label>{t.scriptSpeed} <input type="range" min="1" max="40" value={settings.speed} onChange={e => update('speed', +e.target.value)} /> {settings.speed}</label>
        <label>{t.scriptAlign} <select value={settings.align} onChange={e => update('align', e.target.value as Settings['align'])}><option value="left">{t.scriptAlignLeft}</option><option value="center">{t.scriptAlignCenter}</option></select></label>
        <button aria-pressed={settings.mirrorX} className={settings.mirrorX ? 'is-on' : ''} onClick={() => update('mirrorX', !settings.mirrorX)}>{t.scriptMirrorHorizontal}</button>
        <button aria-pressed={settings.mirrorY} className={settings.mirrorY ? 'is-on' : ''} onClick={() => update('mirrorY', !settings.mirrorY)}>{t.scriptMirrorVertical}</button>
        <label>{t.scriptBackground} <input type="color" value={settings.background} onChange={e => update('background', e.target.value)} /></label>
        <label>{t.scriptBaseColor} <input type="color" value={settings.baseColor} onChange={e => update('baseColor', e.target.value)} /></label>
        <label>{t.scriptMargin} <input type="range" min="0" max="35" value={settings.margin} onChange={e => update('margin', +e.target.value)} /> {settings.margin}%</label>
        <label>{t.scriptSize} <input type="range" min="20" max="90" value={settings.size} onChange={e => update('size', +e.target.value)} /> {settings.size}px</label>
        <label>{t.scriptPinyin} <select value={settings.pinyinPosition} onChange={e => update('pinyinPosition', e.target.value as Settings['pinyinPosition'])}><option value="above">{t.pinyinAbove}</option><option value="below">{t.pinyinBelow}</option><option value="off">{t.pinyinOff}</option></select></label>
        <label>{t.scriptPinyinSize} <input type="range" min="9" max="40" value={settings.pinyinSize} onChange={e => update('pinyinSize', +e.target.value)} /> {settings.pinyinSize}px</label>
        <label>{t.scriptPinyinColor} <input type="color" value={settings.pinyinColor} onChange={e => update('pinyinColor', e.target.value)} /></label>
        <label>{t.scriptTranslation} <select value={settings.translation} onChange={e => update('translation', e.target.value as Settings['translation'])}><option value="off">{t.scriptTranslationOff}</option><option value="sentence">{t.scriptTranslationSentence}</option><option value="paragraph">{t.scriptTranslationParagraph}</option></select></label>
        <label>{t.scriptPosition} <input type="range" min="0" max="100" value={settings.position} onChange={e => update('position', +e.target.value)} /></label>
      </>}
    </div>
    {saveError && <p role="alert">{t.scriptSaveError}</p>}
    {settings.translation !== 'off' && <p className="script-voice-notice">{t.scriptTranslationNotice}</p>}
    {!editing && settings.translation !== 'off' && <p role="status" className="script-voice-notice">{translation.completed === sentences.length ? t.scriptTranslationReady(sentences.length) : t.scriptTranslationProgress(translation.completed, sentences.length)} {translation.failed && <button onClick={() => translation.retry()}>{t.retry}</button>}</p>}
    {translation.saveFailed && <p role="alert">{t.scriptTranslationCacheError}</p>}
    {!editing && soundEnabled && <p className="script-voice-notice">{t.scriptVoiceSettings}</p>}
    {voiceFallback && <p role="status">{t.scriptVoiceFallback}</p>}
    {voiceError && <p role="alert">{t.scriptVoiceError}</p>}
    {editing ? <>
      <div key="editor" ref={editor} className="script-editor" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={t.scriptPlaceholder} data-placeholder={t.scriptPlaceholder}
        onInput={e => { setHtml(e.currentTarget.innerHTML); setIndex(0); rememberSelection(); }}
        onKeyUp={rememberSelection} onMouseUp={rememberSelection}
        onContextMenu={event => {
          const selected = window.getSelection();
          if (!selected?.rangeCount) return;
          const range = selected.getRangeAt(0);
          if (range.collapsed || !editor.current?.contains(range.commonAncestorContainer)) return;
          const insideSelection = Array.from(range.getClientRects()).some(rect =>
            event.clientX >= rect.left && event.clientX <= rect.right &&
            event.clientY >= rect.top && event.clientY <= rect.bottom);
          if (!insideSelection) return;
          selection.current = range.cloneRange();
          event.preventDefault();
          setMenu({ x: Math.max(8, Math.min(event.clientX, window.innerWidth - 260)), y: Math.max(8, Math.min(event.clientY, window.innerHeight - 110)) });
        }}
        onDrop={e => { e.preventDefault(); editor.current?.focus(); document.execCommand('insertText', false, e.dataTransfer.getData('text/plain')); }}
        onPaste={e => {
          e.preventDefault();
          const plain = e.clipboardData.getData('text/plain');
          if (!plain) return;
          const formatted = clipboardHtml(e.clipboardData.getData('text/html'), plain);
          document.execCommand(formatted === null ? 'insertText' : 'insertHTML', false, formatted ?? plain);
        }} />

      {!sentences.length && <p>{t.scriptEmpty}</p>}
    </> : <>
      <div key="stage" className={settings.translation === 'paragraph' ? 'script-stage has-translation' : 'script-stage'}>
      <div className="script-viewport" ref={viewport} onContextMenu={showPresentationMenu} onWheel={pauseScroll} onTouchStart={pauseScroll} onPointerDown={pauseScroll} style={{ '--script-size': `${settings.size}px`, '--pinyin-size': `${settings.pinyinSize}px`, '--pinyin-color': settings.pinyinColor, '--script-background': settings.background, '--script-color': settings.baseColor, '--script-margin': `${settings.margin}%`, '--mirror-x': settings.mirrorX ? -1 : 1, '--mirror-y': settings.mirrorY ? -1 : 1, textAlign: settings.align } as CSSProperties}>
        <div className="script-spacer" />
        {sentences.map((_sentence, i) => {
          const { chars, readings } = renderedSentences[i];
          const active = i >= safeIndex && i < safeIndex + 3;
          return <div key={i} ref={el => { rows.current[i] = el; }} className={`script-row ${active ? 'is-active' : ''}`} onClick={() => clickSentence(i)}>
            {chars.map((item, j) => {
              const reading = readings[j];
              const style: CSSProperties = item.mark;
              return settings.pinyinPosition !== 'off'
                ? <ruby key={j} className={settings.pinyinPosition === 'below' ? 'is-below' : ''} style={style}><span data-source-start={item.offset} data-source-end={item.offset + item.char.length}>{item.char}</span><rt>{reading !== item.char ? reading : ''}</rt></ruby>
                : <span key={j} style={style} data-source-start={item.offset} data-source-end={item.offset + item.char.length}>{item.char}</span>;
            })}
            {settings.translation === 'sentence' && <div className="script-translation" onClick={event => event.stopPropagation()} aria-live={safeIndex === i ? 'polite' : 'off'}>
              {translation.translations[i] || (translation.failed ? t.statusError : t.scriptTranslationWaiting)}
            </div>}
          </div>;
        })}
        <div className="script-spacer" />
      </div>
      {settings.translation === 'paragraph' && <div className="script-translation script-translation-fixed" tabIndex={0} aria-live="polite" style={{ transform: `scale(${settings.mirrorX ? -1 : 1}, ${settings.mirrorY ? -1 : 1})` }}>
        {translationContent}
      </div>}
      </div>
      <div className="script-navigation"><button onClick={() => selectSentence(-1)} disabled={safeIndex === 0}>↑ {t.scriptPrevious}</button><span>{safeIndex + 1} / {sentences.length}</span><button onClick={() => selectSentence(1)} disabled={safeIndex >= sentences.length - 1}>↓ {t.scriptNext}</button></div>
    </>}
    {menu && <div className="script-context-menu" role="group" aria-label={t.scriptHighlight} style={{ left: menu.x, top: menu.y }} onPointerDown={event => event.stopPropagation()}>
      <span>{t.scriptHighlight}</span>
      {palette(true)}
      <button onMouseDown={event => event.preventDefault()} onClick={() => applyStyle('underline')}>{t.scriptUnderline}</button>
      <button onMouseDown={event => event.preventDefault()} onClick={() => applyStyle('italic')}>{t.scriptItalic}</button>
      <button onMouseDown={event => event.preventDefault()} onClick={() => applyStyle('removeFormat')}>{t.scriptClear}</button>
    </div>}
  </div>;
}
