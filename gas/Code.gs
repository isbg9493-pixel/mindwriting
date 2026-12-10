/**
 * 마음 쑥쑥 글쓰기 — GAS 서버 (Firebase 판)
 *
 * 이 서버가 맡는 일 = 비밀이 필요한 일만
 *   1) 로그인 문지기: 아이디·비밀번호 확인 → Firebase 입장권(커스텀 토큰) 발급
 *   2) Gemini: 글 피드백, 오늘의 어휘·독해 만들기
 *   3) 퀴즈 채점 (정답은 학생 기기로 보내지 않는다)
 *   4) 계정 관리: 비밀번호 초기화·변경, 학생 계정 삭제
 *   5) 시트 → Firebase 이사 (한 번만: migrateFromSheet)
 * 나머지(감정·글·댓글·설정·주제뱅크)는 화면이 Firebase와 직접 주고받는다.
 *
 * 스크립트 속성 (프로젝트 설정 → 스크립트 속성)
 *   SA_JSON          Firebase 서비스 계정 키 JSON 전체 (프로젝트 설정 → 서비스 계정 → 새 비공개 키)
 *   FB_DB_URL        https://○○-default-rtdb.asia-southeast1.firebasedatabase.app
 *   FB_API_KEY       firebaseConfig의 apiKey
 *   GEMINI_API_KEY   (기존 그대로)
 *   TEACHER_PW / TEACHER_SALT  (기존 그대로 → 선생님 비밀번호 유지)
 *   SHEET_ID         (기존 그대로 → 이사할 때만 씀)
 *   APP_URL          GitHub Pages 주소 (예전 주소로 들어오면 여기로 보냄)
 *   TOPIC_SHEET_ID   (선택) 글똥누기 주제 DB 시트 ID. 비우면 기본 주제 DB 시트를 씀
 */
const PROPERTIES = PropertiesService.getScriptProperties();
const prop_ = (k) => PROPERTIES.getProperty(k) || '';

/* ═════════════════════ Firebase 연결 도구 ═════════════════════ */
function sa_() {
  const raw = prop_('SA_JSON');
  if (!raw) throw new Error('SA_JSON 스크립트 속성이 비어 있어요.');
  return JSON.parse(raw);
}
function b64url_(v) {
  const bytes = typeof v === 'string' ? Utilities.newBlob(v).getBytes() : v;
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}
function signJwt_(claims) {
  const s = sa_();
  const head = b64url_(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url_(JSON.stringify(claims));
  const sig = Utilities.computeRsaSha256Signature(head + '.' + body, s.private_key);
  return head + '.' + body + '.' + b64url_(sig);
}
/** 서비스 계정으로 Firebase DB를 고칠 수 있는 열쇠 (50분 캐시) */
function accessToken_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('FB_AT');
  if (hit) return hit;
  const s = sa_(), now = Math.floor(Date.now() / 1000);
  const jwt = signJwt_({
    iss: s.client_email, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email'
  });
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }
  });
  const out = JSON.parse(res.getContentText());
  if (!out.access_token) throw new Error('Firebase 열쇠 발급 실패: ' + res.getContentText());
  cache.put('FB_AT', out.access_token, 3000);
  return out.access_token;
}
/** Firebase 학생 입장권 (커스텀 토큰) */
function customToken_(uid, claims) {
  const s = sa_(), now = Math.floor(Date.now() / 1000);
  return signJwt_({
    iss: s.client_email, sub: s.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now, exp: now + 3600, uid: uid, claims: claims
  });
}
/** DB 읽기·쓰기. method: get / put / patch / delete. 보안 규칙을 거치지 않는 관리자 권한 */
function db_(method, path, body, query) {
  const base = prop_('FB_DB_URL').replace(/\/$/, '');
  const opt = { method: method, muteHttpExceptions: true, contentType: 'application/json' };
  if (body !== undefined) opt.payload = JSON.stringify(body);
  const res = UrlFetchApp.fetch(base + '/' + path + '.json?access_token=' + accessToken_() + (query ? '&' + query : ''), opt);
  const code = res.getResponseCode();
  if (code >= 300) throw new Error('DB 오류(' + code + '): ' + res.getContentText().slice(0, 200));
  const t = res.getContentText();
  return t ? JSON.parse(t) : null;
}
/** 화면이 보낸 입장권으로 누구인지 확인 → {role, y, sid} */
function who_(idToken) {
  if (!idToken) throw new Error('로그인이 필요해요.');
  const cache = CacheService.getScriptCache();
  const key = 'WHO_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken)).slice(0, 40);
  let uid = cache.get(key);
  if (!uid) {
    const res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + prop_('FB_API_KEY'), {
      method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true
    });
    const out = JSON.parse(res.getContentText());
    if (!out.users || !out.users[0]) throw new Error('로그인이 만료됐어요. 다시 로그인해줘.');
    uid = out.users[0].localId;
    cache.put(key, uid, 600);
  }
  if (uid === 'teacher') return { role: 'teacher' };
  const m = uid.match(/^s_(\d{4})_(.+)$/);
  if (!m) throw new Error('알 수 없는 사용자예요.');
  return { role: 'student', y: m[1], sid: m[2] };
}
function needTeacher_(w) { if (w.role !== 'teacher') throw new Error('선생님만 할 수 있어요.'); }

