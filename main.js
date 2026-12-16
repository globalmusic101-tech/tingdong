import {
  app, BrowserWindow, globalShortcut, clipboard,
  screen, Tray, Menu, ipcMain, nativeImage, systemPreferences, dialog, powerSaveBlocker
} from 'electron';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { exec, spawn } from 'child_process';
import { pinyin } from 'pinyin-pro';
import { registerTtsBridge } from './electron/ttsBridge.js';
import { convertBibleFile, validateLocalBible } from './electron/localBible.js';
import { assembleMp3, findFfmpeg } from './electron/mp3Export.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

/**
 * 껍데기(창 제목·트레이)의 언어.
 *
 * 앱 안에서 고른 화면 언어(한국어/English)를 따른다. 기기 로케일을 따르면 화면은
 * 영어인데 트레이만 한국어인 식으로 앱이 두 쪽으로 갈라진다. (01-prd F11)
 *
 * 렌더러의 언어 컨텍스트는 여기까지 닿지 않으므로, 렌더러가 언어를 정할 때마다
 * 'ui-lang'으로 알려준다. 그 값을 userData에 적어 두어, 다음 실행 때 창이 뜨기 전에
 * 만드는 트레이도 처음부터 같은 언어로 나온다. 고른 적이 한 번도 없을 때만 기기
 * 로케일로 짐작한다 — 렌더러의 loadUiLang()과 같은 규칙이다. (03-architecture §8)
 */
const shellLangPath = () => path.join(app.getPath('userData'), 'shell-lang.json');

function readSavedShellLang() {
  try {
    const { lang } = JSON.parse(fs.readFileSync(shellLangPath(), 'utf8'));
    if (lang === 'ko' || lang === 'en') return lang;
  } catch { /* 처음 실행이거나 파일이 깨졌다 — 기기 로케일로 짐작한다 */ }
  return null;
}

function saveShellLang(lang) {
  try {
    fs.writeFileSync(shellLangPath(), JSON.stringify({ lang }));
  } catch (err) {
    // 저장 실패는 지금 실행의 언어 전환을 막지 않는다. 다음 실행 첫 순간만 로케일로 뜬다.
    console.error('[shell-lang] 저장 실패:', err?.message);
  }
}

let shellLang = null; // app ready 뒤에 정한다 (userData 경로가 필요하다)

const currentShellLang = () => {
  if (shellLang) return shellLang;
  return (app.getLocale() || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
};

const shellStrings = () => {
  const ko = currentShellLang() === 'ko';
  return ko
    ? {
        appTitle: '띵동 (听懂)',
        openTranslator: '📖 번역기 열기',
        popupHint: '⌘⇧F — 선택 텍스트 팝업 번역',
        quit: '종료',
      }
    : {
        appTitle: 'Tingdong (听懂)',
        openTranslator: '📖 Open translator',
        popupHint: '⌘⇧F — look up the selected text',
        quit: 'Quit',
      };
};

// 터미널이 종료되어 표준 출력 스트림이 닫힌 상태(EPIPE)에서 console 출력 시 발생하는 크래시 방지
process.on('uncaughtException', (err) => {
  if (err.code === 'EPIPE') return;
  console.error('Uncaught Exception:', err);
});

let mainWindow   = null;
let popupWindow  = null;
let tray         = null;
let isPopupPinned = false;
let isQuitting    = false;
let nativeSpeechProcess = null;
let exportJob = null;
function cancelMp3Export() { if (exportJob) { exportJob.cancelled = true; exportJob.child?.kill('SIGTERM'); } }
ipcMain.handle('mp3:available', event => event.sender === mainWindow?.webContents && !!findFfmpeg());
ipcMain.on('mp3:cancel', event => { if (event.sender === mainWindow?.webContents) cancelMp3Export(); });
ipcMain.handle('mp3:save', async (event, payload) => {
  if (event.sender !== mainWindow?.webContents || exportJob) return { ok: false, code: 'invalid' };
  const ffmpeg = findFfmpeg();
  if (!ffmpeg || !payload || !Array.isArray(payload.chunks) || payload.chunks.length < 1 || payload.chunks.length > 500 || !Number.isInteger(payload.gapMs) || payload.gapMs < 0 || payload.gapMs > 4000) return { ok: false, code: 'invalid' };
  if (payload.chunks.some(item => !(item instanceof Uint8Array) || !item.length || item.length > 2_000_000) || payload.chunks.reduce((sum, item) => sum + item.length, 0) > 100_000_000) return { ok: false, code: 'invalid' };
  const job = { cancelled: false, child: null };
  exportJob = job;
  try {
    const picked = await dialog.showSaveDialog(mainWindow, { defaultPath: 'tingdong-reading.mp3', filters: [{ name: 'MP3', extensions: ['mp3'] }], properties: ['showOverwriteConfirmation', 'createDirectory'] });
    if (picked.canceled || !picked.filePath || job.cancelled) return { ok: false, code: 'cancelled' };
    await assembleMp3({ ffmpeg, chunks: payload.chunks, gapMs: payload.gapMs, destination: picked.filePath, job });
    return { ok: true };
  } catch (error) {
    return { ok: false, code: job.cancelled ? 'cancelled' : 'failed' };
  } finally { if (exportJob === job) exportJob = null; }
});
const displayLocks = new Map();
function clearDisplayLocks() {
  for (const id of displayLocks.values()) if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id);
  displayLocks.clear();
}
ipcMain.handle('display-lock:set', (event, token, enabled) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || typeof token !== 'string') return false;
  const id = displayLocks.get(token);
  if (!enabled) {
    if (id !== undefined && powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id);
    displayLocks.delete(token);
    return true;
  }
  if (!mainWindow.isVisible() || mainWindow.isMinimized()) return false;
  if (id === undefined) displayLocks.set(token, powerSaveBlocker.start('prevent-display-sleep'));
  return true;
});

