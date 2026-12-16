import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadUiLang, saveUiLang, stringsFor, targetLangFor, type Strings, type UiLang } from './i18n';

type LangValue = {
  lang: UiLang;
  /** 번역 타깃 — 화면 언어를 따라간다 */
  target: 'ko' | 'en';
  t: Strings;
  setLang: (next: UiLang) => void;
};

const LangContext = createContext<LangValue | null>(null);

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<UiLang>(loadUiLang);

  const setLang = useCallback((next: UiLang) => {
    setLangState(next);
    saveUiLang(next);
  }, []);

  // 창 제목·트레이는 메인 프로세스가 그린다. 처음 정해진 언어와 바꾼 언어를 모두 알려야
  // 껍데기만 기기 언어로 남지 않는다. 웹에서는 다리가 없으니 아무 일도 하지 않는다.
  useEffect(() => {
    window.electronAPI?.syncUiLang?.(lang);
  }, [lang]);

  const value = useMemo<LangValue>(
    () => ({ lang, target: targetLangFor(lang), t: stringsFor(lang), setLang }),
    [lang, setLang],
  );

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangValue {
  const value = useContext(LangContext);
  // Provider 없이 쓰면 화면이 반쯤 한국어로 남는다 — 조용히 기본값을 주지 않는다
  if (!value) throw new Error('useLang은 LangProvider 안에서만 쓸 수 있습니다');
  return value;
}
