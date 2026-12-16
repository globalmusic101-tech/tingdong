import { describe, expect, it } from 'vitest';
import { scriptPinyin } from '../pinyin';

describe('읽기 연습 병음', () => {
  it('괄호와 복합어 안의 重置를 chóng zhì로 표시한다', () => {
    for (const text of ['如果人生有一个（重置）按钮?', '如果人生有一个重置键?', '重置']) {
      const index = [...text].indexOf('重');
      expect(scriptPinyin(text).slice(index, index + 2)).toEqual(['chóng', 'zhì']);
    }
  });

  it('중요하다는 뜻의 重要는 zhòng으로 유지한다', () => {
    expect(scriptPinyin('重要')).toEqual(['zhòng', 'yào']);
  });

  it('隆重庆祝에서 隆重을 lóng zhòng으로 표시한다', () => {
    const text = '春节时大家会隆重庆祝新年。';
    const index = [...text].indexOf('隆');
    expect(scriptPinyin(text).slice(index, index + 2)).toEqual(['lóng', 'zhòng']);
  });
});
