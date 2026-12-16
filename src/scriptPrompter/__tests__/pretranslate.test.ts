import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/translate', () => ({ translateFree: vi.fn(), groupSentencesForFree: vi.fn() }));
import { translateFree } from '../../lib/translate';
import { translateScriptBatch } from '../useScriptTranslation';

const translate = vi.mocked(translateFree);
afterEach(() => vi.resetAllMocks());

describe('원고 묶음 번역', () => {
  it('줄 수가 일치하면 같은 문장도 각각의 위치에 대응한다', async () => {
    translate.mockResolvedValueOnce('첫 번째\n두 번째');
    const saved: (string | null)[] = [null, null];
    await translateScriptBatch(['一样。', '一样。'], 'ko', new AbortController().signal, saved,
      items => { items.forEach(({ index, value }) => { saved[index] = value; }); });
    expect(saved).toEqual(['첫 번째', '두 번째']);
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it('줄 수 불일치 후 일부 성공과 오류가 나면 성공을 유지하고 빠진 문장만 재시도한다', async () => {
    translate.mockResolvedValueOnce('한 줄');
    translate.mockResolvedValueOnce('첫째');
    translate.mockRejectedValueOnce(new Error('429'));
    const saved: (string | null)[] = [null, null];
    const save = (items: { index: number; value: string }[]) => { items.forEach(({ index, value }) => { saved[index] = value; }); };
    await expect(translateScriptBatch(['一。', '二。'], 'ko', new AbortController().signal, saved, save)).rejects.toThrow('429');
    expect(saved).toEqual(['첫째', null]);
    translate.mockResolvedValueOnce('둘째');
    await translateScriptBatch(['一。', '二。'], 'ko', new AbortController().signal, saved, save);
    expect(saved).toEqual(['첫째', '둘째']);
    expect(translate).toHaveBeenLastCalledWith('二。', 'ko', expect.any(AbortSignal), true);
  });

  it('오류가 나면 다음 문장을 요청하지 않는다', async () => {
    translate.mockRejectedValueOnce(new Error('429'));
    await expect(translateScriptBatch(['一。', '二。'], 'ko', new AbortController().signal, [null, null], vi.fn())).rejects.toThrow('429');
    expect(translate).toHaveBeenCalledTimes(1);
  });
});
