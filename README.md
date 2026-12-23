# BaseballRecord
For recording baseball game on online


공격 시트·수비 시트로 아마추어 야구 경기를 기록하는 웹앱입니다. 설치 없이 브라우저에서 열리고, 홈 화면에 추가하면 앱처럼 쓸 수 있습니다. 한 번 열어 두면 인터넷 없이도 동작합니다.

## 파일
- `index.html`, `app.js`, `engine.js` : 앱 본체 (기록 규칙·기호는 `engine.js` 위쪽 표)
- `sw.js` : 오프라인 저장. 앱을 고쳐 올릴 때 `VERSION` 값을 바꿔 주세요(예: v1 → v2)
- `manifest.webmanifest`, `icons/` : 홈 화면 아이콘·앱 이름

## 기록 저장
기록은 각 기기 브라우저에 저장됩니다. 경기 탭의 "보내기"로 복사해 기록 담당에게 보내고, 받은 쪽은 "백업 불러오기"에 붙여 넣습니다.

## 사용 주소
https://xy5787.github.io/BaseballRecord/ (Settings → Pages에서 main / (root) 배포 후)

## 팀 서버 (Firebase)
- 설정: `firebase-config.js` (공개되어도 되는 값), 보안 규칙: `firestore.rules`
- 권한: 로그인한 사람은 누구나 기록·열람 가능
- 앱 위쪽 초록 띠의 저장 상태 버튼 → 로그인(Google 또는 이메일)

## 개인 기록 페이지
- `my.html`, `my.js` : 내 타석마다 주자·아웃과 공 하나하나의 결과를 적는 별도 페이지 (https://xy5787.github.io/BaseballRecord/my.html)
- 기록은 기기와 `me/{내 계정}` 아래에 저장되고 본인만 볼 수 있습니다. `firestore.rules`를 콘솔에 다시 붙여 넣어야 서버 저장이 켜집니다.
