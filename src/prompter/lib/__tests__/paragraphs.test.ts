import { describe, expect, it } from 'vitest';
import { splitParagraphs, splitSentences } from '../splitSentences';
import { sentenceStyles } from '../scriptFormatting';
import { scriptTranslations } from '../scriptTranslations';

describe('읽기 문단', () => {
  it('원고 줄을 문단으로 묶고 기존 문장별 언어 필터를 유지한다', () => {
    const raw = '好，游戏到这里。怎么样？有趣吗？这里有两件事值得我们看看。\n한국어입니다.\n[안내]\n下一段。第二句！';
    const paragraphs = splitParagraphs(raw, { readMode: 'chinese', skipBracketedLines: true }).sentences;
    expect(paragraphs.map(p => p.text)).toEqual(['好，游戏到这里。怎么样？有趣吗？这里有两件事值得我们看看。', '下一段。第二句！']);
    const old = splitSentences(raw, { readMode: 'chinese', skipBracketedLines: true }).sentences;
    expect(paragraphs.flatMap(p => p.parts!.map(part => part.text))).toEqual(old.map(p => p.text));
    expect(raw.slice(paragraphs[1].sourceStart, paragraphs[1].sourceEnd)).toBe('下一段。第二句！');
  });
  it('여러 문장에 걸친 원래 글자 서식과 인접한 한국어 번역을 보존한다', () => {
    const raw = '이것은 충분히 긴 한국어 번역입니다.\n\n你好。再见！';
    const paragraphs = splitParagraphs(raw, { readMode: 'chinese' }).sentences;
    const start = raw.indexOf('再');
    const styles = sentenceStyles(raw, paragraphs, [{ start, end: start + 1, style: { color: 'red' } }]);
    expect(styles[0][3]).toEqual({ color: 'red' });
    expect(scriptTranslations(raw, paragraphs)[0]).toBe('이것은 충분히 긴 한국어 번역입니다.');
  });
});
