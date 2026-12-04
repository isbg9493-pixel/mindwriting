/**
 * 마음 쑥쑥 글쓰기 — 서버 대응층 (예전 GAS doPost의 자리)
 *
 * 화면 코드는 예전처럼 callAPI('액션', payload)만 부른다. 이 파일이 액션마다
 *   - Firebase에서 바로 읽고 쓰거나 (빠름: 감정·글·댓글·설정·주제뱅크)
 *   - GAS에 부탁한다 (비밀이 필요한 일: 로그인, AI, 오늘의 콘텐츠, 채점, 계정 관리)
 * 돌려주는 모양은 예전 GAS와 똑같다. 그래서 화면 코드는 거의 그대로다.
 *
 * 학년도: 학생은 로그인한 학년도(토큰의 y)만, 선생님은 고른 학년도(viewYear)를 본다.
 *
 * 데이터 구조는 CLAUDE.md 3장 참고.
 */
import { fbGet, fbSet, fbUpdate, fbRemove, newKey, GAS_URL, idToken } from './firebase.js';

const S = { role: null, y: null, sid: null, viewYear: null, meta: null };
const WID2SID = {};   // 글 id → 학생 키 (선생님 화면의 댓글 저장용)

export function setSession(info) { S.role = info && info.role; S.y = info && info.y; S.sid = info && info.sid; }
export function clearSession() { S.role = S.y = S.sid = null; }
export function getViewYear() { return S.viewYear; }
export function setViewYear(y) { S.viewYear = String(y); }
export function getMeta() { return S.meta; }
const Y = () => (S.role === 'teacher' ? S.viewYear : S.y);
const P = (sub) => 'years/' + Y() + '/' + sub;