/** 아이디 → Firebase 키. 화면(api.js)의 fbKey와 같아야 한다 */
function fbKey_(id) {
  return String(id).replace(/[.#$\[\]\/%]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}
function currentYear_() {
  const y = db_('get', 'meta/currentYear');
  if (!y) throw new Error('아직 학년도가 없어요. 선생님이 먼저 학년도를 만들어야 해요.');
  return String(y);
}

/* ═════════════════════ 입구 ═════════════════════ */
function doGet() {
  const url = prop_('APP_URL');
  if (!url) return HtmlService.createHtmlOutput('마음 쑥쑥 글쓰기 서버입니다.');
  return HtmlService.createHtmlOutput('<script>window.top.location.href=' + JSON.stringify(url) + ';</script><a href="' + url + '" target="_top">마음 쑥쑥 글쓰기로 이동</a>');
}

function doPost(e) {
  let result = { success: true, data: null };
  try {
    const req = JSON.parse(e.postData.contents);
    const p = req.payload || {};
    const act = req.action;
    const open = { login: 1, register: 1, hubCode: 1, loginHub: 1 };
    const w = open[act] ? null : who_(req.idToken);
    switch (act) {
      case 'login': result.data = loginUser(p); break;
      case 'register': result.data = registerUser(p); break;
      case 'hubCode': result.data = hubCode_(); break;
      case 'loginHub': result.data = loginHub_(p); break;
      case 'changeStudentPassword': result.data = changeStudentPassword(w, p); break;
      case 'changePassword': needTeacher_(w); result.data = changePassword(p); break;
      case 'resetStudentPassword': needTeacher_(w); result.data = resetStudentPassword(p); break;
      case 'deleteStudentAccount': needTeacher_(w); result.data = deleteStudentAccount(p); break;
      case 'purgeYear': needTeacher_(w); result.data = purgeYear_(p); break;
      case 'generateFeedback': result.data = generateFeedback(p.type, p.title, p.text, gradeOf_(w.role === 'teacher' ? String(p.year || currentYear_()) : w.y)); break;
      case 'ensureDaily': result.data = ensureDaily_(w.role === 'teacher' ? String(p.year) : w.y, p.date, p.kind, p.lv); break;
      case 'getDailyFull': needTeacher_(w); result.data = ensureDailyFull_(String(p.year), p.date, p.kind, p.lv); break;
      case 'regenerateDaily': needTeacher_(w); result.data = regenerateDaily_(String(p.year), p.date, p.kind, p.lv); break;
      case 'submitQuiz': result.data = submitQuiz_(w, p.kind, p.date, p.answers, p.lv, p.summary); break;
      case 'generateTopic': needTeacher_(w); result.data = generateTopic_(p, gradeOf_(String(p.year || currentYear_()))); break;
      default: throw new Error('알 수 없는 액션입니다.');
    }
  } catch (error) {
    result = { success: false, error: error.message };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

/* ═════════════════════ 로그인·계정 (기존 해시 방식 그대로 → 기존 비밀번호 유지) ═════════════════════ */
function generateSalt() { return Utilities.getUuid(); }
function hashPassword(pw, salt) {
  const combined = (salt || '') + String(pw);
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, combined, Utilities.Charset.UTF_8);
  return bytes.map(b => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0')).join('');
}
function teacherLogin_(pw) {
  const savedPw = prop_('TEACHER_PW'), savedSalt = prop_('TEACHER_SALT');
  const ok = () => ({ token: customToken_('teacher', { role: 'teacher' }), user: { id: 'teacher', role: 'teacher', name: '선생님' } });
  const upgrade = (plain) => { const s = generateSalt(); PROPERTIES.setProperty('TEACHER_SALT', s); PROPERTIES.setProperty('TEACHER_PW', hashPassword(plain, s)); };
  if (!savedPw) { if (pw !== '1234') throw new Error('선생님 비밀번호가 틀렸습니다.'); upgrade('1234'); return ok(); }
  if (savedSalt) { if (hashPassword(pw, savedSalt) === savedPw) return ok(); throw new Error('선생님 비밀번호가 틀렸습니다.'); }
  if (hashPassword(pw, '') === savedPw || savedPw === pw) { upgrade(pw); return ok(); }
  throw new Error('선생님 비밀번호가 틀렸습니다.');
}
function studentToken_(y, sid, name, mustChange) {
  return {
    token: customToken_('s_' + y + '_' + sid, { role: 'student', y: y, sid: sid }),
    user: { id: sid, role: 'student', name: name || '', mustChangePassword: !!mustChange, year: y }
  };
}
function loginUser(p) {
  if (p.isTeacher) return teacherLogin_(String(p.pw || ''));
  const y = currentYear_(), sid = fbKey_(String(p.id || '').trim());
  if (!sid) throw new Error('아이디나 비밀번호가 틀렸습니다.');
  const u = db_('get', 'private/users/' + y + '/' + sid);
  if (!u) throw new Error('아이디나 비밀번호가 틀렸습니다.');
  const pw = String(p.pw || ''), salt = u.salt || '';
  if (salt) {
    if (hashPassword(pw, salt) !== u.pw) throw new Error('아이디나 비밀번호가 틀렸습니다.');
  } else if (hashPassword(pw, '') === u.pw || u.pw === pw) {   // 예전 방식 계정 → 이번에 솔트 붙여 저장
    const s = generateSalt();
    db_('patch', 'private/users/' + y + '/' + sid, { pw: hashPassword(pw, s), salt: s });
  } else throw new Error('아이디나 비밀번호가 틀렸습니다.');
  const shown = db_('get', 'years/' + y + '/students/' + sid + '/name');   // 선생님이 고친 이름이 우선
  return studentToken_(y, sid, shown || u.name, u.mustChangePassword);
}
/* ───── 🔢 체크보드 비밀번호로 로그인 (2026-12) ─────
 * 아이디로 한 번 로그인해서 💰 MKL 연결(years/{y}/mkl/{sid} = {hub:'s07'})을 해 둔 학생은
 * 다음부터 '체크보드 이름 + 체크보드 비밀번호 4자리'로 들어올 수 있다.
 * 확인 방법: 화면이 체크보드에 로그인(bind)한 뒤 그 기기의 체크보드 입장권(idToken)을 보낸다 →
 * 서버가 체크보드 DB의 checks/_probe/{번호} 를 그 입장권으로 읽어 본다. 체크보드 보안 규칙은
 * '그 번호의 맞는 PIN으로 로그인한 기기'에게만 이 칸을 읽게 해 주므로, 읽히면 비밀번호를 안다는 뜻.
 * 체크보드 주소는 화면이 보낸 값이 아니라 선생님이 저장한 연결 코드(config/mklHub)에서 만든다 → 가짜 체크보드로 속일 수 없다. */
function hubDbUrl_(code) {
  const p = String(code || '').trim().split('.');
  if (p.length !== 3 || !p[1] || !p[2]) return '';
  return p[2] === 'us-central1' ? 'https://' + p[1] + '-default-rtdb.firebaseio.com' : 'https://' + p[1] + '-default-rtdb.' + p[2] + '.firebasedatabase.app';
}
/** 로그인 화면용: 이 학년도의 체크보드 연결 코드(비밀 아님). 없으면 '' → 화면이 단추를 숨긴다 */
function hubCode_() {
  const y = currentYear_();
  return { code: String(db_('get', 'years/' + y + '/config/mklHub') || '') };
}
function loginHub_(p) {
  const y = currentYear_();
  const hubSid = String(p.hubSid || ''), tk = String(p.idToken || '');
  if (!/^s[0-9]{2,3}$/.test(hubSid) || !tk) throw new Error('체크보드 로그인 정보가 없어요. 다시 해 주세요.');
  const url = hubDbUrl_(db_('get', 'years/' + y + '/config/mklHub'));
  if (!url) throw new Error('선생님이 아직 체크보드 연결을 하지 않았어요. 아이디로 들어와 주세요.');
  const res = UrlFetchApp.fetch(url + '/checks/_probe/' + hubSid + '.json?auth=' + encodeURIComponent(tk), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('체크보드 비밀번호 확인이 안 됐어요. 다시 해 주세요.');
  const map = db_('get', 'years/' + y + '/mkl') || {};
  const sids = Object.keys(map).filter((k) => map[k] && map[k].hub === hubSid);
  if (!sids.length) throw new Error('처음 한 번은 아이디로 로그인해서 💰 MKL 연결을 해 주세요. 그다음부터 비밀번호 4자리로 들어올 수 있어요.');
  if (sids.length > 1) throw new Error('이 체크보드 이름이 글쓰기 계정 여러 개와 연결돼 있어요. 선생님께 말씀드려요.');
  const sid = sids[0];
  const u = db_('get', 'private/users/' + y + '/' + sid);
  if (!u) throw new Error('글쓰기 계정을 찾지 못했어요. 선생님께 말씀드려요.');
  const shown = db_('get', 'years/' + y + '/students/' + sid + '/name');
  return studentToken_(y, sid, shown || u.name, u.mustChangePassword);
}
function registerUser(p) {
  const y = currentYear_();
  const rawId = String(p.id || '').trim(), name = String(p.name || '').trim().slice(0, 20);
  if (!rawId || rawId.length > 30) throw new Error('아이디는 1~30자로 만들어줘.');
  if (!name) throw new Error('이름을 적어줘.');
  if (String(p.pw || '').length < 4) throw new Error('비밀번호는 4자 이상으로 만들어줘.');
  const sid = fbKey_(rawId);
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    if (db_('get', 'private/users/' + y + '/' + sid + '/pw')) throw new Error('이미 있는 아이디야. 다른 아이디로 해줘.');
    const salt = generateSalt();
    db_('put', 'private/users/' + y + '/' + sid, { id: rawId, pw: hashPassword(p.pw, salt), salt: salt, name: name, mustChangePassword: false });
    db_('put', 'years/' + y + '/students/' + sid, { name: name, loginId: rawId, createdAt: new Date().toISOString() });
    db_('put', 'years/' + y + '/roster/' + sid, { name: name });
  } finally { lock.releaseLock(); }
  return studentToken_(y, sid, name, false);
}
function changeStudentPassword(w, p) {
  if (w.role !== 'student') throw new Error('학생만 쓸 수 있어요.');
  const newPw = String(p.newPw || '');
  if (newPw.length < 4) throw new Error('비밀번호는 4자 이상으로 만들어줘.');
  const s = generateSalt();
  db_('patch', 'private/users/' + w.y + '/' + w.sid, { pw: hashPassword(newPw, s), salt: s, mustChangePassword: false });
  db_('patch', 'years/' + w.y + '/students/' + w.sid, { mustChange: false });
  return { success: true };
}
function changePassword(p) {
  const s = generateSalt();
  PROPERTIES.setProperty('TEACHER_SALT', s);
  PROPERTIES.setProperty('TEACHER_PW', hashPassword(p.newPw, s));
  return true;
}
function resetStudentPassword(p) {
  const y = String(p.year), sid = String(p.userId || '');
  if (!db_('get', 'private/users/' + y + '/' + sid + '/pw')) throw new Error('해당 학생을 찾을 수 없습니다.');
  const s = generateSalt();
  db_('patch', 'private/users/' + y + '/' + sid, { pw: hashPassword('1234', s), salt: s, mustChangePassword: true });
  db_('patch', 'years/' + y + '/students/' + sid, { mustChange: true });
  return { success: true, userId: sid };
}
/** 🗑️ 지난 학년도 기록 모두 지우기 (선생님이 내보내기 뒤에) — 학생이 로그인 중인 학년도는 지우지 않는다.
 * 지우는 것: years/{y} 전체(글·감정·설문·담벼락·퀴즈…), private/users/{y}(아이디·비밀번호), private/daily/{y}(정답), meta/years/{y}
 * 공용(shared/: 주제 뱅크·보관함·설문 문항)은 남긴다. */
function purgeYear_(p) {
  const y = String(p.year || '');
  if (!/^20[0-9]{2}$/.test(y)) throw new Error('지울 학년도가 이상해요.');
  if (y === currentYear_()) throw new Error('학생이 로그인 중인 학년도는 지울 수 없어요. 먼저 다른 학년도를 학생 로그인 학년도로 지정해 주세요.');
  db_('delete', 'years/' + y);
  db_('delete', 'private/users/' + y);
  db_('delete', 'private/daily/' + y);
  db_('delete', 'private/vocabLog/' + y);
  db_('delete', 'private/readingLog/' + y);
  db_('delete', 'meta/years/' + y);
  return { success: true, year: y };
}
function deleteStudentAccount(p) {
  const y = String(p.year), sid = String(p.userId || '');
  if (!sid) throw new Error('삭제할 학생 아이디가 없습니다.');
  const up = {};
  up['students/' + sid] = null; up['roster/' + sid] = null; up['writings/' + sid] = null; up['writeIdx/' + sid] = null; up['quiz/' + sid] = null; up['levels/' + sid] = null;
  /* 담벼락: 이 학생 글과 그 댓글, 이 학생이 친구 글에 단 댓글 */
  const wall = db_('get', 'years/' + y + '/wall') || {};
  Object.keys(wall).forEach(wid => { if (wall[wid] && wall[wid].sid === sid) { up['wall/' + wid] = null; up['wallComments/' + wid] = null; } });
  const wc = db_('get', 'years/' + y + '/wallComments') || {};
  Object.keys(wc).forEach(wid => Object.keys(wc[wid] || {}).forEach(cid => { if (wc[wid][cid] && wc[wid][cid].sid === sid && up['wallComments/' + wid] !== null) up['wallComments/' + wid + '/' + cid] = null; }));
  const moodDates = db_('get', 'years/' + y + '/moods', undefined, 'shallow=true') || {};
  Object.keys(moodDates).forEach(d => { up['moods/' + d + '/' + sid] = null; });
  const sumDates = db_('get', 'years/' + y + '/quizSummary', undefined, 'shallow=true') || {};
  const months = db_('get', 'years/' + y + '/surveyDone', undefined, 'shallow=true') || {};
  Object.keys(months).forEach(m => { up['surveyRes/' + m + '/' + sid] = null; up['surveyDone/' + m + '/' + sid] = null; });
  Object.keys(sumDates).forEach(d => ['vocab', 'reading'].forEach(k => { up['quizSummary/' + d + '/' + k + '/' + sid] = null; }));
  db_('patch', 'years/' + y, up);
  db_('delete', 'private/users/' + y + '/' + sid);
  return { success: true, deletedId: sid };
}

/* ═════════════════════ Gemini (기존 그대로) ═════════════════════ */
/**
 * Gemini 호출 — 붐빌 때 견디도록 (2026-12 보강)
 *  - 503(붐빔)·429(한도)·500이면 잠깐 쉬었다가 다시 시도
 *  - 그래도 안 되면 다음 모델로 넘어감. 없는 모델(404)은 건너뜀
 *  - 모델은 스크립트 속성 GEMINI_MODEL(첫 번째), GEMINI_FALLBACK(쉼표로 여러 개)으로 바꿀 수 있음
 */
const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash';
const GEMINI_DEFAULT_FALLBACK = 'gemini-3.5-flash-lite,gemini-3.1-flash-lite';

function callGemini(promptText) {
  const apiKey = prop_('GEMINI_API_KEY');
  if (!apiKey) throw new Error("API 키가 설정되지 않았습니다. 스크립트 속성을 확인하세요.");
  const safePrompt = promptText ? String(promptText).trim() : "";
  if (safePrompt.length === 0) throw new Error("AI에게 보낼 내용이 비어있습니다.");

  const models = [prop_('GEMINI_MODEL') || GEMINI_DEFAULT_MODEL]
    .concat((prop_('GEMINI_FALLBACK') || GEMINI_DEFAULT_FALLBACK).split(',').map(m => m.trim()).filter(Boolean));
  const payload = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: safePrompt }] }], generationConfig: { responseMimeType: 'application/json' } });
  const started = Date.now();
  let lastErr = '';

  for (let m = 0; m < models.length; m++) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + models[m] + ':generateContent?key=' + apiKey;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Date.now() - started > 45000) break;                       // 화면이 너무 오래 기다리지 않게
      const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: payload, muteHttpExceptions: true });
      const code = res.getResponseCode(), body = res.getContentText();
      if (code === 200) {
        try {
          const result = JSON.parse(body);
          let rawText = result.candidates[0].content.parts[0].text;
          rawText = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
          return JSON.parse(rawText);
        } catch (e) { lastErr = 'AI 답을 읽지 못했어요'; break; }      // 모양이 이상하면 다음 모델로
      }
      lastErr = code + ' ' + body.slice(0, 160);
      console.warn('Gemini ' + models[m] + ' 실패', lastErr);
      if (code === 404 || code === 400 || code === 403) break;        // 없는 모델·잘못된 요청 → 다음 모델
      if (code === 503 || code === 429 || code >= 500) { Utilities.sleep(1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 500)); continue; }
      break;
    }
  }
  if (/429|quota|rate/i.test(lastErr)) throw new Error("AI_BUSY: 사용량 한도 (" + lastErr.slice(0, 60) + ")");
  throw new Error("AI_BUSY: AI가 지금 붐벼요 (" + lastErr.slice(0, 60) + ")");
}

