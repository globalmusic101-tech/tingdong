import { describe, expect, it } from 'vitest';
import { scrollSentenceIndex } from '../scrollPosition';

describe('자동 스크롤 문장 위치', () => {
  const offsets = [0, 170, 450, 520];
  const at = (index: number) => offsets[index];

  it('서로 다른 높이의 문장에서도 고정 기준선으로 앞으로만 진행한다', () => {
    let index = 0;
    for (const position of [60, 69, 70, 71, 80, 100, 120]) {
      const next = scrollSentenceIndex(index, offsets.length, position, 100, at);
      expect(next).toBeGreaterThanOrEqual(index);
      index = next;
    }
    expect(index).toBe(1);
  });

  it('수동으로 위로 이동한 뒤 다시 재생하면 해당 위치로 돌아간다', () => {
    expect(scrollSentenceIndex(3, offsets.length, 10, 100, at)).toBe(0);
    expect(scrollSentenceIndex(0, offsets.length, 360, 100, at)).toBe(2);
  });
});
