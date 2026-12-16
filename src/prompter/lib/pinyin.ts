import { pinyin } from 'pinyin-pro';

/** 라이브러리 사전에서 잘못 읽는 단어만 문장 단위로 보정한다. */
export function scriptPinyin(text: string): string[] {
  const readings = pinyin(text, { type: 'array', toneType: 'symbol' });
  const chars = [...text];
  for (let i = 0; i < chars.length - 1; i++) {
    if (chars[i] === '重' && chars[i + 1] === '置') readings[i] = 'chóng';
    if (chars[i] === '隆' && chars[i + 1] === '重') readings[i + 1] = 'zhòng';
  }
  return readings;
}