const FEEDBACK_CRITERIA = {
  geulttong: "생각이 자유롭게 잘 드러났는지, 떠오른 느낌을 솔직하게 표현했는지",
  diary: "기억에 남는 사건이 구체적으로 드러났는지, 그때 느낀 감정이 잘 표현됐는지, 그 일을 통해 깨달은 점이나 다짐으로 잘 마무리됐는지",
  letter: "받는 사람에게 어울리는 인사로 시작했는지, 전하고 싶은 마음이 구체적인 이유·상황과 함께 잘 드러났는지, 마무리 인사가 따뜻한지",
  explanatory: "설명이 정확하고 논리적인 순서로 되어 있는지, 읽는 사람이 이해하기 쉽게 썼는지, 예시나 비교가 이해에 도움이 되는지",
  persuasive: "주장이 분명한지, 그 주장을 뒷받침하는 근거가 2가지 이상 타당하게 제시됐는지, 반대 의견이나 예상 반론을 고려했는지",
  bookReport: "줄거리를 나열하는 데 그치지 않고 자기만의 생각과 느낌이 잘 드러났는지, 인상 깊은 장면과 그 이유가 구체적인지"
};
/** 모든 글 종류에 공통으로 보는 기준 (2026-12 추가: 문해력·문장력·구조) */
const COMMON_CRITERIA = "문단마다 중심 문장과 이를 뒷받침하는 문장이 있는지, 문단과 문단이 이어주는 말로 자연스럽게 이어지는지, 너무 길거나 주어와 서술어가 어울리지 않는 문장은 없는지";

