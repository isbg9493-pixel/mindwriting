/* 마음 쑥쑥 글쓰기 — 원본 index.html에서 옮김 */
import { useState, useEffect, useRef, useMemo } from 'react';
import { THEMES, WRITING_TYPES, MOOD_CATEGORIES, CATEGORY_STYLES, INTENSITY_LABELS, fmtDate, parseYMD, addDays, formatDateTime } from '../lib/constants.js';
import { DateSelector } from '../components/common.jsx';

function WritingArea({ type, userId, today, teacherSettings, callAPI, onComplete, onBack, th }) {
  const writingInfo = WRITING_TYPES[type];
  const [step, setStep] = useState(writingInfo.structure ? 'outline' : 'draft'); 
  const [outlineData, setOutlineData] = useState({}); // 🆕 structure id -> 짧은 개요 메모
  const [scaffoldData, setScaffoldData] = useState({});
  const [connectors, setConnectors] = useState({}); // 🆕 gapIndex -> 선택된 이음말
  const [checkedItems, setCheckedItems] = useState({}); // 🆕 checklist 인덱스 -> boolean
  const [draftText, setDraftText] = useState('');
  const [currentText, setCurrentText] = useState('');
  const [feedback, setFeedback] = useState(null);
  
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isGeulttong = type === 'geulttong';
  const isRevised = feedback !== null && currentText.trim() !== draftText.trim() && currentText.trim().length > 0;
  const checklist = writingInfo.checklist || [];
  const allChecked = checklist.length === 0 || checklist.every((_, idx) => checkedItems[idx]);

  const handleGoToScaffold = () => {
    const filledCount = writingInfo.structure.filter(s => (outlineData[s.id] || '').trim().length > 0).length;
    if (filledCount < writingInfo.structure.length) return alert("빈칸마다 짧게라도 한 줄씩 적어볼까?");
    setStep('scaffold');
  };

  const handleGoToPolish = () => {
    const totalLen = writingInfo.structure.reduce((sum, s) => sum + (scaffoldData[s.id] || '').trim().length, 0);
    if (totalLen < 10) return alert("빈칸을 조금 더 성의 있게 채워볼까요?");
    setStep('polish');
  };

  const handleMergeToDraft = () => {
    let merged = '';
    writingInfo.structure.forEach((s, idx) => {
      const text = (scaffoldData[s.id] || '').trim();
      if (!text) return;
      if (merged) {
        const connector = connectors[idx - 1];
        merged += '\n\n' + (connector ? connector + ' ' : '');
      }
      merged += text;
    });
    if (merged.trim().length < 10) return alert("빈칸을 조금 더 성의 있게 채워볼까요?");
    setCurrentText(merged.trim());
    setStep('draft');
  };

  const handleGetFeedback = async () => {
    if (currentText.trim().length < 10) return alert("최소 10글자는 써보자!");
    if (isGenerating) return;
    
    setIsGenerating(true);
    setDraftText(currentText);
    
    const res = await callAPI('generateFeedback', { type, title: writingInfo.title, text: currentText });
    if (res) {
       setFeedback(res);
       setStep('revising');
    } else {
       setStep('draft');
    }
    setIsGenerating(false);
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    await onComplete({ userId, date: today, type, originalDraft: draftText, final: currentText, feedback, topic: isGeulttong ? teacherSettings.topic : '' });
    setIsSubmitting(false);
  };

  return (
    <div className="animate-fade-in-up max-w-5xl mx-auto">
      <button onClick={onBack} className="text-gray-500 font-bold mb-4 hover:underline flex items-center gap-1">← 뒤로 가기</button>
      <div className={`p-6 md:p-8 rounded-3xl shadow-xl ${th.card} mb-6 border-t-8 ${th.border}`}>
        <div className="flex items-center gap-3 mb-4">
          <div className={`p-3 rounded-xl text-3xl ${th.bgLight}`}>{writingInfo.icon}</div>
          <h2 className="text-3xl font-bold">{writingInfo.title}</h2>
          {step === 'outline' && <span className="ml-auto bg-yellow-100 text-yellow-800 text-sm font-bold px-3 py-1 rounded-full">📝 1단계: 개요 짜기</span>}
          {step === 'scaffold' && <span className="ml-auto bg-blue-100 text-blue-800 text-sm font-bold px-3 py-1 rounded-full">📑 2단계: 자세히 쓰기</span>}
          {step === 'polish' && <span className="ml-auto bg-teal-100 text-teal-800 text-sm font-bold px-3 py-1 rounded-full">🔍 3단계: 내 글 다듬기</span>}
          {step === 'draft' && <span className="ml-auto bg-purple-100 text-purple-800 text-sm font-bold px-3 py-1 rounded-full">✍️ 4단계: 줄글 다듬기</span>}
          {step === 'revising' && <span className="ml-auto bg-green-100 text-green-800 text-sm font-bold px-3 py-1 rounded-full">✨ 5단계: 최종 수정하기</span>}
        </div>

        <div className={`p-5 rounded-2xl bg-gray-50 border border-gray-100 mb-6 flex flex-col gap-3`}>
          <div className="flex gap-2 items-start">
             <div className="mt-1 text-xl">💡</div>
             <div>
               <p className="font-bold text-gray-800 mb-1">선생님의 글쓰기 꿀팁!</p>
               <p className="text-gray-600 text-sm leading-relaxed">{writingInfo.tip}</p>
             </div>
          </div>
          {isGeulttong && (
            <div className="mt-2 p-4 bg-yellow-50 rounded-xl border border-yellow-200 shadow-sm">
              <p className="text-xs text-yellow-800 font-bold mb-1">오늘의 주제</p>
              <p className="text-lg font-bold text-gray-900 mb-2 whitespace-pre-wrap">"{teacherSettings.topic}"</p>
              <p className="text-sm text-gray-700 whitespace-pre-wrap">💡 {teacherSettings.tips}</p>
            </div>
          )}
        </div>

        {step === 'outline' && (
          <div className="flex flex-col gap-6">
            <p className="font-bold text-gray-700">본격적으로 쓰기 전에, 각 부분에 들어갈 내용을 낱말이나 짧은 문장으로 미리 적어볼까?</p>
            {writingInfo.structure.map((item) => (
              <div key={item.id} className="flex flex-col gap-2">
                <label className={`font-bold ${th.accent}`}>{item.label}</label>
                <input
                  type="text"
                  className={`w-full p-3 rounded-xl border-2 ${th.border} focus:outline-none ${th.ringActive} focus:ring-4 focus:ring-opacity-30`}
                  placeholder={item.outlineHint || '짧게 낱말이나 한 문장으로 적어봐'}
                  value={outlineData[item.id] || ''}
                  onChange={(e) => setOutlineData({ ...outlineData, [item.id]: e.target.value })}
                />
              </div>
            ))}
            <div className="mt-4 flex justify-end">
              <button onClick={handleGoToScaffold} className={`px-8 py-4 rounded-xl text-white font-bold text-lg shadow-lg bg-gray-800 hover:bg-gray-900 transition-transform hover:scale-105`}>📝 다음: 자세히 쓰기</button>
            </div>
          </div>
        )}

        {step === 'scaffold' && (
          <div className="flex flex-col gap-6">
            <button type="button" onClick={() => setStep('outline')} className="text-sm font-bold text-gray-400 hover:underline self-start">← 개요 다시 쓰기</button>
            <p className="font-bold text-gray-700">이제 내가 적은 개요를 참고해서 자세히 풀어써볼까?</p>
            {writingInfo.structure.map((item) => (
              <div key={item.id} className="flex flex-col gap-2">
                <label className={`font-bold ${th.accent}`}>{item.label}</label>
                {outlineData[item.id] && outlineData[item.id].trim() && (
                  <p className="text-xs font-bold text-gray-400 bg-gray-50 px-3 py-2 rounded-lg">📝 내가 적은 개요: {outlineData[item.id]}</p>
                )}
                <textarea className={`w-full p-4 rounded-xl border-2 ${th.border} focus:outline-none ${th.ringActive} focus:ring-4 focus:ring-opacity-30 resize-none h-28`} placeholder={item.placeholder} value={scaffoldData[item.id] || ''} onChange={(e) => setScaffoldData({...scaffoldData, [item.id]: e.target.value})} />
              </div>
            ))}
            <div className="mt-4 flex justify-end">
              <button onClick={handleGoToPolish} className={`px-8 py-4 rounded-xl text-white font-bold text-lg shadow-lg bg-gray-800 hover:bg-gray-900 transition-transform hover:scale-105`}>🔍 다음: 내 글 다듬기</button>
            </div>
          </div>
        )}

        {step === 'polish' && (
          <div className="flex flex-col gap-6">
            <button type="button" onClick={() => setStep('scaffold')} className="text-sm font-bold text-gray-400 hover:underline self-start">← 빈칸 내용 다시 고치기</button>

            <div>
              <p className="font-bold text-gray-700 mb-3">📎 이음말을 골라서 문단을 자연스럽게 연결해봐 (선택)</p>
              <div className="space-y-4">
                {writingInfo.structure.map((item, idx) => (
                  <div key={item.id}>
                    <div className={`p-4 rounded-xl bg-gray-50 border border-gray-200 text-sm text-gray-700 whitespace-pre-wrap`}>
                      {(scaffoldData[item.id] || '').trim() || <span className="text-gray-400 italic">(빈칸)</span>}
                    </div>
                    {idx < writingInfo.structure.length - 1 && (
                      <div className="flex flex-wrap gap-2 my-3 pl-2">
                        {writingInfo.connectorOptions[idx].map(phrase => (
                          <button
                            key={phrase}
                            type="button"
                            onClick={() => setConnectors(prev => ({ ...prev, [idx]: prev[idx] === phrase ? '' : phrase }))}
                            className={`text-xs font-bold px-3 py-1.5 rounded-full border-2 transition-all ${connectors[idx] === phrase ? `${th.borderActive} ${th.bgLight} ${th.accent}` : 'border-gray-200 text-gray-500 hover:border-gray-300'}`}
                          >
                            {phrase}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-indigo-50 border border-indigo-100">
              <p className="font-bold text-indigo-900 mb-3">✅ 스스로 점검해보기</p>
              <div className="flex flex-col gap-2">
                {checklist.map((c, idx) => (
                  <label key={idx} className="flex items-center gap-2 cursor-pointer p-2 rounded-lg hover:bg-white transition-all">
                    <input
                      type="checkbox"
                      checked={!!checkedItems[idx]}
                      onChange={() => setCheckedItems(prev => ({ ...prev, [idx]: !prev[idx] }))}
                      className="w-4 h-4 flex-shrink-0"
                    />
                    <span className="text-sm text-indigo-900 font-medium">{c}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button disabled={!allChecked} onClick={handleMergeToDraft} className={`px-8 py-4 rounded-xl text-white font-bold text-lg shadow-lg transition-all ${!allChecked ? 'bg-gray-400 cursor-not-allowed' : 'bg-gray-800 hover:bg-gray-900 hover:scale-105'}`}>
                {!allChecked ? '체크리스트를 모두 확인해줘' : '📑 줄글로 합치기'}
              </button>
            </div>
          </div>
        )}

        {(step === 'draft' || step === 'revising') && (
          <div className="flex flex-col lg:flex-row gap-6">
            <div className="flex-1">
              <label className="block text-sm font-bold text-gray-700 mb-2">
                {step === 'revising' ? 'AI 편집장의 조언을 바탕으로 고쳐보자!' : (isGeulttong ? '여기에 자유롭게 생각을 펼쳐봐.' : '빈칸 내용을 자연스럽게 이어보자.')}
              </label>
              <textarea className={`w-full h-80 lg:h-96 p-5 rounded-2xl border-2 ${th.border} focus:outline-none ${th.ringActive} focus:ring-4 focus:ring-opacity-30 text-lg leading-relaxed resize-none`} placeholder="내용을 입력해 주세요..." value={currentText} onChange={e => setCurrentText(e.target.value)} />
            </div>
            {step === 'revising' && feedback && (
              <div className="flex-1 max-w-sm flex flex-col gap-3 p-5 rounded-2xl bg-indigo-50 border border-indigo-100 shadow-inner overflow-y-auto max-h-[28rem] lg:max-h-full">
                <h3 className="font-bold text-indigo-900 border-b border-indigo-200 pb-2">✨ AI 편집장의 꼼꼼 피드백</h3>
                <div className="p-3 rounded-xl bg-green-100 bg-opacity-50"><p className="text-xs font-bold text-green-700 mb-1">이런 점이 참 좋아!</p><p className="text-sm text-gray-800">{feedback.strengths}</p></div>
                <div className="p-3 rounded-xl bg-orange-100 bg-opacity-50"><p className="text-xs font-bold text-orange-700 mb-1">이 부분을 고쳐볼까?</p><p className="text-sm text-gray-800">{feedback.weaknesses}</p></div>
                <div className="p-3 rounded-xl bg-purple-100 bg-opacity-50"><p className="text-xs font-bold text-purple-700 mb-1">편집장의 호기심 질문!</p><p className="text-sm text-gray-800">{feedback.questions}</p></div>
                <div className="mt-auto pt-4 border-t border-indigo-200"><p className="text-xs font-bold text-indigo-800 mb-1">👉 수정 가이드라인</p><p className="text-sm text-indigo-900 bg-white p-3 rounded-xl shadow-sm">{feedback.guidelines}</p></div>
              </div>
            )}
          </div>
        )}
        
        {step === 'draft' && (
           <div className="mt-8 flex flex-col items-end gap-3">
             <button disabled={isGenerating} onClick={handleGetFeedback} className={`px-8 py-4 rounded-xl text-white font-bold text-lg shadow-lg flex items-center gap-2 transition-transform ${isGenerating ? 'bg-gray-400 cursor-not-allowed' : `hover:scale-105 ${th.primary}`}`}>
               {isGenerating ? 'AI가 읽고 있어요...' : '✨ AI 피드백 받기'}
             </button>
             <button disabled={isSubmitting} onClick={handleSubmit} className={`px-6 py-2 rounded-xl text-white font-bold text-sm shadow-md transition-all ${isSubmitting ? 'bg-gray-400 cursor-not-allowed' : 'bg-gray-400 hover:bg-gray-500'}`}>
               {isSubmitting ? '제출 중...' : '🏃 선생님께 바로 제출하기 (AI 생략)'}
             </button>
           </div>
        )}
        {step === 'revising' && (
           <div className="mt-8 flex flex-col items-end gap-2">
             {!isRevised && <p className="text-sm text-red-500 font-bold bg-red-50 px-3 py-1 rounded-lg">앗! 글을 조금이라도 수정해야 최종 제출이 가능해!</p>}
             <button disabled={!isRevised || isSubmitting} onClick={handleSubmit} className={`px-8 py-4 rounded-xl text-white font-bold text-lg shadow-lg transition-all ${(!isRevised || isSubmitting) ? 'bg-gray-400 cursor-not-allowed' : 'bg-green-500 hover:bg-green-600 hover:scale-105'}`}>
               {isSubmitting ? '제출 중...' : '✅ 최종 제출하기'}
             </button>
           </div>
        )}
      </div>
    </div>
  );
}

// 🆕 학생이 선생님의 글 댓글에 다는 답글
function WritingReplyBox({ writingId, initialReply, callAPI, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(initialReply || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setText(initialReply || '');
    setEditing(false);
  }, [writingId, initialReply]);

  const hasReply = (initialReply || '').trim().length > 0;

  const handleSave = async () => {
    if (saving || !text.trim()) return;
    setSaving(true);
    const res = await callAPI('saveWritingReply', { writingId, reply: text.trim() });
    setSaving(false);
    if (res) {
      setEditing(false);
      onSaved(text.trim());
    }
  };

  if (!editing) {
    return hasReply ? (
      <div className="mt-3 p-3 rounded-xl bg-white border border-indigo-200">
        <p className="text-xs font-bold text-indigo-400 mb-1">💬 내가 남긴 답글</p>
        <p className="text-sm text-gray-700 whitespace-pre-wrap">{initialReply}</p>
        <button type="button" onClick={() => setEditing(true)} className="text-xs font-bold text-indigo-400 hover:underline mt-1">수정</button>
      </div>
    ) : (
      <button type="button" onClick={() => setEditing(true)} className="mt-3 text-sm font-bold text-indigo-500 hover:underline">💬 답글 남기기</button>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <textarea
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="선생님께 하고 싶은 말을 적어봐"
        className="w-full p-3 text-sm rounded-xl border border-indigo-200 focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none h-16"
      />
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={() => { setEditing(false); setText(initialReply || ''); }} className="text-xs font-bold text-gray-400 px-2">취소</button>
        <button type="button" disabled={saving || !text.trim()} onClick={handleSave} className={`text-xs font-bold px-3 py-1 rounded-lg text-white ${(saving || !text.trim()) ? 'bg-gray-400' : 'bg-indigo-500 hover:bg-indigo-600'}`}>
          {saving ? '저장중...' : '답글 저장'}
        </button>
      </div>
    </div>
  );
}

function WritingDetailView({ writing, th, onBack, callAPI }) {
  const [commentSeenLocal, setCommentSeenLocal] = useState(writing ? writing.commentSeen : true);
  const [replyLocal, setReplyLocal] = useState(writing ? writing.studentReply : '');
  const seenMarkedRef = useRef(false);

  useEffect(() => {
    if (writing && writing.teacherComment && writing.teacherComment.trim() && !writing.commentSeen && !seenMarkedRef.current) {
      seenMarkedRef.current = true;
      callAPI('markWritingCommentSeen', { writingId: writing.id }).then(() => setCommentSeenLocal(true));
    }
  }, []);

  if (!writing) {
    return (
      <div className="max-w-3xl mx-auto mt-10 text-center">
        <p className="text-gray-400 font-bold">글을 찾을 수 없어요.</p>
        <button onClick={onBack} className="mt-4 text-gray-500 font-bold hover:underline">← 뒤로 가기</button>
      </div>
    );
  }
  const typeInfo = WRITING_TYPES[writing.type] || { icon: '📝', title: '기본 글쓰기' };
  const hasComment = writing.teacherComment && writing.teacherComment.trim().length > 0;

  return (
    <div className="animate-fade-in-up max-w-4xl mx-auto">
      <button onClick={onBack} className="text-gray-500 font-bold mb-4 hover:underline flex items-center gap-1">← 뒤로 가기</button>
      <div className={`p-6 md:p-8 rounded-3xl shadow-xl ${th.card} mb-6 border-t-8 ${th.border}`}>
        <div className="flex items-center gap-3 mb-2">
          <div className={`p-3 rounded-xl text-3xl ${th.bgLight}`}>{typeInfo.icon}</div>
          <div>
            <h2 className="text-3xl font-bold">{typeInfo.title}</h2>
            <p className="text-sm text-gray-400 font-bold">{writing.date} 제출 · 열람 전용 (수정 불가)</p>
          </div>
        </div>

        {writing.type === 'geulttong' && writing.topic && (
          <div className="mt-4 p-4 bg-yellow-50 rounded-xl border border-yellow-200">
            <p className="text-xs text-yellow-800 font-bold mb-1">작성 당시 주제</p>
            <p className="text-base font-bold text-gray-900 whitespace-pre-wrap">{writing.topic}</p>
          </div>
        )}

        {hasComment && (
          <div className="mt-6 p-5 rounded-2xl bg-indigo-50 border-2 border-indigo-200 animate-fade-in-up">
            <p className="text-sm font-bold text-indigo-500 mb-1">💌 선생님이 이 글에 댓글을 남겼어!</p>
            <p className="text-lg font-bold text-indigo-900 whitespace-pre-wrap">{writing.teacherComment}</p>
            <WritingReplyBox
              writingId={writing.id}
              initialReply={replyLocal}
              callAPI={callAPI}
              onSaved={(reply) => setReplyLocal(reply)}
            />
          </div>
        )}

        {writing.feedback && (
          <div className="mt-6 p-5 rounded-2xl bg-purple-50 border border-purple-100">
            <h3 className="font-bold text-purple-900 mb-3">✨ AI 편집장의 피드백</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-white p-3 rounded-xl"><p className="text-xs font-bold text-green-700 mb-1">좋았던 점</p><p className="text-sm text-gray-800">{writing.feedback.strengths}</p></div>
              <div className="bg-white p-3 rounded-xl"><p className="text-xs font-bold text-orange-700 mb-1">아쉬운 점</p><p className="text-sm text-gray-800">{writing.feedback.weaknesses}</p></div>
            </div>
          </div>
        )}

        <div className="mt-6 grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div>
            <p className="text-sm font-bold text-gray-500 mb-2">📑 처음 쓴 초안</p>
            <div className="text-sm text-gray-600 bg-gray-50 p-5 rounded-2xl whitespace-pre-wrap border border-gray-200 leading-relaxed min-h-[8rem]">{writing.originalDraft || '내용 없음'}</div>
          </div>
          <div>
            <p className="text-sm font-bold text-blue-700 mb-2">✅ 최종 제출본</p>
            <div className="text-sm text-gray-900 bg-blue-50 border border-blue-200 p-5 rounded-2xl whitespace-pre-wrap shadow-inner leading-relaxed min-h-[8rem]">{writing.final || '내용 없음'}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StudentWritingsBrowse({ userId, today, callAPI, th, onBack }) {
  const [myWritings, setMyWritings] = useState([]);
  const [selectedDate, setSelectedDate] = useState(today);
  const [viewingWriting, setViewingWriting] = useState(null);

  useEffect(() => {
    callAPI('getStudentWritings', { userId }).then(res => { if (res) setMyWritings(res); });
  }, []);

  const writingDates = useMemo(() => {
    const set = new Set();
    myWritings.forEach(w => { if (w?.date) set.add(w.date); });
    return set;
  }, [myWritings]);

  const dayWritings = myWritings.filter(w => w.date === selectedDate);

  if (viewingWriting) {
    return <WritingDetailView writing={viewingWriting} th={th} onBack={() => setViewingWriting(null)} callAPI={callAPI} />;
  }

  return (
    <div className="animate-fade-in max-w-4xl mx-auto">
      <button onClick={onBack} className="text-gray-500 font-bold mb-4 hover:underline flex items-center gap-1">← 메뉴로 돌아가기</button>
      <h2 className="text-2xl font-bold mb-4">📂 지난 글 모아보기</h2>

      <div className="mb-6">
        <DateSelector selectedDate={selectedDate} onSelectDate={setSelectedDate} writingDates={writingDates} th={th} />
      </div>

      {dayWritings.length === 0 ? (
        <div className="bg-white rounded-3xl shadow-md p-10 text-center text-gray-400 font-bold">
          {selectedDate}에는 작성한 글이 없어요.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {dayWritings.map(w => {
            const typeInfo = WRITING_TYPES[w.type] || { icon: '📝', title: '기본 글쓰기' };
            const hasComment = w.teacherComment && w.teacherComment.trim().length > 0;
            return (
              <button key={w.id} onClick={() => setViewingWriting(w)} className="p-5 rounded-2xl bg-white shadow-md border border-gray-100 text-left hover:-translate-y-1 hover:shadow-lg transition-all">
                <div className="flex items-center justify-between mb-2">
                  <span className={`text-sm font-bold text-white px-3 py-1 rounded-full ${th.primary}`}>{typeInfo.icon} {typeInfo.title}</span>
                  {hasComment && <span className="text-xs font-bold bg-indigo-100 text-indigo-600 px-2 py-1 rounded-full">💬 댓글있음</span>}
                </div>
                <p className="text-sm text-gray-500 line-clamp-2">{w.final || w.originalDraft || '내용 없음'}</p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export { WritingArea, WritingReplyBox, WritingDetailView, StudentWritingsBrowse };
