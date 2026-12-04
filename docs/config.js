/**
 * 마음 쑥쑥 글쓰기 — 연결 설정 (비밀 아님: 브라우저에 어차피 보이는 값. 보안은 database.rules.json과 GAS가 지킨다)
 * Firebase 콘솔 → 프로젝트 설정 → 내 앱(웹) 의 firebaseConfig 값과, GAS 배포 주소를 넣는다.
 */
window.MAEUM_CONFIG = {
  firebase: {
    apiKey: '',
    authDomain: '',
    databaseURL: '',
    projectId: ''
  },
  gasUrl: ''
};