function generateFeedback(type, title, text, g) {
  g = g || 5;
  const criteria = FEEDBACK_CRITERIA[type] || FEEDBACK_CRITERIA.geulttong;
  const common = type === 'geulttong' ? '' : '\n  그리고 공통 기준도 함께 봐주세요: ' + COMMON_CRITERIA;
  const prompt = '학생이 작성한 [' + title + '] 초안입니다. ' + gradeName_(g) + ' 눈높이에 맞춰 친절하고 다정한 "~거야, ~해봐" 어투로 피드백해주세요.' +
    '\n  이 글의 종류(' + title + ')에서 특히 중요한 다음 기준을 중심으로 살펴봐주세요: ' + criteria + common +
    '\n  중요: 학생 글을 대신 고쳐 쓰거나 완성된 문장을 제시하지 마세요. 학생이 스스로 생각해서 고치도록 질문과 방향만 주세요.' +
    '\n  sentenceTip에는 학생 글에서 고치면 좋을 문장 하나를 글자 그대로 옮기고(quote), 그 문장을 어떻게 다듬을지 스스로 생각하게 하는 질문 하나(question)를 적어주세요.' +
    '\n  다음 JSON 형태로만 엄격하게 답하세요:' +
    '\n  {"strengths": "칭찬할 점 1~2문장", "weaknesses": "아쉬운 점 1~2문장", "questions": "생각을 확장시킬 수 있는 질문 1개", "guidelines": "어떻게 고치면 좋을지 방향 1~2문장 (완성 문장 제시 금지)", "sentenceTip": {"quote": "학생 글의 문장 그대로", "question": "그 문장을 다듬도록 돕는 질문"}}' +
    '\n  글 내용: ' + String(text || '').slice(0, 6000);
  return callGemini(prompt);
}

/* ═════════════════════ 🆕 글똥누기 주제 만들기 (주제 DB 시트 + Gemini) ═════════════════════ */
const TOPIC_SHEET_DEFAULT = '1thgqW__G6CF38_8G2VWLYac347Gg8uczhCLh5WP4noM';

/** 주제 DB 시트 읽기: 첫 번째 탭, 머리글 '일기 주제'(없으면 두 번째 열), '번호' 열. 10분 캐시 */
function topicDb_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('TOPIC_DB');
  if (hit) return JSON.parse(hit);
  const ss = SpreadsheetApp.openById(prop_('TOPIC_SHEET_ID') || TOPIC_SHEET_DEFAULT);
  const data = ss.getSheets()[0].getDataRange().getValues();
  const head = data[0].map(h => String(h).trim());
  let tc = head.indexOf('일기 주제'); if (tc < 0) tc = head.findIndex(h => /주제/.test(h)); if (tc < 0) tc = 1;
  let nc = head.indexOf('번호'); if (nc < 0) nc = 0;
  const rows = data.slice(1).map(r => ({ no: String(r[nc] || '').trim(), topic: String(r[tc] || '').trim() })).filter(r => r.topic.length >= 2);
  try { cache.put('TOPIC_DB', JSON.stringify(rows), 600); } catch (e) {}
  return rows;
}
function pickRandom_(arr, n) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a.slice(0, n);
}

/**
 * p.mode: 'db'  → 주제 DB에서 하나 뽑아 그 학년에 맞게 다듬고 비계를 붙인다 (생각은 그대로, 맞춤법만 바로잡기)
 *         'new' → DB 주제들의 분위기를 참고해 새 주제를 만든다
 * p.keyword: (선택) 계절·행사 등 반영할 낱말.  p.exclude: 최근에 쓴 DB 번호들 (다시 안 뽑게)
 */
function generateTopic_(p, g) {
  g = g || 5;
  const db = topicDb_();
  if (!db.length) throw new Error('주제 DB 시트에 주제가 없어요.');
  const keyword = String(p.keyword || '').trim().slice(0, 30);
  const exclude = (p.exclude || []).map(String);
  let picked = null, prompt;
  const common =
    '\n\n' + gradeName_(g) + ' 학생이 "글똥누기"(5~10분 동안 자유롭게 생각을 펼쳐 쓰는 짧은 글)로 쓸 주제와 글쓰기 도움을 만들어주세요.' +
    '\n조건:' +
    '\n- topic: 아이에게 말을 거는 한 문장 (40자 이내, 맞춤법 정확하게)' +
    '\n- tips: 어떻게 쓰면 좋을지 한두 문장, "~해 봐" 말투' +
    '\n- questions: 생각을 꺼내는 질문 3개 (예/아니오로 끝나지 않게, 아이 자신의 경험·상상을 묻기)' +
    '\n- starters: 첫 문장을 여는 짧은 시작 말 2개 (10자 이내, 완성된 문장 금지. 예: "내가 만약", "그날 아침")' +
    '\n- words: 이 글에 쓰면 좋은 표현 낱말 4개 (감정·감각·꾸며 주는 말 위주)' +
    '\n- 무섭거나 잔인하거나, 특정 친구를 놀리거나, 가정 형편·외모를 드러내게 하는 주제는 피하세요.' +
    '\n다른 설명 없이 JSON만: {"topic":"","tips":"","questions":["","",""],"starters":["",""],"words":["","","",""]}';
  if (p.mode === 'new') {
    const examples = pickRandom_(db, 15).map(r => '- ' + r.topic).join('\n');
    /* 🆕 이미 만들었던 주제(보관함 최근 60개)와 겹치지 않게 — 예전에는 예시 15개하고만 견줘서 비슷한 주제가 또 나올 수 있었다 */
    let used = [];
    try {
      const arc = db_('get', 'shared/topicArchive') || {};
      used = Object.keys(arc).map(k => arc[k]).filter(a => a && a.topic).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 60).map(a => String(a.topic).slice(0, 60));
    } catch (e) {}
    prompt = '아래는 우리 반이 좋아한 글똥누기 주제들입니다. 이 분위기(엉뚱한 상상, 일상 경험, 생각해 볼 질문)를 참고해 겹치지 않는 새 주제를 하나 만들어주세요.' +
      (keyword ? '\n이번 주제에는 "' + keyword + '"을(를) 자연스럽게 담아주세요.' : '') + '\n\n' + examples +
      (used.length ? '\n\n[이미 쓴 주제 — 이것들과 소재도 물음도 겹치면 안 됩니다]\n' + used.map(t => '- ' + t).join('\n') : '') + common;
  } else {
    let pool = db.filter(r => exclude.indexOf(r.no) < 0);
    if (keyword) { const k = pool.filter(r => r.topic.indexOf(keyword) >= 0); if (k.length) pool = k; }
    if (!pool.length) pool = db;
    picked = pickRandom_(pool, 1)[0];
    prompt = '주제 DB에서 뽑은 주제: "' + picked.topic + '"' +
      '\n이 주제의 생각과 재미는 그대로 살리고, 맞춤법과 띄어쓰기만 바로잡아 아이에게 묻는 문장으로 다듬어주세요. 장난처럼 의미 없는 주제라면 비슷한 분위기의 쓸 만한 주제로 바꿔주세요.' + common;
  }
  const out = callGemini(prompt);
  const arr = (v, n) => (Array.isArray(v) ? v : []).map(x => String(x).trim()).filter(Boolean).slice(0, n);
  return {
    topic: String(out.topic || '').trim(), tips: String(out.tips || '').trim(),
    questions: arr(out.questions, 3), starters: arr(out.starters, 2), words: arr(out.words, 4),
    source: picked ? 'db' : 'ai', dbNo: picked ? picked.no : '', dbTopic: picked ? picked.topic : '', keyword: keyword
  };
}

/* ═════════════════════ 🆕 학년·수준 (2026-12) ═════════════════════
 * 학년: years/{y}/config/grade (1~6, 없으면 5) — 선생님 설정에서 바꿈. 모든 AI 프롬프트가 이 학년을 기준으로 한다.
 * 수준: years/{y}/levels/{sid} = {auto, manual, pct, n, at}   (lo=하, mid=중, hi=상)
 *   - auto는 채점할 때마다 최근 어휘·독해 10번의 정답률로 다시 계산 (화면의 src/lib/level.js와 같은 규칙)
 *   - manual이 있으면 그걸 쓴다 (선생님이 고정)
 *   - 오늘의 어휘·독해는 수준별로 하나씩만 만든다 (반 전체 3벌까지). 아무도 안 쓰는 수준은 만들지 않는다
 */
