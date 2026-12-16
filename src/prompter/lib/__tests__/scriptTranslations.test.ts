import { describe, expect, it } from 'vitest';
import { scriptTranslations } from '../scriptTranslations';
import { splitSentences } from '../splitSentences';

const pairs = (raw: string, splitLong = false) => {
  const sentences = splitSentences(raw, { readMode: 'chinese-english', splitLong, maxChars: 8 }).sentences;
  return sentences.map((s, i) => [s.text, scriptTranslations(raw, sentences)[i]]);
};

describe('원고에 포함된 번역', () => {
  it('한국어 문단 전체를 뒤따르는 중국어의 각 문장에 붙인다', () => {
    expect(pairs('어디로 돌아가고 싶나요? 어린 시절이 생각납니다.\n你想回到什么时候？有些人想回到小时候。'))
      .toEqual([['你想回到什么时候？', '어디로 돌아가고 싶나요? 어린 시절이 생각납니다.'], ['有些人想回到小时候。', '어디로 돌아가고 싶나요? 어린 시절이 생각납니다.']]);
  });
  it('반복 원문은 문자열이 아닌 위치로 짝짓고 빈 줄을 허용한다', () => {
    expect(pairs('첫 번째 한국어 번역입니다.\n\n你好世界。\n두 번째 한국어 번역입니다.\n你好世界。'))
      .toEqual([['你好世界。', '첫 번째 한국어 번역입니다.'], ['你好世界。', '두 번째 한국어 번역입니다.']]);
  });
  it('여러 줄 문단과 쉼표로 나뉜 문장의 번역을 보존한다', () => {
    const raw = '이것은 첫 번째 번역입니다.\n두 번째 줄입니다.\n这是很长的一句话，里面还有另一个部分，最后结束。';
    const result = pairs(raw, true);
    expect(result.length).toBeGreaterThan(1);
    expect(result.every(([, translation]) => translation === '이것은 첫 번째 번역입니다.\n두 번째 줄입니다.')).toBe(true);
  });
  it('제목·메모·혼합 줄이나 구분선은 짝을 만들지 않는다', () => {
    for (const raw of ['짧은 제목\n你好世界。', '메모: 연습하세요.\n你好世界。', '한국어와 中文混合。\n你好世界。', '번역 내용입니다.\n---\n你好世界。', '你好世界。']) {
      expect(pairs(raw).every(([, translation]) => translation === undefined)).toBe(true);
    }
  });
});
