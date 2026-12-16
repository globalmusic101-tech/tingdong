@AGENTS.md
@PROJECT_STATUS.md

## 코덱스(GPT)에서 이어받은 상태 — 2026-12-16 정리
> 위 `@` 줄은 코덱스용 지침 파일을 그대로 불러옵니다. 지침은 그 파일 하나만 고치면 두 도구에 함께 적용됩니다.
> 아래 상태는 2026-12-16 기준 기록입니다. 작업 전에 `git status`와 실제 화면으로 다시 확인합니다.

- **앱**: Tingdong(听懂) — 중국어 성경 공부·번역기·읽기 연습(원고 프롬프터). 웹 + macOS Electron 앱.
- **저장소**: github.com/globalmusic101-tech/tingdong · 브랜치 `main` · 마지막 커밋 `d08a326`(2026-12-06 Add script teleprompter).
- **커밋 안 된 변경 약 56개**가 있습니다(.appbuild 문서, api/tts.js, electron/ttsBridge.js, main.js 등). 덮어쓰거나 버리지 말고 먼저 내용을 확인합니다.
- **공개 주소**: https://tingdong-liart.vercel.app
- **코덱스가 멈춘 곳(12-15)**: 읽기 연습 원고를 음성 파일로 저장할 때 긴 문단이 공개 음성 API에서 502로 실패 → 저장할 때만 **60자씩 나눠 합성해 이어 붙이도록** 고쳤고, 공개 앱에서 실제 다운로드 확인을 하려던 참이었습니다. **배포·실사용 확인이 끝났는지 기록이 없습니다.**
- 그 전 미확인: 重置(chóng zhì) 병음 표시·Word 붙여넣기 서식(12-11) 소리 확인, F61(읽기 연습 번역 우선순위) 네트워크·영어 화면 확인.
- 검사 명령: `npm test` · `npm run build` · `npm run lint`(기존 경고 2건) · `npm run check:i18n` · 맥 앱 `npm run app:build` 후 ⌘Q로 껐다 다시 열기.
- 기획 게이트(.appbuild/05-gate.md)가 막으면 우회하지 말고 목사님께 묻습니다.