const LEVELS = ['lo', 'mid', 'hi'];
function checkLevel_(lv) { return LEVELS.indexOf(lv) >= 0 ? lv : 'mid'; }
function gradeOf_(y) {
  const g = Number(db_('get', 'years/' + y + '/config/grade'));
  return g >= 1 && g <= 6 ? g : 5;
}
function gradeName_(g) { return g >= 7 ? '중학교 ' + (g - 6) + '학년' : '초등학교 ' + g + '학년'; }
/** 학년 + 수준 → 프롬프트에 넣을 설명 */
function levelDesc_(g, lv) {
  if (lv === 'lo') return gradeName_(g) + ' 학생 중 읽기·어휘가 아직 어려운 아이들용. ' + (g > 1 ? gradeName_(g - 1) + ' 수준에 가까운 ' : '') + '쉬운 낱말과 짧은 문장(한 문장 30자 안팎)으로 쓰고, 어려운 낱말은 문장 안에서 뜻이 드러나게 해 주세요.';
  if (lv === 'hi') return gradeName_(g) + ' 학생 중 읽기를 잘하는 아이들용. ' + gradeName_(g + 1) + ' 수준의 어휘와 조금 더 긴 문장, 생각을 깊게 하게 하는 내용으로 써 주세요.';
  return gradeName_(g) + ' 교과서 수준에 맞춰 주세요.';
}
/** 학년·수준별 지문 길이(글자 수)와 문단 수 */
function readingSize_(g, lv) {
  const base = g <= 2 ? [250, 400] : g <= 4 ? [400, 650] : [600, 900];
  const k = lv === 'lo' ? 0.7 : lv === 'hi' ? 1.3 : 1;
  const paras = lv === 'lo' ? '3' : lv === 'hi' ? '4~5' : '3~4';
  return { min: Math.round(base[0] * k / 10) * 10, max: Math.round(base[1] * k / 10) * 10, paras: paras };
}
/** 문해력 문항 5가지 (독해 문제는 하나씩 꼭 들어간다) */
const LITERACY_SKILLS = [
  ['사실 확인', '글에 직접 나온 내용을 정확히 찾는 문제 (몇 문단에 근거가 있는지 해설에 밝히기)'],
  ['중심 생각', '글 전체나 한 문단의 중심 내용·주제를 파악하는 문제'],
  ['낱말 뜻', '글 속 낱말이 이 문맥에서 어떤 뜻으로 쓰였는지 묻는 문제 (사전 뜻이 아니라 문맥 뜻)'],
  ['추론', '글에 직접 쓰지 않았지만 근거를 들어 짐작할 수 있는 내용(까닭·마음·결과)을 묻는 문제'],
  ['구조·평가', '문단과 문단의 관계(원인-결과, 비교, 차례 등)나 글쓴이의 생각·주장이 타당한지, 내 삶에 어떻게 적용할지를 판단하는 문제']
];

/* ═════════════════════ 오늘의 어휘·독해 ═════════════════════ */
function shuffleOptionsKeepingAnswer(options, answerIndex) {
  const order = options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return { options: order.map(i => options[i]), answerIndex: order.indexOf(answerIndex) };
}
function shuffleVocabAnswers(content) {
  content.words.concat(content.review || []).forEach(w => { const s = shuffleOptionsKeepingAnswer(w.quiz.options, w.quiz.answerIndex); w.quiz.options = s.options; w.quiz.answerIndex = s.answerIndex; });
  return content;
}
function shuffleReadingAnswers(content) {
  content.questions.forEach(q => { const s = shuffleOptionsKeepingAnswer(q.options, q.answerIndex); q.options = s.options; q.answerIndex = s.answerIndex; });
  return content;
}

/* 🆕 어휘 기록장 (2026-12-11): private/vocabLog/{y}/{lv}/{date} = {words:[{word, meaning}]}
 *  - 새 낱말을 고를 때 최근 30번에 나온 낱말은 피한다 (예전에는 며칠 뒤 같은 낱말이 또 나올 수 있었다)
 *  - 복습: 3번 전·7번 전에 배운 낱말에서 하나씩 골라 '새 문제'를 2개 더 낸다 (배우고 잊기 전에 다시 꺼내 보기) */
function vocabHistory_(y, lv, date) {
  let log = null;
  try { log = db_('get', 'private/vocabLog/' + y + '/' + lv); } catch (e) {}
  const days = Object.keys(log || {}).filter(d => d < date).sort();
  const wordsOf = d => ((log[d] && log[d].words) || []).filter(w => w && w.word);
  const recent = days.slice(-30);
  const avoid = []; recent.forEach(d => wordsOf(d).forEach(w => { if (avoid.indexOf(w.word) < 0) avoid.push(w.word); }));
  const review = [];
  [3, 7].forEach(back => {
    const d = days[days.length - back] || (back === 3 ? days[days.length - 1] : days[0]);
    if (!d) return;
    const pool = wordsOf(d).filter(w => !review.some(r => r.word === w.word));
    if (pool.length) review.push(Object.assign({ from: d }, pool[Math.floor(Math.random() * pool.length)]));
  });
  return { avoid: avoid, review: review };
}
function generateDailyVocabContent(g, lv, y, date) {
  const hist = y && date ? vocabHistory_(y, lv, date) : { avoid: [], review: [] };
  const avoidAsk = hist.avoid.length ? '\n- 다음 낱말은 최근에 이미 배웠으니 words에 다시 넣지 마세요: ' + hist.avoid.join(', ') : '';
  const reviewAsk = avoidAsk + (hist.review.length ? '\n- 그리고 "review" 배열에 복습 문제를 ' + hist.review.length + '개 만들어 주세요. 전에 배운 다음 낱말을 새 문장 상황에서 알맞게 쓸 수 있는지 묻는 문제입니다(전에 낸 문제와 다르게): '
    + hist.review.map(r => r.word + '(뜻: ' + r.meaning + ')').join(' / ') + '. 모양: {"word": "낱말", "quiz": {"question": "...", "options": ["보기 5개"], "answerIndex": 0}}' : '');
  const prompt = `${gradeName_(g)} 학생을 위한 오늘의 어휘 학습 자료를 만들어주세요.
수준: ${levelDesc_(g, lv)}
국어 교과 수준에 맞는 유익한 단어 5개를 골라, 다음 JSON 형식으로만 정확하게 응답하세요. 다른 설명이나 마크다운 없이 JSON만 출력하세요.

{
  "words": [
    {
      "word": "단어",
      "meaning": "이 학년 아이가 이해하기 쉬운 뜻풀이",
      "example": "그 단어가 자연스럽게 쓰인 예문 한 문장",
      "quiz": {
        "question": "이 단어의 뜻이나 쓰임을 확인하는 문제",
        "options": ["보기1", "보기2", "보기3", "보기4", "보기5"],
        "answerIndex": 0
      }
    }
  ]
}

주의사항:
- words 배열에는 정확히 5개의 단어를 담으세요
- 단어는 서로 겹치지 않게 다양하게 선정하세요 (순우리말, 한자어, 관용 표현 등 골고루)
- 퀴즈는 뜻 외우기만 묻지 말고, 문장 속에서 알맞게 쓰였는지 고르는 문제도 섞으세요
- options는 정확히 5개이며, answerIndex는 0부터 시작하는 정답 인덱스입니다
- 오답 보기도 그럴듯하게 만들어서 변별력 있게 하세요
- 정답 위치(answerIndex)는 문제마다 다르게 무작위로 섞어주세요
- 예문에 사람 이름이 필요하면 지어낸 이름(예: 하늘, 솔, 도윤, 서아)을 쓰세요. 실제 연예인·운동선수·유튜버 등 살아 있는 실존 인물의 이름은 쓰지 마세요${reviewAsk}`;
  const out = callGemini(prompt);
  if (!out || !Array.isArray(out.words) || !out.words.length) throw new Error('AI가 어휘를 제대로 만들지 못했어요. 다시 눌러 주세요.');
  /* 복습 문제: 부탁한 낱말에 대한 것만, 모양이 온전한 것만 받는다 (없으면 복습 없이 진행) */
  out.review = (Array.isArray(out.review) ? out.review : []).map(r => {
    const src = hist.review.filter(h => r && h.word === r.word)[0];
    if (!src || !r.quiz || !Array.isArray(r.quiz.options) || r.quiz.options.length < 2 || !(r.quiz.answerIndex >= 0 && r.quiz.answerIndex < r.quiz.options.length)) return null;
    return { word: src.word, meaning: src.meaning, example: src.example || '', from: src.from, quiz: r.quiz };
  }).filter(Boolean).slice(0, 2);
  return shuffleVocabAnswers(out);
}

