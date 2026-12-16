import type { Sentence } from './splitSentences';

type Block = { kind: 'ko' | 'zh' | 'other'; text: string; start: number; end: number };
const hangul = /[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]/;
const han = /[\u3400-\u9fff\uf900-\ufaff]/;

/** 원고에서 확실히 인접한 한국어 → 중국어 문단만 한 번씩 대응한다. */
export function scriptTranslations(raw: string, sentences: Sentence[]): (string | undefined)[] {
  const blocks: Block[] = [];
  let offset = 0;
  let previousBlank = false;
  for (const line of raw.split('\n')) {
    const text = line.trim();
    const start = offset;
    offset += line.length + 1;
    if (!text) { previousBlank = true; continue; }
    const hasKo = hangul.test(text);
    const hasZh = han.test(text);
    const note = /^\s*(?:#|(?:제목|메모|참고|안내|주)\s*[:：])/.test(text);
    const kind = note || hasKo === hasZh ? 'other' : hasKo ? 'ko' : 'zh';
    const last = blocks[blocks.length - 1];
    if (!previousBlank && last && kind !== 'other' && last.kind === kind) {
      last.text += `\n${text}`;
      last.end = start + line.length;
    } else {
      blocks.push({ kind, text, start, end: start + line.length });
    }
    previousBlank = false;
  }
  const result: (string | undefined)[] = sentences.map(() => undefined);
  for (let i = 0; i + 1 < blocks.length; i++) {
    const ko = blocks[i];
    const zh = blocks[i + 1];
    if (ko.kind !== 'ko' || zh.kind !== 'zh') continue;
    if (ko.text.length < 12 && !/[.!?。！？]/.test(ko.text)) continue;
    sentences.forEach((sentence, index) => {
      if (sentence.sourceStart >= zh.start && sentence.sourceEnd <= zh.end) result[index] = ko.text;
    });
    i++;
  }
  return result;
}
