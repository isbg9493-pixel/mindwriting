/* 마음 쑥쑥 글쓰기 — 원본 index.html에서 옮김 */
import { useState, useEffect, useRef, useMemo } from 'react';
import { THEMES, WRITING_TYPES, MOOD_CATEGORIES, CATEGORY_STYLES, INTENSITY_LABELS, fmtDate, parseYMD, addDays, formatDateTime } from '../lib/constants.js';
import { MoodReplyBox } from './mood.jsx';

function StudentMenu({ userId, today, callAPI, alertMsg, onSelect, onViewWriting, onBrowsePast, onOpenVocab, onOpenReading, th, moodComment, moodCommentSeen, moodStudentReply, moodCommentAt, onMoodCommentSeen, onMoodReplySaved, onNotifications, onOpenMoodComment, onOpenMoodDetail, onOpenSurvey, onOpenWall }) {
  const [openSurveys, setOpenSurveys] = useState([]);
  useEffect(() => { callAPI('getMyOpenSurveys', { userId }).then(res => { if (res) setOpenSurveys(res); }); }, []);
  const [pastMoodComments, setPastMoodComments] = useState([]);
  useEffect(() => { callAPI('getMyMoodComments', { userId }).then(res => { if (res) setPastMoodComments(res.filter(m => m.date !== today)); }); }, []);
  const [myWritings, setMyWritings] = useState([]);
  /* 🆕 담벼락: 내 공개 글에 친구가 단 댓글 → 알림 */
  const [wallNotis, setWallNotis] = useState([]);
  useEffect(() => {
    Promise.all([callAPI('getWall'), callAPI('getWallSeen')]).then(([posts, seen]) => {
      const out = [];
      (posts || []).filter(p => p.sid === userId).forEach(p => (p.comments || []).filter(c => c.sid !== userId).forEach(c => out.push({ ...c, wid: p.id, seen: !!seen && String(c.at) <= String(seen) })));
      setWallNotis(out);
    });
  }, []);
  const totalTypesCount = Object.keys(WRITING_TYPES).length;
  const [vocabDone, setVocabDone] = useState(false);
  const [readingDone, setReadingDone] = useState(false);
  const notifiedRef = useRef(false);
  const seenMarkedRef = useRef(false);
  
  useEffect(() => {
    callAPI('getStudentWritings', { userId }).then(res => {
      if (res) {
        setMyWritings(res);
        if (!notifiedRef.current) {
          const unreadWritings = res.filter(w => w.teacherComment && w.teacherComment.trim() && !w.commentSeen);
          const unreadMood = !!(moodComment && moodComment.trim() && !moodCommentSeen);

          if (unreadWritings.length > 0 || unreadMood) {
            const parts = [];
            if (unreadMood) parts.push('오늘 감정');
            if (unreadWritings.length === 1) {
              parts.push(`[${WRITING_TYPES[unreadWritings[0].type]?.title || '글'}]`);
            } else if (unreadWritings.length > 1) {
              parts.push(`글 ${unreadWritings.length}개`);
            }
            const msg = `💌 선생님이 ${parts.join(', ')}에 댓글을 남겼어!`;

            let clickHandler = null;
            if (unreadWritings.length === 1 && !unreadMood) {
              const target = unreadWritings[0];
              clickHandler = () => onViewWriting(target);
            } else if (unreadWritings.length >= 1) {
              clickHandler = () => onBrowsePast();
            }

            alertMsg(msg, clickHandler);
          }
          notifiedRef.current = true;
        }
      }
    });
    callAPI('getVocabStatus', { userId, date: today }).then(res => {
      if (res) setVocabDone(!!res.completed);
    });
    callAPI('getReadingStatus', { userId, date: today }).then(res => {
      if (res) setReadingDone(!!res.completed);
    });
  }, []);

  useEffect(() => {
    if (moodComment && moodComment.trim() && !moodCommentSeen && !seenMarkedRef.current) {
      seenMarkedRef.current = true;
      callAPI('markMoodCommentSeen', { userId, date: today }).then(() => onMoodCommentSeen && onMoodCommentSeen());
    }
  }, [moodComment, moodCommentSeen]);

  // 🆕 우측 상단 알림 패널용 목록 계산 (선생님 댓글 모아보기)
  useEffect(() => {
    if (!onNotifications) return;
    const items = [];
    if (moodComment && moodComment.trim()) {
      items.push({
        key: 'mood-' + today,
        label: '💌 오늘 감정 댓글',
        preview: moodComment,
        at: formatDateTime(moodCommentAt) || today,
        seen: moodCommentSeen,
        sortKey: moodCommentAt || today,
        onClick: () => onOpenMoodComment && onOpenMoodComment()
      });
    }
    /* 🆕 지난 감정 댓글도 알림 내역에 남긴다 (지워야 사라짐) */
    pastMoodComments.forEach(m => {
      items.push({
        key: 'mood-' + m.date,
        label: '💌 ' + m.date.slice(5).replace('-', '/') + ' 감정 댓글',
        preview: m.comment,
        at: formatDateTime(m.commentAt) || m.date,
        seen: m.commentSeen,
        sortKey: m.commentAt || m.date,
        onClick: () => onOpenMoodDetail && onOpenMoodDetail(m.date)
      });
    });
    myWritings.filter(w => w.teacherComment && w.teacherComment.trim()).forEach(w => {
      items.push({
        key: 'writing-' + w.id,
        label: `💬 [${WRITING_TYPES[w.type]?.title || '글'}] 댓글`,
        preview: w.teacherComment,
        at: formatDateTime(w.commentAt) || w.date,
        seen: w.commentSeen,
        sortKey: w.commentAt || w.date,
        onClick: () => onViewWriting(w)
      });
    });
    wallNotis.forEach(c => {
      items.push({
        key: 'wall-' + c.id,
        label: `🧱 담벼락 댓글 · ${c.name}`,
        preview: c.text,
        at: formatDateTime(c.at),
        seen: c.seen,
        sortKey: c.at || '',
        onClick: () => onOpenWall && onOpenWall(c.wid)
      });
    });
    items.sort((a, b) => (b.sortKey || '').localeCompare(a.sortKey || ''));
    onNotifications(items.slice(0, 60));
  }, [myWritings, moodComment, moodCommentSeen, moodStudentReply, pastMoodComments, wallNotis]);

  const todayMap = useMemo(() => {
    const map = {};
    myWritings.filter(w => w.date === today).forEach(w => { map[w.type] = w; });
    return map;
  }, [myWritings, today]);

  const doneCount = Object.keys(todayMap).length;
  const isAllDone = doneCount >= totalTypesCount;

  return (
    <div className="mt-4 animate-fade-in">
      {moodComment && moodComment.trim().length > 0 && (
        <div id="mood-comment-card" className="p-6 rounded-3xl shadow-md mb-6 bg-indigo-50 border-2 border-indigo-200 animate-fade-in-up transition-shadow">
          <p className="text-sm font-bold text-indigo-500 mb-1">💌 선생님이 네 마음에 댓글을 남겼어!</p>
          <p className="text-lg font-bold text-indigo-900 whitespace-pre-wrap">{moodComment}</p>
          <MoodReplyBox
            userId={userId}
            date={today}
            initialReply={moodStudentReply}
            callAPI={callAPI}
            onSaved={(reply) => onMoodReplySaved && onMoodReplySaved(reply)}
          />
        </div>
      )}

      {openSurveys.map(sv => (
        <button key={sv.month} type="button" onClick={() => onOpenSurvey && onOpenSurvey(sv)} className="w-full text-left p-6 rounded-3xl shadow-md mb-6 bg-white border-2 border-indigo-300 hover:-translate-y-1 hover:shadow-xl transition-all flex items-center gap-4">
          <span className="text-4xl">📋</span>
          <span className="flex-1">
            <span className="block text-xl font-bold">{Number(sv.month.split('-')[1])}월 {sv.title || '학급살이 되돌아보기'}</span>
            <span className="block text-sm font-bold text-indigo-500">이번 달을 돌아보는 설문이 열렸어! 눌러서 시작해 줘 →</span>
          </span>
        </button>
      ))}

      <button type="button" onClick={() => onOpenWall && onOpenWall(null)} className="w-full text-left p-5 rounded-3xl shadow-md mb-6 bg-white border-2 border-emerald-200 hover:-translate-y-1 hover:shadow-xl transition-all flex items-center gap-4">
        <span className="text-4xl">🧱</span>
        <span className="flex-1">
          <span className="block text-xl font-bold">우리 반 담벼락</span>
          <span className="block text-sm font-bold text-emerald-600">친구들이 공개한 글을 읽고 따뜻한 댓글을 달아 봐 →</span>
        </span>
        {wallNotis.some(c => !c.seen) && <span className="text-xs font-bold bg-red-500 text-white px-2 py-1 rounded-full">새 댓글</span>}
      </button>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <button
          type="button"
          onClick={onOpenVocab}
          className={`p-6 rounded-3xl shadow-md text-left transition-all hover:-translate-y-1 hover:shadow-xl ${vocabDone ? 'bg-gray-50 border border-gray-200' : th.card}`}
        >
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-3 text-3xl shadow-inner ${vocabDone ? 'bg-gray-300' : th.primary}`}>
            {vocabDone ? '✅' : '🔤'}
          </div>
          <h3 className="text-xl font-bold mb-1">오늘의 어휘</h3>
          <p className={`text-sm font-bold ${vocabDone ? 'text-blue-600' : 'text-gray-500'}`}>
            {vocabDone ? '완료! 눌러서 결과 다시 보기' : '새 단어 5개를 배우고 퀴즈를 풀어봐'}
          </p>
        </button>
        <button
          type="button"
          onClick={onOpenReading}
          className={`p-6 rounded-3xl shadow-md text-left transition-all hover:-translate-y-1 hover:shadow-xl ${readingDone ? 'bg-gray-50 border border-gray-200' : th.card}`}
        >
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-3 text-3xl shadow-inner ${readingDone ? 'bg-gray-300' : th.primary}`}>
            {readingDone ? '✅' : '📖'}
          </div>
          <h3 className="text-xl font-bold mb-1">오늘의 독해</h3>
          <p className={`text-sm font-bold ${readingDone ? 'text-blue-600' : 'text-gray-500'}`}>
            {readingDone ? '완료! 눌러서 결과 다시 보기' : '글을 읽고 문해력 문제를 풀어봐'}
          </p>
        </button>
      </div>

      <div className={`p-6 rounded-3xl shadow-md mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white bg-opacity-60 backdrop-blur-md`}>
        <div>
          <h2 className="text-2xl font-bold">어떤 글을 써볼까?</h2>
          <p className="text-gray-600 mt-1">원하는 종류의 글을 하루에 한 번씩 쓸 수 있어! 이미 쓴 글은 눌러서 다시 볼 수 있어.</p>
          {isAllDone && <p className="text-sm font-bold text-blue-600 mt-2">오늘 쓸 수 있는 모든 글쓰기를 완료했어! 정말 대단해! 🏆</p>}
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBrowsePast} className="px-4 py-2 rounded-xl bg-white border border-gray-200 shadow-sm font-bold text-sm text-gray-600 hover:bg-gray-50 flex items-center gap-1 whitespace-nowrap">
            📂 지난 글 모아보기
          </button>
          <div className={`w-16 h-16 flex-shrink-0 rounded-full flex items-center justify-center text-2xl font-bold text-white shadow-lg ${isAllDone ? 'bg-gray-400' : th.primary}`}>
            {doneCount}/{totalTypesCount}
          </div>
        </div>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Object.values(WRITING_TYPES).map(type => {
          const doneWriting = todayMap[type.id];
          const isThisTypeDone = !!doneWriting;
          const hasComment = isThisTypeDone && doneWriting.teacherComment && doneWriting.teacherComment.trim().length > 0;
          
          return (
            <button
              key={type.id}
              onClick={() => isThisTypeDone ? onViewWriting(doneWriting) : onSelect(type.id)}
              className={`p-6 rounded-3xl shadow-md text-left transition-all ${isThisTypeDone ? 'bg-gray-50 hover:bg-gray-100 cursor-pointer border border-gray-200' : `${th.card} hover:-translate-y-1 hover:shadow-xl cursor-pointer`}`}
            >
              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-4 text-3xl shadow-inner ${isThisTypeDone ? 'bg-gray-300' : th.primary}`}>
                {isThisTypeDone ? '✅' : type.icon}
              </div>
              <h3 className="text-xl font-bold mb-2 pointer-events-none flex items-center gap-2">
                {type.title}
                {hasComment && <span className="text-xs font-bold bg-indigo-100 text-indigo-600 px-2 py-0.5 rounded-full">💬 댓글있음</span>}
              </h3>
              {isThisTypeDone ? <p className="text-sm text-blue-600 font-bold pointer-events-none">✅ 제출 완료! 눌러서 다시 보기</p> : <p className="text-sm text-gray-500 line-clamp-2 pointer-events-none">{type.tip}</p>}
            </button>
          )
        })}
      </div>
    </div>
  );
}

export { StudentMenu };