const READING_GENRES = {
  0: { name: '창작 동화·우화', desc: '교훈이 담긴 짧은 창작 동화나 우화. 등장인물의 행동과 그로 인한 결과가 분명히 드러나야 함' },
  1: { name: '생활 이야기(서사문)', desc: '또래 학생이 겪을 법한 사건 중심의 짧은 생활 이야기. 사건-감정-결말 흐름이 있는 서사' },
  2: { name: '설명문(과학·자연)', desc: '과학적 원리나 자연 현상, 동식물의 특징 등을 알기 쉽게 풀어 설명하는 글' },
  3: { name: '설명문(사회·역사·문화)', desc: '역사적 사실, 전통문화, 사회 제도, 세계 여러 나라 이야기 등을 다루는 정보성 글' },
  4: { name: '기사문(뉴스 스타일)', desc: '어린이 신문처럼 육하원칙에 따라 사실을 전달하는 기사문 형식의 글' },
  5: { name: '실용문(편지·안내문·설명서)', desc: '편지, 안내문, 사용설명서, 광고문 등 실생활에서 접하는 실용적인 글 형식' },
  6: { name: '인물 이야기(전기문)', desc: '어떤 인물이 겪은 일화나 업적을 소개하는 짧은 전기문 형식의 글' }
};
function getWeekdayFromDateString(dateStr) {
  const parts = String(dateStr).split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]).getDay();
}
/** 문단 배열 정리: 빈 문단 빼고, 문단 안 줄바꿈은 띄어쓰기로 */
function cleanParas_(arr) {
  return (Array.isArray(arr) ? arr : []).map(p => String(p || '').replace(/\s*\n+\s*/g, ' ').trim()).filter(Boolean);
}
/* 🆕 독해 기록장 (2026-12-11): private/readingLog/{y}/{date}/{lv} = {title, topic, genre}
 *  새 지문을 만들 때 최근 30일 치(모든 수준)의 제목·소재를 알려 주고 겹치지 않게 한다.
 *  예전에는 지난 지문을 기억하지 못해서 몇 주 뒤 같은 요일에 비슷한 소재가 또 나올 수 있었다. */
function readingHistory_(y, date) {
  let log = null;
  try { log = db_('get', 'private/readingLog/' + y); } catch (e) {}
  const out = [];
  Object.keys(log || {}).filter(d => d < date).sort().slice(-30).forEach(d => Object.keys(log[d] || {}).forEach(l => {
    const x = log[d][l] || {}, t = [x.topic, x.title].filter(Boolean).join(' / ');
    if (t && out.indexOf(t) < 0) out.push(t);
  }));
  return out;
}
function generateDailyReadingContent(date, g, lv, y) {
  const past = y ? readingHistory_(y, date) : [];
  const pastAsk = past.length ? '\n- 다음은 최근에 이미 읽은 지문의 소재/제목입니다. 같은 소재·같은 인물·비슷한 줄거리는 피하고 새로운 소재로 쓰세요: ' + past.join(' | ') : '';
  const genre = READING_GENRES[getWeekdayFromDateString(date)] || READING_GENRES[1];
  const size = readingSize_(g, lv);
  const skills = LITERACY_SKILLS.map((s, i) => (i + 1) + '번 [' + s[0] + '] ' + s[1]).join('\n');
  const prompt = `${gradeName_(g)} 학생을 위한 오늘의 독해 학습 자료를 만들어주세요. 오늘은 반드시 다음 장르로 지문을 창작해주세요: [${genre.name}] — ${genre.desc}
수준: ${levelDesc_(g, lv)}

[지문]
- 전체 ${size.min}~${size.max}자, 반드시 ${size.paras}개 문단으로 나누어 쓰세요 (최소 3문단).
- 문단마다 중심 생각이 하나씩 있고, 문단과 문단이 자연스럽게 이어지게 쓰세요 (처음-가운데-끝 구조가 보이게).
- paragraphs 배열에 문단을 하나씩 담으세요. 문단 안에는 줄바꿈을 넣지 마세요.

[문제] 문해력을 재는 5문제를 아래 순서대로 하나씩 만드세요. skill에는 [ ] 안의 이름을 그대로 적으세요.
${skills}
- 문제에서 특정 문단을 가리킬 때는 "2문단"처럼 문단 번호로 말하세요.
- 답은 반드시 지문에 근거가 있어야 하고, 배경지식만으로 풀 수 있는 문제는 피하세요.
- explanation에는 정답의 근거가 몇 문단의 어떤 내용인지 밝혀 주세요.

다음 JSON 형식으로만 정확하게 응답하세요. 다른 설명이나 마크다운 없이 JSON만 출력하세요.
{
  "title": "지문 제목",
  "topic": "이 지문의 소재를 한두 낱말로 (예: 꿀벌의 춤, 세종대왕과 측우기)",
  "paragraphs": ["1문단", "2문단", "3문단"],
  "questions": [
    { "skill": "사실 확인", "question": "문제 내용", "options": ["보기1", "보기2", "보기3", "보기4", "보기5"], "answerIndex": 0, "explanation": "정답 근거 (몇 문단인지 포함)" }
  ]
}

주의사항:
- questions 배열에는 정확히 5개의 문제를 담으세요
- 지문은 기존 도서나 저작물을 베끼지 말고 완전히 새로 창작하세요
- options는 정확히 5개이며, answerIndex는 0부터 시작하는 정답 인덱스입니다
- 정답 위치(answerIndex)는 문제마다 다르게 무작위로 섞어주세요
- 지문에 등장인물 이름이 필요하면 지어낸 이름(예: 하늘, 솔, 도윤, 서아)을 쓰세요. 실제 연예인·운동선수·유튜버 등 살아 있는 실존 인물의 이름은 쓰지 마세요. 전기문은 교과서에 나오는 역사 인물만, 널리 알려진 사실만 다루세요${pastAsk}`;
  let out = null;
  for (let tries = 0; tries < 2; tries++) {
    out = callGemini(prompt);
    let paras = cleanParas_(out && out.paragraphs);
    if (paras.length < 3 && out && out.passage) paras = cleanParas_(String(out.passage).split(/\n\s*\n|\n/));
    if (paras.length >= 3 && Array.isArray(out.questions) && out.questions.length >= 3) { out.paragraphs = paras; break; }
    out = null;
  }
  if (!out) throw new Error('AI가 문단을 제대로 나누지 못했어요. 다시 눌러 주세요.');
  out.passage = out.paragraphs.join('\n\n');
  out.questions = out.questions.slice(0, 5).map((q, i) => Object.assign({}, q, { skill: String(q.skill || (LITERACY_SKILLS[i] || ['기타'])[0]).trim() }));
  return shuffleReadingAnswers(out);
}

function stripVocab_(c) {
  const out = { words: c.words.map(w => ({ word: w.word, meaning: w.meaning, example: w.example, quiz: { question: w.quiz.question, options: w.quiz.options } })) };
  /* 복습 문제는 뜻을 보여 주지 않는다 (기억에서 꺼내 보는 문제라서) */
  if (c.review && c.review.length) out.review = c.review.map(w => ({ word: w.word, from: w.from || '', quiz: { question: w.quiz.question, options: w.quiz.options } }));
  return out;
}
function stripReading_(c) {
  const out = { title: c.title, passage: c.passage, questions: c.questions.map(q => ({ question: q.question, options: q.options, skill: q.skill || '' })) };
  if (c.paragraphs) out.paragraphs = c.paragraphs;
  return out;
}
function checkKind_(kind) { if (kind !== 'vocab' && kind !== 'reading') throw new Error('알 수 없는 학습 종류예요.'); }
function checkDate_(date) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('날짜 형식이 이상해요.'); }
/** 수준별 저장 위치: private/daily/{y}/{date}/lv/{lv}/{kind} (정답 포함), years/{y}/daily/{date}/lv/{lv}/{kind} (학생용) */
function dailyPaths_(y, date, kind, lv) {
  return { full: 'private/daily/' + y + '/' + date + '/lv/' + lv + '/' + kind, pub: 'years/' + y + '/daily/' + date + '/lv/' + lv + '/' + kind };
}

