/* 마음 쑥쑥 글쓰기 — 원본 index.html에서 옮김 */
import { useState, useEffect, useRef, useMemo } from 'react';
import { THEMES, WRITING_TYPES, MOOD_CATEGORIES, CATEGORY_STYLES, INTENSITY_LABELS, fmtDate, parseYMD, addDays, formatDateTime } from '../lib/constants.js';

// 🆕 선생님이 비밀번호를 초기화했을 때, 로그인 직후 반드시 거쳐야 하는 새 비밀번호 설정 화면
function ForcePasswordChange({ userId, callAPI, th, onDone }) {
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (pw1.trim().length < 4) return setError('비밀번호는 4자 이상으로 만들어줘.');
    if (pw1 !== pw2) return setError('두 비밀번호가 서로 달라. 다시 확인해줘.');
    if (pw1.trim() === '1234') return setError('기본 비밀번호(1234) 말고 새로운 비밀번호로 바꿔줘.');
    if (isSubmitting) return;
    setIsSubmitting(true);
    const res = await callAPI('changeStudentPassword', { userId, newPw: pw1.trim() });
    setIsSubmitting(false);
    if (res) onDone();
  };

  return (
    <div className={`max-w-md mx-auto mt-10 p-8 rounded-3xl shadow-xl ${th.card}`}>
      <h2 className="text-2xl font-bold mb-2">🔒 새 비밀번호를 만들어줘</h2>
      <p className="text-gray-500 mb-6">선생님이 비밀번호를 초기화했어. 계속하려면 새로운 비밀번호를 먼저 만들어야 해.</p>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <input type="password" placeholder="새 비밀번호" className={`p-4 rounded-xl border-2 ${th.border} focus:outline-none`} value={pw1} onChange={e => setPw1(e.target.value)} required />
        <input type="password" placeholder="새 비밀번호 확인" className={`p-4 rounded-xl border-2 ${th.border} focus:outline-none`} value={pw2} onChange={e => setPw2(e.target.value)} required />
        {error && <p className="text-sm text-red-500 font-bold bg-red-50 px-3 py-2 rounded-lg">{error}</p>}
        <button disabled={isSubmitting} type="submit" className={`mt-2 p-4 rounded-xl text-white font-bold text-lg shadow-md transition-colors ${isSubmitting ? 'bg-gray-400 cursor-not-allowed' : `${th.primary} ${th.primaryHover}`}`}>
          {isSubmitting ? '변경 중...' : '비밀번호 바꾸고 시작하기'}
        </button>
      </form>
    </div>
  );
}

function LoginView({ onAuth, th }) {
  const [isLogin, setIsLogin] = useState(true);
  const [isTeacher, setIsTeacher] = useState(false);
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    await onAuth(id, pw, isLogin, isTeacher, name);
    setIsSubmitting(false);
  };

  return (
    <div className={`max-w-md mx-auto mt-10 p-8 rounded-3xl shadow-xl ${th.card}`}>
      <div className="flex justify-center mb-8 gap-4">
        <button type="button" onClick={() => {setIsTeacher(false); setIsLogin(true);}} className={`pb-2 px-2 text-lg font-bold border-b-4 ${!isTeacher ? `${th.borderActive} ${th.accent}` : 'border-transparent text-gray-400'}`}>학생</button>
        <button type="button" onClick={() => {setIsTeacher(true); setIsLogin(true);}} className={`pb-2 px-2 text-lg font-bold border-b-4 ${isTeacher ? `${th.borderActive} ${th.accent}` : 'border-transparent text-gray-400'}`}>선생님</button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {!isTeacher && !isLogin && (
          <input type="text" placeholder="네 이름은 뭐야?" className={`p-4 rounded-xl border-2 ${th.border} focus:outline-none focus:ring-2 ${th.ringActive}`} value={name} onChange={e=>setName(e.target.value)} required />
        )}
        {!isTeacher && (
          <div className="relative">
            <span className={`absolute left-4 top-4 text-xl`}>👤</span>
            <input type="text" placeholder="아이디를 입력해줘" className={`w-full p-4 pl-12 rounded-xl border-2 ${th.border} focus:outline-none`} value={id} onChange={e=>setId(e.target.value)} required />
          </div>
        )}
        <div className="relative">
          <span className={`absolute left-4 top-4 text-xl`}>🔑</span>
          <input type="password" placeholder={isTeacher ? "선생님 비밀번호 (기본: 1234)" : "비밀번호"} className={`w-full p-4 pl-12 rounded-xl border-2 ${th.border} focus:outline-none`} value={pw} onChange={e=>setPw(e.target.value)} required />
        </div>
        <button disabled={isSubmitting} type="submit" className={`mt-4 p-4 rounded-xl text-white font-bold text-lg shadow-md transition-colors ${isSubmitting ? 'bg-gray-400 cursor-not-allowed' : `${th.primary} ${th.primaryHover}`}`}>
          {isSubmitting ? '잠시만요...' : (isTeacher ? '선생님 로그인' : (isLogin ? '로그인하기' : '가입하고 시작하기'))}
        </button>
      </form>

      {!isTeacher && (
        <p className="mt-6 text-center text-gray-500 font-medium">
          {isLogin ? "처음 왔니? " : "이미 가입했니? "}
          <button type="button" onClick={() => setIsLogin(!isLogin)} className={`font-bold underline ${th.accent}`}>{isLogin ? '회원가입하기' : '로그인하기'}</button>
        </p>
      )}
    </div>
  );
}

export { ForcePasswordChange, LoginView };