/** 아이디 → Firebase 키 (. # $ [ ] / % 는 키에 못 쓰므로 바꿔 적는다). GAS의 fbKey_와 같아야 한다 */
export function fbKey(id) {
  return String(id).replace(/[.#$\[\]\/%]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}
const nowIso = () => new Date().toISOString();
const toList = (obj) => (obj ? Object.keys(obj).map((k) => obj[k]) : []);

/* ───────── GAS 호출 ───────── */
async function gas(action, payload, withToken) {
  const body = { action, payload: payload || {} };
  if (withToken) body.idToken = await idToken();
  const res = await fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!out.success) throw new Error(out.error || '서버 오류');
  return out.data;
}

/* ───────── 학년도 정보 ───────── */
export async function loadMeta() {
  S.meta = (await fbGet('meta')) || { currentYear: null, years: {} };
  if (!S.viewYear) S.viewYear = S.meta.currentYear;
  return S.meta;
}
export async function saveMeta(meta) { await fbSet('meta', meta); S.meta = meta; return meta; }

/* ───────── 모양 맞추기 (예전 mapWritingRow 등과 같은 결과) ───────── */
function mapWriting(id, sid, w) {
  WID2SID[id] = sid;
  return {
    id: String(id), userId: String(sid), date: w.date || '', type: w.type || '',
    originalDraft: w.originalDraft || '', final: w.final || '', feedback: w.feedback || null, topic: w.topic || '',
    teacherComment: w.teacherComment || '', commentSeen: !!w.commentSeen, studentReply: w.studentReply || '',
    replySeen: !!w.replySeen, commentAt: w.commentAt || '', replyAt: w.replyAt || ''
  };
}
function mapMood(date, sid, m) {
  return {
    userId: String(sid), date, category: m.category || '', emotion: m.emotion || '', intensity: Number(m.intensity || 0),
    reason: m.reason || '', comment: m.comment || '', commentSeen: !!m.commentSeen, studentReply: m.studentReply || '',
    replySeen: !!m.replySeen, commentAt: m.commentAt || '', replyAt: m.replyAt || ''
  };
}
async function quizStatus(kind, sid, date) {
  const q = await fbGet(P('quiz/' + sid + '/' + date + '/' + kind));
  return q ? Object.assign({ completed: true }, q) : { completed: false };
}

/* ───────── 액션 ───────── */
const A = {
  /* 로그인·계정 (GAS) */
  login: (p) => gas('login', p),
  register: (p) => gas('register', p),
  changeStudentPassword: (p) => gas('changeStudentPassword', p, true),
  changePassword: (p) => gas('changePassword', p, true),
  resetStudentPassword: (p) => gas('resetStudentPassword', Object.assign({ year: Y() }, p), true),
  deleteStudentAccount: (p) => gas('deleteStudentAccount', Object.assign({ year: Y() }, p), true),

  /* 감정 */
  async saveMood(p) {
    const path = P('moods/' + p.date + '/' + p.userId);
    if (await fbGet(path + '/category')) return p;
    await fbUpdate(path, { category: p.category || '', emotion: p.emotion || '', intensity: Number(p.intensity) || 0, reason: p.reason || '', at: nowIso() });
    return p;
  },
  async saveMoodComment({ userId, date, comment }) {
    await fbUpdate(P('moods/' + date + '/' + userId), { comment: comment || '', commentSeen: false, commentAt: nowIso() });
    return { success: true, userId, date, comment: comment || '' };
  },
  async saveMoodReply({ userId, date, reply }) {
    const path = P('moods/' + date + '/' + userId);
    const c = await fbGet(path + '/comment');
    if (!c || !String(c).trim()) throw new Error('선생님 댓글이 있어야 답글을 남길 수 있어요.');
    await fbUpdate(path, { studentReply: reply || '', replySeen: false, replyAt: nowIso() });
    return { success: true, reply: reply || '' };
  },
  async markMoodCommentSeen({ userId, date }) { await fbUpdate(P('moods/' + date + '/' + userId), { commentSeen: true }); return { success: true }; },
  async markMoodReplySeen({ userId, date }) { await fbUpdate(P('moods/' + date + '/' + userId), { replySeen: true }); return { success: true }; },

  /* 글 */
  async saveWriting(p) {
    const sid = p.userId;
    if (await fbGet(P('writeIdx/' + sid + '/' + p.date + '/' + p.type))) throw new Error('오늘은 이미 이 종류의 글을 제출했어요! 내일 다시 도전해볼까요? 😊');
    const id = newKey(P('writings/' + sid));
    const up = {};
    const base = 'writings/' + sid + '/' + id + '/';
    up[base + 'date'] = p.date; up[base + 'type'] = p.type;
    up[base + 'originalDraft'] = p.originalDraft || ''; up[base + 'final'] = p.final || '';
    up[base + 'topic'] = p.topic || ''; up[base + 'at'] = nowIso();
    if (p.feedback) up[base + 'feedback'] = p.feedback;
    up['writeIdx/' + sid + '/' + p.date + '/' + p.type] = id;
    await fbUpdate('years/' + Y(), up);
    WID2SID[id] = sid;
    return { success: true, data: { id } };
  },
  async saveWritingComment({ writingId, comment }) {
    const sid = WID2SID[writingId]; if (!sid) throw new Error('해당 글을 찾을 수 없습니다.');
    await fbUpdate(P('writings/' + sid + '/' + writingId), { teacherComment: comment || '', commentSeen: false, commentAt: nowIso() });
    return { success: true, writingId, comment: comment || '' };
  },
  async saveWritingReply({ writingId, reply }) {
    const path = P('writings/' + S.sid + '/' + writingId);
    const c = await fbGet(path + '/teacherComment');
    if (!c || !String(c).trim()) throw new Error('선생님 댓글이 있어야 답글을 남길 수 있어요.');
    await fbUpdate(path, { studentReply: reply || '', replySeen: false, replyAt: nowIso() });
    return { success: true, reply: reply || '' };
  },
  async markWritingCommentSeen({ writingId }) { await fbUpdate(P('writings/' + S.sid + '/' + writingId), { commentSeen: true }); return { success: true }; },
  async markWritingReplySeen({ writingId }) {
    const sid = WID2SID[writingId]; if (!sid) return { success: false };
    await fbUpdate(P('writings/' + sid + '/' + writingId), { replySeen: true }); return { success: true };
  },
  async getStudentWritings({ userId }) {
    const all = (await fbGet(P('writings/' + userId))) || {};
    return Object.keys(all).map((id) => mapWriting(id, userId, all[id]));
  },

  /* 오늘 상태 묶음 (예전과 같은 모양) */
  async checkTodayStatus({ userId, date }) {
    const m = await fbGet(P('moods/' + date + '/' + userId));
    const idx = (await fbGet(P('writeIdx/' + userId + '/' + date))) || {};
    const hasMood = !!(m && m.category);
    return {
      hasMood, hasWriting: Object.keys(idx).length > 0, todayWritings: Object.keys(idx),
      moodComment: hasMood ? (m.comment || '') : '', moodCommentSeen: hasMood && m.comment ? !!m.commentSeen : true,
      moodStudentReply: hasMood ? (m.studentReply || '') : '', moodCommentAt: hasMood ? (m.commentAt || '') : ''
    };
  },
  getVocabStatus: ({ userId, date }) => quizStatus('vocab', userId, date),
  getReadingStatus: ({ userId, date }) => quizStatus('reading', userId, date),
  async getVocabReadingStatus(p) {
    const [vocabStatus, readingStatus] = await Promise.all([A.getVocabStatus(p), A.getReadingStatus(p)]);
    return { vocabStatus, readingStatus };
  },
  async getLoginBundle(p) {
    const [status, settings, vocabStatus, readingStatus] = await Promise.all([A.checkTodayStatus(p), A.getSettings(), A.getVocabStatus(p), A.getReadingStatus(p)]);
    return { status, settings, vocabStatus, readingStatus };
  },

  /* 선생님 대시보드 */
  async getTeacherData() {
    const [students, moods, writings] = await Promise.all([fbGet(P('students')), fbGet(P('moods')), fbGet(P('writings'))]);
    const users = Object.keys(students || {}).map((sid) => ({ id: sid, role: 'student', name: (students[sid] && students[sid].name) || '' }));
    const moodLogs = [];
    Object.keys(moods || {}).forEach((date) => Object.keys(moods[date] || {}).forEach((sid) => { if (moods[date][sid].category) moodLogs.push(mapMood(date, sid, moods[date][sid])); }));
    const list = [];
    Object.keys(writings || {}).forEach((sid) => Object.keys(writings[sid] || {}).forEach((id) => list.push(mapWriting(id, sid, writings[sid][id]))));
    return { users, moodLogs, writings: list };
  },
  async getSettings() {
    const s = await fbGet(P('settings'));
    return s && s.topic != null ? { topic: s.topic, tips: s.tips || '' } : { topic: '오늘 점심시간에 뭐했어?', tips: '솔직하게 적어봐!' };
  },
  async updateSettings(p) { await fbSet(P('settings'), { topic: p.topic || '', tips: p.tips || '' }); return p; },

  /* 주제 뱅크 (모든 학년도가 같이 씀) */
  async getTopicBank() {
    const b = (await fbGet('shared/topicBank')) || {};
    return Object.keys(b).map((id) => ({ id, topic: b[id].topic || '', tips: b[id].tips || '' }));
  },
  async bulkAddTopics({ topicsText }) {
    const lines = String(topicsText || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const up = {};
    lines.forEach((line) => {
      const parts = line.split('|').map((x) => x.trim());
      if (parts[0]) up[newKey('shared/topicBank')] = { topic: parts[0], tips: parts.slice(1).join('|').trim() };
    });
    await fbUpdate('shared/topicBank', up);
    return { added: lines.length };
  },
  async addTopicBankItem({ topic, tips }) {
    const id = newKey('shared/topicBank');
    await fbSet('shared/topicBank/' + id, { topic: topic || '', tips: tips || '' });
    return { id, topic: topic || '', tips: tips || '' };
  },
  async updateTopicBankItem({ id, topic, tips }) { await fbUpdate('shared/topicBank/' + id, { topic: topic || '', tips: tips || '' }); return { id, topic, tips }; },
  async deleteTopicBankItem({ id }) { await fbRemove('shared/topicBank/' + id); return { deleted: true, id }; },

  /* 오늘의 어휘·독해: 이미 만들어진 건 Firebase에서 바로, 없으면 GAS가 만든다 */
  async getDailyVocab({ date }) { return (await fbGet(P('daily/' + date + '/vocab'))) || gas('ensureDaily', { kind: 'vocab', date, year: Y() }, true); },
  async getDailyReading({ date }) { return (await fbGet(P('daily/' + date + '/reading'))) || gas('ensureDaily', { kind: 'reading', date, year: Y() }, true); },
  submitVocabQuiz: (p) => gas('submitQuiz', { kind: 'vocab', date: p.date, answers: p.answers }, true),
  submitReadingQuiz: (p) => gas('submitQuiz', { kind: 'reading', date: p.date, answers: p.answers }, true),
  regenerateDailyVocab: (p) => gas('regenerateDaily', { kind: 'vocab', date: p.date, year: Y() }, true),
  regenerateDailyReading: (p) => gas('regenerateDaily', { kind: 'reading', date: p.date, year: Y() }, true),
  async getVocabLogsForDate({ date }) {
    const m = (await fbGet(P('quizSummary/' + date + '/vocab'))) || {};
    return Object.keys(m).map((sid) => ({ userId: sid, score: Number(m[sid]) || 0 }));
  },
  async getReadingLogsForDate({ date }) {
    const m = (await fbGet(P('quizSummary/' + date + '/reading'))) || {};
    return Object.keys(m).map((sid) => ({ userId: sid, score: Number(m[sid]) || 0 }));
  },

  /* AI 피드백 */
  generateFeedback: (p) => gas('generateFeedback', p, true)
};

/** 예전 GAS doPost와 같은 입구 */
export async function runAction(action, payload) {
  const fn = A[action];
  if (!fn) throw new Error('알 수 없는 액션입니다.');
  return fn(payload || {});
}
export { toList };