/** 정답 포함 원본은 private에, 학생용(정답 뺀 것)은 years/○/daily에 저장. 동시에 여러 명이 열어도 한 번만 만든다 */
function ensureDailyFull_(y, date, kind, lv) {
  checkKind_(kind); checkDate_(date); lv = checkLevel_(lv);
  const P = dailyPaths_(y, date, kind, lv);
  const full = db_('get', P.full);
  if (full) return full;
  const lock = LockService.getScriptLock(); lock.waitLock(90000);
  try {
    const again = db_('get', P.full);
    if (again) return again;
    const g = gradeOf_(y);
    const content = kind === 'vocab' ? generateDailyVocabContent(g, lv, y, date) : generateDailyReadingContent(date, g, lv, y);
    content.level = lv; content.grade = g;
    db_('put', P.full, content);
    if (kind === 'vocab') { try { db_('put', 'private/vocabLog/' + y + '/' + lv + '/' + date, { words: content.words.map(w => ({ word: w.word, meaning: w.meaning, example: w.example })) }); } catch (e) {} }
    else { try { db_('put', 'private/readingLog/' + y + '/' + date + '/' + lv, { title: String(content.title || '').slice(0, 60), topic: String(content.topic || '').slice(0, 40) }); } catch (e) {} }
    db_('put', P.pub, kind === 'vocab' ? stripVocab_(content) : stripReading_(content));
    return content;
  } finally { lock.releaseLock(); }
}
function ensureDaily_(y, date, kind, lv) {
  const c = ensureDailyFull_(y, date, kind, lv);
  const pub = kind === 'vocab' ? stripVocab_(c) : stripReading_(c);
  pub.lv = checkLevel_(lv);
  return pub;
}
/** 선생님: 오늘 것을 다시 만들기. lv를 주면 그 수준만, 안 주면 세 수준 모두 지운다(학생이 열 때 다시 만들어짐) */
function regenerateDaily_(y, date, kind, lv) {
  checkKind_(kind); checkDate_(date);
  const list = lv ? [checkLevel_(lv)] : LEVELS;
  list.forEach(l => { const P = dailyPaths_(y, date, kind, l); db_('delete', P.full); db_('delete', P.pub); if (kind === 'vocab') { try { db_('delete', 'private/vocabLog/' + y + '/' + l + '/' + date); } catch (e) {} } else { try { db_('delete', 'private/readingLog/' + y + '/' + date + '/' + l); } catch (e) {} } });
  db_('delete', 'private/daily/' + y + '/' + date + '/' + kind);   // 예전(수준 없던) 자료도 지움
  db_('delete', 'years/' + y + '/daily/' + date + '/' + kind);
  return lv ? ensureDaily_(y, date, kind, lv) : { cleared: true };
}
/** 🆕 (선택) 시간 트리거용: 다음 등교일의 어휘·독해를 학생들이 쓰는 수준만큼 미리 만든다.
 *  GAS 편집기 → 트리거 → prepareNextDay 를 매일 저녁에 돌리면, 아침에 선생님이 먼저 확인할 수 있다.
 *  트리거를 안 걸어도 선생님 화면의 [미리 만들기] 단추로 같은 일을 할 수 있다. */
function prepareNextDay() {
  const y = currentYear_(); if (!y) return;
  const d = new Date(Date.now() + 9 * 3600000); d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  const date = d.toISOString().slice(0, 10);
  const levels = db_('get', 'years/' + y + '/levels') || {};
  const used = { mid: true };
  Object.keys(levels).forEach(sid => { const l = levels[sid] || {}; used[checkLevel_(l.manual || l.auto)] = true; });
  Object.keys(used).forEach(lv => ['vocab', 'reading'].forEach(kind => { try { ensureDailyFull_(y, date, kind, lv); } catch (e) { console.warn(date, kind, lv, e.message); } }));
}
function gradeResults_(kind, content, answers) {
  if (kind === 'vocab') {
    /* 새 낱말 5문제 + 복습 문제(있으면) — 복습은 review:true 로 표시 */
    return content.words.concat((content.review || []).map(r => Object.assign({ isReview: true }, r))).map((w, i) => {
      const r = { word: w.word, meaning: w.meaning, example: w.example || '', question: w.quiz.question,
        options: w.quiz.options, answerIndex: w.quiz.answerIndex, studentAnswer: answers[i], isCorrect: answers[i] === w.quiz.answerIndex };
      if (w.isReview) r.review = true;
      return r;
    });
  }
  return content.questions.map((q, i) => ({ question: q.question, options: q.options, answerIndex: q.answerIndex, skill: q.skill || '',
    explanation: q.explanation, studentAnswer: answers[i], isCorrect: answers[i] === q.answerIndex }));
}
function submitQuiz_(w, kind, date, answers, lv, summary) {
  if (w.role !== 'student') throw new Error('학생만 제출할 수 있어요.');
  checkKind_(kind); checkDate_(date);
  const base = 'years/' + w.y + '/quiz/' + w.sid + '/' + date + '/' + kind;
  if (db_('get', base + '/completed')) throw new Error(kind === 'vocab' ? "오늘 어휘 학습은 이미 완료했어요! 내일 또 도전해볼까? 😊" : "오늘 독해 학습은 이미 완료했어요! 내일 또 도전해볼까? 😊");
  /* 학생이 받은 수준의 문제로 채점 (중간에 수준이 바뀌어도 받은 문제와 맞게). 예전(수준 없던) 자료도 받아 준다 */
  let level = lv ? checkLevel_(lv) : '';
  let content = level ? db_('get', dailyPaths_(w.y, date, kind, level).full) : null;
  if (!content) { content = db_('get', 'private/daily/' + w.y + '/' + date + '/' + kind); if (content) level = ''; }
  if (!content) throw new Error('오늘의 문제를 먼저 열어줘.');
  const ans = (answers || []).map(a => (a === null || a === undefined ? -1 : Number(a)));
  const results = gradeResults_(kind, content, ans);
  const score = results.filter(r => r.isCorrect).length;
  const out = { completed: true, score: score, total: results.length, results: results, answers: ans, at: new Date().toISOString() };
  if (level) out.lv = level;
  if (kind === 'reading') { out.title = content.title; out.passage = content.passage; if (content.paragraphs) out.paragraphs = content.paragraphs; }
  /* 🆕 독해 한 문장 요약: 채점하지 않고 선생님 화면에만 보인다 */
  const sum = kind === 'reading' ? String(summary || '').replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  if (sum) out.summary = sum;
  const up = {};
  up['quiz/' + w.sid + '/' + date + '/' + kind] = out;
  up['quizSummary/' + date + '/' + kind + '/' + w.sid] = sum ? { score: score, total: results.length, lv: level || 'mid', summary: sum } : { score: score, total: results.length, lv: level || 'mid' };
  db_('patch', 'years/' + w.y, up);
  try { updateLevel_(w.y, w.sid); } catch (e) {}
  return out;
}

