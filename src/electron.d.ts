import type { EngineConfig, LookupResult } from './lib/translate';

/** preload.cjs가 창에 붙여주는 다리 — 브라우저에서 열면 없을 수 있으므로 전부 선택적이다 */
export type ElectronAPI = {
  mp3Available?: () => Promise<boolean>;
  saveMp3?: (chunks: Uint8Array[], gapMs: number) => Promise<{ ok: boolean; code?: string }>;
  cancelMp3?: () => void;
  setDisplayLock?: (token: string, enabled: boolean) => Promise<boolean>;
  onTranslateText: (cb: (data: {
    text: string;
    pinyin: string;
    copyFailed?: boolean;
    isAccessibilityTrusted?: boolean;
    engine?: EngineConfig;
  }) => void) => void;
  closePopup: () => void;
  setPinned: (pinned: boolean) => void;
  resize: (height: number) => void;
  requestAccessibility?: () => void;
  /** 번역기 탭의 엔진 설정을 팝업 창에도 넘겨준다 */
  syncEngineConfig?: (cfg: EngineConfig) => void;
  /** 화면 언어를 메인 프로세스에 알린다 — 창 제목·트레이 메뉴가 따라온다 */
  syncUiLang?: (lang: 'ko' | 'en') => void;
  importLocalBible?: (language: 'ko' | 'en') => Promise<{ ok: boolean; code?: string; error?: string; data?: unknown }>;
  loadLocalBibles?: () => Promise<{ ko?: { ok: boolean; data?: unknown[] }; en?: { ok: boolean; data?: unknown[] } }>;
  speakChinese?: (text: string, rate: number, language?: string) => Promise<{ ok: boolean; error?: string }>;
  stopChinese?: () => void;
  onChineseEnded?: (callback: () => void) => () => void;
  onChineseError?: (callback: (reason?: string) => void) => () => void;
};

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export type { LookupResult };
