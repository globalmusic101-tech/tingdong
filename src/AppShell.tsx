import { useEffect, useRef, useState } from 'react';
import { sendUsage, setUsageNoticeVisible, usageChanged } from './lib/usage';
import App from './App';
import { ScriptPrompter } from './scriptPrompter/ScriptPrompter';
import { PrompterApp } from './prompter/PrompterApp';
import { BibleStudy } from './bible/BibleStudy';
import { LangProvider, useLang } from './lib/i18nContext';
import type { UiLang } from './lib/i18n';
import './appShell.css';

type Mode = 'translate' | 'prompter' | 'bible' | 'script';

/**
 * 언어 선택은 탭 줄 오른쪽 끝에 둔다 (02-screens).
 * 설정 창 안에 숨기면, 한글 화면을 처음 만난 사람이 가장 먼저 찾아야 하는 것을
 * 가장 찾기 어려운 곳에 두는 셈이 된다.
 */
function LangToggle() {
  const { lang, setLang } = useLang();

  const pick = (next: UiLang) => (
    <button
      key={next}
      className={lang === next ? 'is-on' : ''}
      onClick={() => setLang(next)}
      lang={next}
      aria-pressed={lang === next}
    >
      {next === 'ko' ? '한국어' : 'English'}
    </button>
  );

  return <div className="shell-lang">{pick('ko')}{pick('en')}</div>;
}

function Shell() {
  const { t } = useLang();
  const lastFeature = useRef('');
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const [noticeReady, setNoticeReady] = useState(false);
  const [mode, setMode] = useState<Mode>(
    () => {
      try {
        const saved = localStorage.getItem('app.mode');
        return saved === 'translate' || saved === 'prompter' || saved === 'script' ? saved : 'bible';
      } catch { return 'bible'; }
    },
  );

  useEffect(() => {
    const update = () => setNoticeReady(true);
    window.addEventListener(usageChanged, update);
    const notice = noticeRef.current;
    if (!notice || typeof IntersectionObserver === 'undefined') return () => window.removeEventListener(usageChanged, update);
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 1)) { setUsageNoticeVisible(); setNoticeReady(true); observer.disconnect(); } }, { threshold: 1 });
    observer.observe(notice);
    return () => { observer.disconnect(); window.removeEventListener(usageChanged, update); };
  }, []);
  useEffect(() => {
    if (!noticeReady) return;
    if (mode === 'script') { lastFeature.current = ''; return; }
    if (lastFeature.current !== mode && sendUsage({ kind: 'feature', mode })) lastFeature.current = mode;
  }, [mode, noticeReady]);

  const pick = (next: Mode) => {
    setMode(next);
    try { localStorage.setItem('app.mode', next); } catch { /* 학습 화면에서 저장 실패를 안내합니다. */ }
  };

  return (
    <div className="shell">
      <nav className="shell-tabs">
        <button className={mode === 'bible' ? 'is-on' : ''} onClick={() => pick('bible')}>
          {t.navBible}
        </button>
        <button className={mode === 'translate' ? 'is-on' : ''} onClick={() => pick('translate')}>
          {t.navTranslate}
        </button>
        <button className={mode === 'prompter' ? 'is-on' : ''} onClick={() => pick('prompter')}>
          {t.navPractice}
        </button>
        <button className={mode === 'script' ? 'is-on' : ''} onClick={() => pick('script')}>{t.navScript}</button>
        <LangToggle />
      </nav>
      <div className="usage-settings" role="note"><p ref={noticeRef}>{t.usageNotice}</p><details><summary>{t.usageSettings}</summary><p>{t.usagePassageNotice}</p></details></div>
      <div className="shell-body">
        {mode === 'bible' ? <BibleStudy /> : mode === 'translate' ? <App /> : mode === 'prompter' ? <PrompterApp /> : <ScriptPrompter />}
      </div>
    </div>
  );
}

export function AppShell() {
  return (
    <LangProvider>
      <Shell />
    </LangProvider>
  );
}
