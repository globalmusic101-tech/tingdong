import { describe, expect, it } from 'vitest';
import { presentationSentences } from '../presentationSentences';
import { scriptTranslations } from '../../prompter/lib/scriptTranslations';

describe('원고 발표 화면', () => {
  it('한국어 원고는 표시하지 않고 대응하는 중국어의 번역으로 보존한다', () => {
    const raw = '하나님께서 세상을 사랑하셨습니다.\n神爱世人。';
    const sentences = presentationSentences(raw);
    expect(sentences.map(s => s.text)).toEqual(['神爱世人。']);
    expect(scriptTranslations(raw, sentences)).toEqual(['하나님께서 세상을 사랑하셨습니다.']);
  });
  it('혼합 문장에서도 한국어를 제외하고 숫자와 영어 원문은 보존한다', () => {
    const sentences = presentationSentences('2026년입니다.\n神 사랑 爱。\nHello world.\n2026');
    expect(sentences.map(s => s.text)).toEqual(['神  爱。', 'Hello world.', '2026']);
  });
});
