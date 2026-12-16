import { describe, expect, it } from 'vitest';
import { rebaseFormatting, sentenceStyles } from '../scriptFormatting';
import { splitSentences } from '../splitSentences';

describe('읽기 연습 원고 서식', () => {
  it('수정된 부분은 지우고 나머지 서식은 새로운 위치로 이동한다', () => {
    const spans = [{ start: 0, end: 4, style: { fontWeight: 'bold' } }];
    expect(rebaseFormatting('你好世界', '你好美丽世界', spans)).toEqual([
      { start: 0, end: 2, style: { fontWeight: 'bold' } },
      { start: 4, end: 6, style: { fontWeight: 'bold' } },
    ]);
  });
  it('반복되는 원고와 분할 문장에서 같은 위치에만 서식을 적용한다', () => {
    const raw = '你好世界。\n你好世界。';
    const sentences = splitSentences(raw, { readMode: 'raw' }).sentences;
    const styles = sentenceStyles(raw, sentences, [{ start: 6, end: 8, style: { color: 'red' } }]);
    expect(styles[0].every(style => !style.color)).toBe(true);
    expect(styles[1][0].color).toBe('red');
    expect(styles[1][2].color).toBeUndefined();
  });
  it('슬래시와 공백이 정리돼도 원래 글자의 서식을 보존한다', () => {
    const raw = '你好/世界。';
    const sentences = splitSentences(raw, { readMode: 'chinese', ignoreSlashes: true }).sentences;
    expect(sentenceStyles(raw, sentences, [{ start: 0, end: 2, style: { color: 'red' } }])[0][0].color).toBe('red');
  });
  it('중국어 사이의 공백을 제거한 문장도 원래 서식 위치를 찾는다', () => {
    const raw = '你好， 世界。';
    const sentences = splitSentences(raw, { readMode: 'chinese-english' }).sentences;
    expect(sentenceStyles(raw, sentences, [{ start: 4, end: 6, style: { backgroundColor: 'yellow' } }])[0][3].backgroundColor).toBe('yellow');
  });
});
