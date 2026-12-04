/**
 * 마음 쑥쑥 글쓰기 — 연결 설정 (비밀 아님: 브라우저에 어차피 보이는 값. 보안은 database.rules.json과 GAS가 지킨다)
 * gasUrl: 기존 마음 쑥쑥 GAS 배포 주소. "기존 배포 수정 → 새 버전"으로 배포하면 주소가 그대로라 바꿀 필요 없다.
 */
window.MAEUM_CONFIG = {
  firebase: {
    apiKey: 'AIzaSyBnwE0unBkdnD_VrBtcRcwVkWXoJzcJkSw',
    authDomain: 'mindwriting-979d5.firebaseapp.com',
    databaseURL: 'https://mindwriting-979d5-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'mindwriting-979d5'
  },
  gasUrl: 'https://script.google.com/macros/s/AKfycbz6r9c19LSsAHEULl7GkuKmNVrQzikedVvpOuckNpOX-EXj0dIn_q5baS75k5nIyoxpOQ/exec'
};
