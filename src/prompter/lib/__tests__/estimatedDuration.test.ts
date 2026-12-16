import { describe, expect, it } from 'vitest';
import { estimatedDuration } from '../estimatedDuration';
import { splitSentences } from '../splitSentences';

const options = { muted: false, rate: 1, pace: 120, autoAdvance: true, gapMs: 1000 };
describe('전체 예상 시간', () => {
  it('한자 실측 속도와 문장 간격으로 전체 원고 한 번을 계산한다', () => {
    const sentences = splitSentences('你好。\n世界。', { readMode: 'raw' }).sentences;
    expect(estimatedDuration(sentences, options)).toBe(3);
    expect(estimatedDuration(sentences, { ...options, pace: null })).toBe('measuring');
    expect(estimatedDuration(sentences, { ...options, muted: true })).toBeCloseTo(2.2);
  });
  it('다른 언어가 들어가면 실측 한자 속도로 추정하지 않는다', () => {
    const sentences = splitSentences('你好 hello。', { readMode: 'raw' }).sentences;
    expect(estimatedDuration(sentences, options)).toBe('unavailable');
  });
  it('대괄호 주석은 예상 시간에서도 빠진다', () => {
    const sentences = splitSentences('[跳过这句]\n你好。', { readMode: 'raw', skipBracketedLines: true }).sentences;
    expect(estimatedDuration(sentences, options)).toBe(1);
  });
});