const getSelectionSrcPath = path.join(__dirname, 'GetSelection.swift');
const getSelectionBinPath = path.join(__dirname, 'GetSelection');

function compileGetSelectionIfNeeded() {
  return new Promise((resolve) => {
    if (fs.existsSync(getSelectionBinPath)) {
      resolve(true);
      return;
    }
    
    console.log('[selection] Compiling GetSelection.swift...');
    exec(`swiftc -O "${getSelectionSrcPath}" -o "${getSelectionBinPath}"`, (err) => {
      if (err) {
        console.error('[selection] Compilation failed:', err);
        resolve(false);
      } else {
        console.log('[selection] Compilation successful.');
        resolve(true);
      }
    });
  });
}


// ── 메인 번역기 창 ──────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1300,
    height: 850,
    title: shellStrings().appTitle,
    icon: path.join(__dirname, 'icon.icns'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.on('hide', clearDisplayLocks);
  mainWindow.on('hide', cancelMp3Export);
  mainWindow.on('closed', cancelMp3Export);
  mainWindow.on('minimize', clearDisplayLocks);
  mainWindow.on('closed', clearDisplayLocks);
  mainWindow.webContents.on('render-process-gone', clearDisplayLocks);

  // 문서의 <title>이 창 제목을 덮어쓰지 못하게 한다 — 앱 이름은 여기서 정한다
  mainWindow.on('page-title-updated', (e) => {
    e.preventDefault();
    mainWindow.setTitle(shellStrings().appTitle);
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist/index.html'));
  }

  // 창을 닫아도 트레이에서 계속 실행 (단, 완전히 앱을 종료하는 중이 아닐 때만)
  mainWindow.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

// ── 팝업 번역 창 ────────────────────────────────────────────────
function createPopupWindow() {
  popupWindow = new BrowserWindow({
    width: 420,
    height: 90,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    movable: true,
    skipTaskbar: true,
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  if (process.env.NODE_ENV === 'development') {
    popupWindow.loadURL('http://localhost:5173/popup.html');
  } else {
    popupWindow.loadFile(path.join(__dirname, 'dist/popup.html'));
  }

  // 포커스 잃으면 숨김 (고정 모드가 아닐 때)
  popupWindow.on('blur', () => {
    if (!isPopupPinned) {
      popupWindow.hide();
    }
  });
}

// ── 시스템 트레이 ────────────────────────────────────────────────
function createTray() {
  let trayIcon;
  try {
    trayIcon = nativeImage.createFromPath(path.join(__dirname, 'icon.icns'));
    trayIcon = trayIcon.resize({ width: 18, height: 18 });
  } catch {
    trayIcon = nativeImage.createEmpty();
  }

  tray = new Tray(trayIcon);
  applyShellStrings();
  tray.on('double-click', () => { mainWindow?.show(); mainWindow?.focus(); });
}

/** 지금 언어로 트레이 메뉴·툴팁·창 제목을 다시 붙인다. 언어가 바뀔 때마다 부른다. */
function applyShellStrings() {
  const s = shellStrings();

  if (tray) {
    const contextMenu = Menu.buildFromTemplate([
      {
        label: s.openTranslator,
        click: () => { mainWindow?.show(); mainWindow?.focus(); },
      },
      { type: 'separator' },
      { label: s.popupHint, enabled: false },
      { type: 'separator' },
      {
        label: s.quit,
        click: () => { tray = null; app.quit(); },
      },
    ]);
    tray.setToolTip(s.appTitle);
    tray.setContextMenu(contextMenu);
  }

  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(s.appTitle);
}

// 렌더러가 화면 언어를 정하거나 바꿀 때마다 알려준다
ipcMain.on('ui-lang', (_, lang) => {
  if (lang !== 'ko' && lang !== 'en') return;
  if (lang === shellLang) return;
  shellLang = lang;
  saveShellLang(lang);
  applyShellStrings();
});

// 번역기 탭이 마지막으로 알려준 엔진 설정. 팝업 창은 localStorage를 공유하지
// 못하므로, 여기에 받아 두었다가 팝업을 띄울 때 같이 넘겨준다.
let engineConfig = null;

// ── 팝업 번역 표시 공통 함수 ──────────────────────────────
function displayPopupWithText(selectedText, copySuccess = true) {
  if (!popupWindow) return;

  // 커서 위치 기준으로 팝업 위치 계산
  const cursorPos = screen.getCursorScreenPoint();
  const display   = screen.getDisplayNearestPoint(cursorPos);
  const pw = 420, ph = 340;

  let x = cursorPos.x + 14;
  let y = cursorPos.y + 22;

  if (x + pw > display.bounds.x + display.bounds.width)  x = cursorPos.x - pw - 14;
  if (y + ph > display.bounds.y + display.bounds.height) y = cursorPos.y - ph - 14;
  x = Math.max(display.bounds.x + 4, x);
  y = Math.max(display.bounds.y + 4, y);

  isPopupPinned = false;
  popupWindow.setBounds({ x, y, width: pw, height: 90 });
  popupWindow.show();
  popupWindow.focus();

  // 병음을 메인 프로세스(Node 영역)에서 변환해서 넘김
  const computedPinyin = pinyin(selectedText, { toneType: 'symbol' });
  
  const isMac = process.platform === 'darwin';
  const isTrusted = isMac ? systemPreferences.isTrustedAccessibilityClient(false) : true;

  popupWindow.webContents.send('translate-text', {
    text: selectedText,
    pinyin: computedPinyin,
    copyFailed: !copySuccess,
    isAccessibilityTrusted: isTrusted,
    engine: engineConfig
  });
}

// ── 팝업 번역 실행 (단축키용) ───────────────────────────────────
async function showTranslationPopup() {
  // 1. GetSelection swift 유틸을 통해 활성 윈도우의 드래그된 선택 단어 추출 시도
  let selectedText = '';
  try {
    selectedText = await new Promise((resolve) => {
      exec(`"${getSelectionBinPath}"`, (err, stdout) => {
        if (err) resolve('');
        else resolve(stdout.trim());
      });
    });
  } catch (e) {
    console.error('[selection] GetSelection execution failed:', e);
  }

  let copySuccess = true;

  // 2. 만약 Accessibility API를 통한 텍스트 추출이 실패했거나 없는 경우, 기존 클립보드 복사 시뮬레이션 폴백
  if (!selectedText) {
    await new Promise((r) => setTimeout(r, 150));
    const previousClipboard = clipboard.readText();
    clipboard.clear();

    await new Promise((resolve) => {
      exec(
        `osascript -e 'tell app "System Events" to keystroke "c" using {command down}'`,
        () => resolve()
      );
    });

    await new Promise((r) => setTimeout(r, 250));
    selectedText = clipboard.readText().trim();

    if (!selectedText) {
      copySuccess = false;
      clipboard.writeText(previousClipboard);
      selectedText = previousClipboard.trim();
    } else {
      setTimeout(() => {
        if (clipboard.readText().trim() === selectedText) {
          clipboard.writeText(previousClipboard);
        }
      }, 3000);
    }
  }

  if (!selectedText) {
    return;
  }

  displayPopupWithText(selectedText, copySuccess);
}

// ── IPC 핸들러 ──────────────────────────────────────────────────

ipcMain.on('close-popup', () => {
  isPopupPinned = false;
  popupWindow?.hide();
});

ipcMain.on('pin-popup', (_, pinned) => {
  isPopupPinned = pinned;
});

ipcMain.on('resize-popup', (_, height) => {
  if (popupWindow) {
    const b = popupWindow.getBounds();
    const newH = Math.max(90, Math.min(height, 480));
    popupWindow.setBounds({ ...b, height: newH });
  }
});

ipcMain.on('sync-engine-config', (_, cfg) => {
  engineConfig = cfg;
});

ipcMain.on('request-accessibility', () => {
  if (process.platform === 'darwin') {
    systemPreferences.isTrustedAccessibilityClient(true);
  }
});

function localBibleDir(language) { return path.join(app.getPath('userData'), 'private-bible', language); }
function readLocalBibles(language) {
  try {
    const dir = localBibleDir(language);
    const files = fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter(file => file.isFile() && file.name.endsWith('.json')).map(file => path.join(dir, file.name)) : [];
    // 이전 버전의 새한글성경 저장 위치도 한 번 읽어 새 구조로 이어갑니다.
    const legacy = language === 'ko' ? path.join(app.getPath('userData'), 'private-bible', 'saehangul-mark1.json') : null;
    if (legacy && fs.existsSync(legacy)) files.push(legacy);
    const data = files.flatMap(file => {
      try {
        const value = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!value.language) value.language = language;
        const result = validateLocalBible(value, language);
        return result.ok ? [result.data] : [];
      } catch { return []; }
    });
    return { ok: true, data };
  } catch { return { ok: false, code: 'invalid', error: 'Unable to read local Bible files' }; }
}

ipcMain.handle('bible:load-local-bibles', () => ({ ko: readLocalBibles('ko'), en: readLocalBibles('en') }));
ipcMain.handle('device-tts:speak', async (event, { text, rate, language }) => {
  if (process.platform !== 'darwin' || typeof text !== 'string' || !text.trim()) {
    return { ok: false, error: '기기 음성을 사용할 수 없습니다' };
  }
  if (nativeSpeechProcess) nativeSpeechProcess.kill('SIGTERM');
  const wordsPerMinute = Math.max(80, Math.min(500, Math.round(200 * Number(rate || 1))));
  // Eddy는 여러 언어에 같은 이름을 사용하므로 언어를 지정하지 않으면 한국어가 무음으로 끝날 수 있습니다.
  const voice = language === 'ko-KR' ? 'Yuna' : language === 'en-US' ? 'Samantha' : 'Tingting';
  const child = spawn('/usr/bin/say', ['-v', voice, '-r', String(wordsPerMinute), text], { stdio: 'ignore' });
  nativeSpeechProcess = child;
  child.once('error', (error) => {
    if (nativeSpeechProcess !== child) return;
    nativeSpeechProcess = null;
    event.sender.send('device-tts:error', error.message || '기기 음성 실행 실패');
  });
  child.once('close', (code, signal) => {
    if (nativeSpeechProcess !== child) return;
    nativeSpeechProcess = null;
    event.sender.send(code === 0 && !signal ? 'device-tts:ended' : 'device-tts:error',
      code === 0 && !signal ? undefined : '기기 음성이 중단되었습니다');
  });
  return { ok: true };
});
ipcMain.on('device-tts:stop', () => {
  if (nativeSpeechProcess) {
    nativeSpeechProcess.kill('SIGTERM');
    nativeSpeechProcess = null;
  }
});
ipcMain.handle('bible:import-local-bible', async (_event, language) => {
  if (language !== 'ko' && language !== 'en') return { ok: false, code: 'invalid', error: 'Unsupported language' };
  const picked = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'], filters: [{ name: 'Bible database or JSON', extensions: ['bdb', 'db', 'sqlite', 'json'] }],
  });
  if (picked.canceled || !picked.filePaths[0]) return { ok: false, code: 'cancelled' };
  try {
    const result = await convertBibleFile(picked.filePaths[0], language);
    if (!result.ok) return { ok: false, code: 'invalid', error: result.error };
    const dir = localBibleDir(language);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('Invalid storage directory');
    const file = path.join(dir, `${result.data.translation}.json`);
    const temporary = `${file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(result.data), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, file);
    return result;
  } catch { return { ok: false, code: 'invalid', error: 'Unable to read or save the selected Bible file' }; }
});

// ── 앱 초기화 ───────────────────────────────────────────────────
app.whenReady().then(async () => {
  registerTtsBridge(ipcMain);

  // 창·트레이를 만들기 전에 지난번 고른 언어를 읽어 둔다 — 처음부터 맞는 언어로 뜬다
  shellLang = readSavedShellLang();

  createWindow();
  createPopupWindow();
  createTray();

  await compileGetSelectionIfNeeded();

  const ok = globalShortcut.register('CommandOrControl+Shift+F', showTranslationPopup);
  if (!ok) console.error('[popup] 전역 단축키 등록 실패! 다른 앱이 사용 중일 수 있습니다.');

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().every(w => !w.isVisible())) {
      mainWindow?.show();
    }
  });
});

app.on('window-all-closed', () => {
  // macOS: 트레이가 있으면 종료하지 않음
  if (process.platform !== 'darwin' || !tray) {
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', () => {
  isQuitting = true;
});
