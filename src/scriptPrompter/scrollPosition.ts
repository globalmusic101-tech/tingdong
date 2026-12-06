/** 고정된 기준선과 문장 시작 위치를 비교해 현재 읽는 문장을 찾습니다. */
export function scrollSentenceIndex(
  current: number,
  count: number,
  position: number,
  anchor: number,
  offsetAt: (index: number) => number,
): number {
  let index = current;
  const readingLine = position + anchor;
  while (index > 0 && offsetAt(index) > readingLine) index--;
  while (index + 1 < count && offsetAt(index + 1) <= readingLine) index++;
  return index;
}