/** 최근 어휘·독해 기록으로 자동 수준 계산 — src/lib/level.js의 computeLevel과 같은 규칙 */
function computeLevel_(quizBySid, prevAuto) {
  const recs = [];
  Object.keys(quizBySid || {}).forEach(d => ['vocab', 'reading'].forEach(k => {
    const q = quizBySid[d] && quizBySid[d][k];
    if (q && q.completed && Number(q.total) > 0) recs.push({ d: d, s: Number(q.score) || 0, t: Number(q.total) });
  }));
  recs.sort((a, b) => (a.d < b.d ? 1 : -1));
  const last = recs.slice(0, 10);
  if (last.length < 4) return { auto: 'mid', pct: null, n: last.length };
  const pct = last.reduce((a, r) => a + r.s, 0) / last.reduce((a, r) => a + r.t, 0);
  let auto = pct >= 0.85 ? 'hi' : pct < 0.55 ? 'lo' : 'mid';
  if (prevAuto === 'hi' && pct >= 0.78) auto = 'hi';        // 경계에서 오락가락하지 않게
  if (prevAuto === 'lo' && pct < 0.62) auto = 'lo';
  return { auto: auto, pct: Math.round(pct * 100), n: last.length };
}
function updateLevel_(y, sid) {
  const cur = db_('get', 'years/' + y + '/levels/' + sid) || {};
  const r = computeLevel_(db_('get', 'years/' + y + '/quiz/' + sid), cur.auto);
  db_('patch', 'years/' + y + '/levels/' + sid, { auto: r.auto, pct: r.pct, n: r.n, at: new Date().toISOString() });
}

/* ═════════════════════ 시트 → Firebase 이사 (편집기에서 한 번 실행) ═════════════════════ */
function toBool(val) { return val === true || String(val).toLowerCase() === 'true'; }
function toIsoSafe(val) { if (!val) return ''; if (val instanceof Date) return val.toISOString(); return String(val); }
function dateStr_(val) {
  if (!val) return '';
  if (val instanceof Date) return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(val).split('T')[0].trim();
}
function rows_(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const data = sh.getDataRange().getValues();
  const head = data[0].map(h => String(h).trim());
  return data.slice(1).map(r => { const o = {}; head.forEach((h, j) => { if (h) o[h] = r[j]; }); return o; });
}
function chunkPatch_(path, up) {
  const keys = Object.keys(up);
  for (let i = 0; i < keys.length; i += 400) {
    const part = {};
    keys.slice(i, i + 400).forEach(k => { part[k] = up[k]; });
    db_('patch', path, part);
  }
}

/** 기존 시트의 모든 기록을 YEAR 학년도로 옮긴다. 시트는 그대로 남는다(백업). 여러 번 실행해도 같은 결과 */
function migrateFromSheet() {
  const YEAR = '2026';
  const ss = SpreadsheetApp.openById(prop_('SHEET_ID'));
  const yp = {}, pv = {};

  rows_(ss, 'Users').filter(u => String(u.role || 'student').toLowerCase() === 'student' && u.id !== '').forEach(u => {
    const sid = fbKey_(u.id);
    pv['users/' + YEAR + '/' + sid] = { id: String(u.id), pw: String(u.pw || ''), salt: String(u.salt || ''), name: String(u.name || ''), mustChangePassword: toBool(u.mustChangePassword) };
    yp['students/' + sid] = { name: String(u.name || ''), loginId: String(u.id), mustChange: toBool(u.mustChangePassword) };
    yp['roster/' + sid] = { name: String(u.name || '') };
  });

  rows_(ss, 'MoodLogs').forEach(m => {
    const d = dateStr_(m.date), sid = fbKey_(m.userId);
    if (!d || !m.userId) return;
    yp['moods/' + d + '/' + sid] = {
      category: String(m.category || ''), emotion: String(m.emotion || ''), intensity: Number(m.intensity || 0), reason: String(m.reason || ''),
      comment: String(m.comment || ''), commentSeen: toBool(m.commentSeen), studentReply: String(m.studentReply || ''),
      replySeen: toBool(m.replySeen), commentAt: toIsoSafe(m.commentAt), replyAt: toIsoSafe(m.replyAt)
    };
  });

  rows_(ss, 'Writings').forEach(w => {
    const d = dateStr_(w.date), sid = fbKey_(w.userId), id = String(w.id || '').replace(/[.#$\[\]\/]/g, '_');
    if (!d || !w.userId || !id) return;
    let fb = null;
    if (typeof w.feedback === 'string' && w.feedback.startsWith('{')) { try { fb = JSON.parse(w.feedback); } catch (e) {} }
    yp['writings/' + sid + '/' + id] = {
      date: d, type: String(w.type || ''), originalDraft: String(w.originalDraft || ''), final: String(w.final || ''), feedback: fb,
      topic: String(w.topic || ''), teacherComment: String(w.teacherComment || ''), commentSeen: toBool(w.commentSeen),
      studentReply: String(w.studentReply || ''), replySeen: toBool(w.replySeen), commentAt: toIsoSafe(w.commentAt), replyAt: toIsoSafe(w.replyAt)
    };
    yp['writeIdx/' + sid + '/' + d + '/' + String(w.type || 'etc')] = id;
  });

  const vocab = {}, reading = {};
  rows_(ss, 'DailyVocab').forEach(r => { const d = dateStr_(r.date); try { vocab[d] = JSON.parse(r.wordsJson); } catch (e) {} });
  rows_(ss, 'DailyReading').forEach(r => { const d = dateStr_(r.date); try { reading[d] = { title: r.title, passage: r.passage, questions: JSON.parse(r.questionsJson) }; } catch (e) {} });
  Object.keys(vocab).forEach(d => { pv['daily/' + YEAR + '/' + d + '/vocab'] = vocab[d]; yp['daily/' + d + '/vocab'] = stripVocab_(vocab[d]); });
  Object.keys(reading).forEach(d => { pv['daily/' + YEAR + '/' + d + '/reading'] = reading[d]; yp['daily/' + d + '/reading'] = stripReading_(reading[d]); });

  [['VocabLogs', 'vocab', vocab], ['ReadingLogs', 'reading', reading]].forEach(([sheet, kind, bank]) => {
    rows_(ss, sheet).forEach(l => {
      const d = dateStr_(l.date), sid = fbKey_(l.userId), content = bank[d];
      if (!d || !l.userId || !content) return;
      let ans = []; try { ans = JSON.parse(l.answers || '[]'); } catch (e) {}
      const results = gradeResults_(kind, content, ans);
      const out = { completed: true, score: Number(l.score || 0), total: results.length, results: results, answers: ans };
      if (kind === 'reading') { out.title = content.title; out.passage = content.passage; }
      yp['quiz/' + sid + '/' + d + '/' + kind] = out;
      yp['quizSummary/' + d + '/' + kind + '/' + sid] = Number(l.score || 0);
    });
  });

  const st = rows_(ss, 'Settings');
  if (st.length) yp['settings'] = { topic: String(st[st.length - 1].topic || ''), tips: String(st[st.length - 1].tips || '') };

  const bank = {};
  rows_(ss, 'TopicBank').forEach(t => { if (t.topic) bank[String(t.id || Utilities.getUuid()).replace(/[.#$\[\]\/]/g, '_')] = { topic: String(t.topic), tips: String(t.tips || '') }; });

  chunkPatch_('private', pv);
  chunkPatch_('years/' + YEAR, yp);
  if (Object.keys(bank).length) db_('patch', 'shared/topicBank', bank);
  const meta = db_('get', 'meta') || {};
  meta.years = meta.years || {};
  meta.years[YEAR] = meta.years[YEAR] || { label: YEAR + '학년도', createdAt: new Date().toISOString() };
  if (!meta.currentYear) meta.currentYear = YEAR;
  db_('put', 'meta', meta);

  Logger.log('✅ 이사 완료: 학생 ' + Object.keys(pv).filter(k => k.indexOf('users/') === 0).length + '명, 항목 ' + Object.keys(yp).length + '개 → ' + YEAR + '학년도');
}

/* ═════════════════════ 점검 (편집기에서 실행) ═════════════════════ */
function setupCheck() {
  ['SA_JSON', 'FB_DB_URL', 'FB_API_KEY', 'GEMINI_API_KEY', 'APP_URL'].forEach(k => Logger.log((prop_(k) ? '✅ ' : '❌ ') + k));
  try { accessToken_(); Logger.log('✅ Firebase 열쇠 발급 성공'); } catch (e) { Logger.log('❌ ' + e.message); return; }
  try { Logger.log('✅ DB 읽기 성공. 현재 학년도: ' + (db_('get', 'meta/currentYear') || '(아직 없음)')); } catch (e) { Logger.log('❌ ' + e.message); }
}
