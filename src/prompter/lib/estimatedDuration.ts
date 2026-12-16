import { hanCount } from './extractChinese';
import { silentSeconds } from './tts/player';
import type { Sentence } from './splitSentences';

/** 전체 원고를 한 번 연속 재생할 때의 예상 초. */
export function estimatedDuration(sentences: Sentence[], options: { muted: boolean; rate: number; pace: number | null; autoAdvance: boolean; gapMs: number }): number | 'measuring' | 'unavailable' {
  const counts = sentences.map(sentence => hanCount(sentence.text));
  const gap = options.autoAdvance ? Math.max(0, sentences.length - 1) * options.gapMs / 1000 : 0;
  if (options.muted) return counts.reduce((sum, count) => sum + silentSeconds(count, options.rate), 0) + gap;
  if (sentences.some((sentence, i) => counts[i] === 0 || /[^\p{Script=Han}]/u.test(sentence.text.replace(/[^\p{L}]/gu, '')))) return 'unavailable';
  if (!options.pace || options.pace <= 0) return 'measuring';
  return counts.reduce((sum, count) => sum + count, 0) * 60 / options.pace + gap;
}
