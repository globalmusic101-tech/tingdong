const { contextBridge, ipcRenderer } = require('electron');

// 읽기 연습 모드: 문장 낭독을 메인 프로세스에 위임한다
contextBridge.exposeInMainWorld('tts', {
  synth: (params) => ipcRenderer.invoke('tts:synth', params),
});

contextBridge.exposeInMainWorld('electronAPI', {
  mp3Available: () => ipcRenderer.invoke('mp3:available'),
  saveMp3: (chunks, gapMs) => ipcRenderer.invoke('mp3:save', { chunks, gapMs }),
  cancelMp3: () => ipcRenderer.send('mp3:cancel'),
  setDisplayLock: (token, enabled) => ipcRenderer.invoke('display-lock:set', token, enabled),
  getPinyin: (text) => '', // 메인 프로세스에서 변환 후 같이 보내주므로 빈 헬퍼 처리
  onTranslateText: (callback) => ipcRenderer.on('translate-text', (_event, value) => callback(value)),
  closePopup: () => ipcRenderer.send('close-popup'),
  setPinned: (pinned) => ipcRenderer.send('pin-popup', pinned),
  resize: (height) => ipcRenderer.send('resize-popup', height),
  requestAccessibility: () => ipcRenderer.send('request-accessibility'),
  // 번역기 탭의 엔진 설정을 메인 프로세스에 맡겨둔다 — 팝업 창은 localStorage를 공유하지 못한다
  syncEngineConfig: (cfg) => ipcRenderer.send('sync-engine-config', cfg),
  // 화면 언어를 메인 프로세스에 알린다 — 창 제목·트레이 메뉴가 같은 언어를 따른다
  syncUiLang: (lang) => ipcRenderer.send('ui-lang', lang),
  // 설정 정보 읽기/쓰기를 위한 localStorage 연동
  getStorageItem: (key) => {
    return new Promise((resolve) => {
      // 팝업 창 내 로컬 스토리지는 격리되어 있으므로, 
      // 메인 창의 스토리지 대신 세션 정보나 기본 키 관리를 위한 헬퍼로 사용
      resolve(localStorage.getItem(key));
    });
  },
  setStorageItem: (key, value) => {
    localStorage.setItem(key, value);
  },
  importLocalBible: (language) => ipcRenderer.invoke('bible:import-local-bible', language),
  loadLocalBibles: () => ipcRenderer.invoke('bible:load-local-bibles')
  ,speakChinese: (text, rate, language) => ipcRenderer.invoke('device-tts:speak', { text, rate, language })
  ,stopChinese: () => ipcRenderer.send('device-tts:stop')
  ,onChineseEnded: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('device-tts:ended', listener);
    return () => ipcRenderer.removeListener('device-tts:ended', listener);
  }
  ,onChineseError: (callback) => {
    const listener = (_event, reason) => callback(reason);
    ipcRenderer.on('device-tts:error', listener);
    return () => ipcRenderer.removeListener('device-tts:error', listener);
  }
});
