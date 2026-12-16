import type { Sentence } from './splitSentences';

/** 낭독 목록은 건드리지 않고 대괄호 줄을 다음 낭독 문장 앞에 배치한다. */
export function bracketNotes(source: string, sentences: Sentence[]): { text: string; start: number }[][] {
  const groups: { text: string; start: number }[][] = Array.from({ length: sentences.length + 1 }, () => []);
  let offset = 0;
  for (const line of source.split('\n')) {
    if (/^\[[^\n]*\]$/.test(line.trim())) {
      const next = sentences.findIndex(sentence => sentence.sourceStart > offset);
      groups[next < 0 ? sentences.length : next].push({ text: line.trim(), start: offset + line.length - line.trimStart().length });
    }
    offset += line.length + 1;
  }
  return groups;
}
