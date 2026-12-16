import type { CSSProperties } from 'react';
import type { Sentence } from './splitSentences';

export type FormatSpan = { start: number; end: number; style: CSSProperties };
const key = 'prompter.formatting.v1';

export function loadFormatting(text: string): FormatSpan[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    return saved?.text === text && Array.isArray(saved.spans) ? saved.spans.filter((s: FormatSpan) => Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end <= text.length && s.start < s.end && s.style && typeof s.style === 'object') : [];
  } catch { return []; }
}
export function saveFormatting(text: string, spans: FormatSpan[]): void {
  try { localStorage.setItem(key, JSON.stringify({ text, spans })); } catch { /* 원고는 별도로 저장된다 */ }
}

/** 편집된 부분의 서식은 안전하게 버리고 나머지 범위는 이동한다. */
export function rebaseFormatting(oldText: string, nextText: string, spans: FormatSpan[]): FormatSpan[] {
  let start = 0;
  while (start < oldText.length && start < nextText.length && oldText[start] === nextText[start]) start++;
  let oldEnd = oldText.length, newEnd = nextText.length;
  while (oldEnd > start && newEnd > start && oldText[oldEnd - 1] === nextText[newEnd - 1]) { oldEnd--; newEnd--; }
  return replaceFormattingRange(spans, start, oldEnd, newEnd - start);
}

export function replaceFormattingRange(spans: FormatSpan[], start: number, oldEnd: number, insertedLength: number): FormatSpan[] {
  const delta = insertedLength - (oldEnd - start);
  return spans.flatMap(span => {
    const out: FormatSpan[] = [];
    if (span.start < start) out.push({ ...span, end: Math.min(span.end, start) });
    if (span.end > oldEnd) out.push({ ...span, start: Math.max(span.start, oldEnd) + delta, end: span.end + delta });
    return out.filter(item => item.start < item.end);
  });
}

export function clipboardFormatting(html: string, plain: string): FormatSpan[] | null {
  if (!html || !plain) return null;
  const template = document.createElement('template');
  const fragment = html.match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/i);
  template.innerHTML = fragment ? fragment[1] : html;
  const chars: { char: string; style: CSSProperties }[] = [];
  const omit = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'IMG', 'SVG', 'VIDEO', 'AUDIO', 'LINK', 'META']);
  const walk = (node: Node, inherited: CSSProperties) => {
    if (node.nodeType === Node.TEXT_NODE) {
      for (const char of node.textContent || '') chars.push({ char, style: inherited });
      return;
    }
    if (!(node instanceof HTMLElement) || omit.has(node.tagName)) return;
    const style = { ...inherited };
    if (node.tagName === 'B' || node.tagName === 'STRONG') style.fontWeight = 'bold';
    if (node.tagName === 'I' || node.tagName === 'EM') style.fontStyle = 'italic';
    if (node instanceof HTMLFontElement && node.color) style.color = node.color;
    if (node.style.color) style.color = node.style.color;
    if (node.style.backgroundColor && node.style.backgroundColor !== 'transparent') style.backgroundColor = node.style.backgroundColor;
    if (node.style.fontWeight) style.fontWeight = node.style.fontWeight;
    if (node.style.fontStyle) style.fontStyle = node.style.fontStyle;
    const highlight = node.getAttribute('style')?.match(/(?:mso-highlight|background-color)\s*:\s*([^;]+)/i)?.[1]?.trim();
    if (!style.backgroundColor && highlight && CSS.supports('background-color', highlight)) style.backgroundColor = highlight;
    const background = node.getAttribute('bgcolor');
    if (!style.backgroundColor && background && CSS.supports('background-color', background)) style.backgroundColor = background;
    for (const child of node.childNodes) walk(child, style);
  };
  for (const child of template.content.childNodes) walk(child, {});
  const significant = chars.filter(item => !/\s/u.test(item.char));
  const plainChars = [...plain].filter(char => !/\s/u.test(char));
  if (significant.length !== plainChars.length || significant.some((item, i) => item.char !== plainChars[i])) return null;
  const spans: FormatSpan[] = [];
  let offset = 0, index = 0;
  for (const char of plain) {
    if (!/\s/u.test(char)) {
      const style = significant[index++].style;
      if (Object.keys(style).length) spans.push({ start: offset, end: offset + char.length, style });
    }
    offset += char.length;
  }
  return spans;
}

/** 변환 후 원문에서 확실히 찾은 문장에만 서식을 적용한다. */
export function sentenceStyles(text: string, sentences: Sentence[], spans: FormatSpan[]): CSSProperties[][] {
  let previousEnd = 0;
  return sentences.map(sentence => {
    if (sentence.parts && sentence.parts.length > 1) {
      const styles = sentenceStyles(text, sentence.parts, spans);
      const result: CSSProperties[] = [];
      sentence.parts.forEach((part, i) => {
        if (i && /^\s/.test(text.slice(part.sourceStart, part.sourceEnd))) result.push({});
        result.push(...styles[i]);
      });
      previousEnd = sentence.sourceEnd;
      return result;
    }
    const start = Math.max(sentence.sourceStart, previousEnd);
    const source = text.slice(start, sentence.sourceEnd);
    const compact = (s: string) => [...s].filter(char => !/[\s\\/]/u.test(char)).join('');
    const target = compact(sentence.text);
    if (!target) return [...sentence.text].map(() => ({}));
    const positions: number[] = [];
    let pos = 0;
    const sourceCompact = [...source].filter(char => { const keep = !/[\s\\/]/u.test(char); if (keep) positions.push(start + pos); pos += char.length; return keep; }).join('');
    const offset = sourceCompact.indexOf(target);
    if (offset < 0 || sourceCompact.indexOf(target, offset + 1) >= 0) return [...sentence.text].map(() => ({}));
    let mapped = [...sourceCompact.slice(0, offset)].length;
    let last = positions[mapped] ?? start;
    const result = [...sentence.text].map(char => {
      if (!/[\s\\/]/u.test(char)) last = positions[mapped++] ?? last;
      return Object.assign({}, ...spans.filter(span => span.start <= last && last < span.end).map(span => span.style));
    });
    previousEnd = last + 1;
    return result;
  });
}
