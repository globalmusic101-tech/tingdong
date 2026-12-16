import { useEffect, useMemo, useRef, useState } from 'react';
import { groupSentencesForFree, translateFree } from '../lib/translate';
import { targetLangFor, type UiLang } from '../lib/i18n';

const CACHE_KEY = 'scriptPrompter.translationCache.v1';
type Cache = Record<string, (string | null)[]>;
type Result = { translations: (string | null)[]; completed: number; failed: boolean; saveFailed: boolean };

function loadCache(): Cache {
  try {
    const value = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, result]) =>
      Array.isArray(result) && result.every(item => item === null || (typeof item === 'string' && item.trim())))) as Cache;
  } catch { return {}; }
}

function batchKey(lang: UiLang, sentences: string[]): string {
  return JSON.stringify([lang, sentences]);
}

export async function translateScriptBatch(
  input: string[],
  lang: UiLang,
  signal: AbortSignal,
  existing: (string | null)[],
  onItems: (items: { index: number; value: string }[]) => void,
): Promise<void> {
  if (!existing.some(Boolean)) {
    const joined = await translateFree(input.join('\n'), targetLangFor(lang), signal, true);
    const lines = input.length === 1 ? [joined.trim()] : joined.split('\n').map(line => line.trim());
    if (lines.length === input.length && lines.every(Boolean)) {
      signal.throwIfAborted();
      onItems(lines.map((value, index) => ({ index, value })));
      return;
    }
  }
  for (let index = 0; index < input.length; index++) {
    if (existing[index]) continue;
    signal.throwIfAborted();
    const translated = (await translateFree(input[index], targetLangFor(lang), signal, true)).trim();
    if (!translated) throw new Error('empty translation');
    signal.throwIfAborted();
    onItems([{ index, value: translated }]);
  }
}

export function useScriptTranslation(
  sentences: readonly string[],
  lang: UiLang,
  enabled: boolean,
  currentIndex: number,
  supplied: readonly (string | undefined)[] = [],
) {
  const textsKey = JSON.stringify(sentences);
  const texts = useMemo(() => JSON.parse(textsKey) as string[], [textsKey]);
  const [cache] = useState<Cache>(loadCache);
  const saveFailedRef = useRef(false);
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result & { source: string }>({
    source: '', translations: [], completed: 0, failed: false, saveFailed: false,
  });
  const suppliedKey = JSON.stringify(supplied);
  const source = JSON.stringify([lang, textsKey, suppliedKey]);

  useEffect(() => {
    if (!enabled || !texts.length) return;
    const controller = new AbortController();
    const provided = JSON.parse(suppliedKey) as (string | null)[];
    const missing = texts.map((_, index) => index).filter(index => !provided[index]);
    const groups = groupSentencesForFree(missing.map(index => texts[index])).map(group => group.map(index => missing[index]));
    const translations: (string | null)[] = texts.map((_, index) => provided[index] || null);
    const pending: number[][] = [];
    for (const group of groups) {
      const input = group.map(i => texts[i]);
      const cached = cache[batchKey(lang, input)];
      if (cached?.length === group.length) group.forEach((index, i) => { translations[index] = cached[i]; });
      if (group.some(index => !translations[index])) pending.push(group);
    }

    const focus = pending.findIndex(group => group.includes(currentIndexRef.current));
    if (focus > 0) pending.unshift(...pending.splice(focus, 1));

    const publish = (failed = false) => {
      if (controller.signal.aborted) return;
      setResult({ source, translations: [...translations], completed: translations.filter(Boolean).length, failed, saveFailed: saveFailedRef.current });
    };
    publish();

    const run = async () => {
      try {
        for (const group of pending) {
          controller.signal.throwIfAborted();
          const input = group.map(i => texts[i]);
          const key = batchKey(lang, input);
          const existing = cache[key];
          if (existing?.length === group.length) {
            group.forEach((index, i) => { translations[index] = existing[i]; });
            if (existing.every(Boolean)) { publish(); continue; }
          }
          const save = () => {
            cache[key] = group.map(index => translations[index]);
            try {
              localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
              saveFailedRef.current = false;
            } catch { saveFailedRef.current = true; }
            publish();
          };
          await translateScriptBatch(
            input,
            lang,
            controller.signal,
            group.map(index => translations[index]),
            items => {
              items.forEach(({ index, value }) => { translations[group[index]] = value; });
              save();
            },
          );
        }
      } catch {
        if (!controller.signal.aborted) publish(true);
      }
    };
    void run();
    return () => controller.abort();
  }, [enabled, texts, textsKey, lang, source, suppliedKey, attempt, cache]);

  const visible = result.source === source
    ? result
    : { translations: Array<string | null>(texts.length).fill(null), completed: 0, failed: false, saveFailed: false };
  return { ...visible, retry: () => setAttempt(value => value + 1) };
}
