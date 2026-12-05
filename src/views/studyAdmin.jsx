/* 🆕 선생님: 어휘·독해 현황 + 수준(상·중·하) 관리 + 문해력 5영역 + 학년 설정
 * - 오늘의 어휘·독해는 수준별로 하나씩 (필요한 수준만 학생이 열 때 만들어짐 → 토큰 아낌)
 * - 수준은 채점할 때마다 자동 계산 (lib/level.js). 선생님이 고르면 그게 우선
 * - 학생 화면에는 수준을 보여 주지 않는다 */
import { useState, useEffect, useMemo } from 'react';
import { addDays } from '../lib/constants.js';
import { LEVELS, LEVEL_LABEL, LEVEL_STYLE, LITERACY_SKILLS, effLevel, skillStats } from '../lib/level.js';
import { Passage, SkillTag } from './study.jsx';

const pctOf = (ok, n) => (n ? Math.round((ok / n) * 100) : null);
const pctCls = (p) => (p == null ? 'text-gray-300' : p >= 80 ? 'text-blue-600' : p >= 50 ? 'text-gray-700' : 'text-amber-600');
const listOf = (v) => (Array.isArray(v) ? v : v ? Object.values(v) : []);

function LevelBadge({ lv }) {
  return <span className={`text-[11px] font-black px-2 py-0.5 rounded-full ${LEVEL_STYLE[lv] || 'bg-gray-100 text-gray-500'}`}>{LEVEL_LABEL[lv] || '-'}</span>;
}

function Preview({ kind, lv, content, onClose }) {
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white border-2 border-purple-200">
      <div className="flex items-center gap-2 mb-3">
        <p className="font-bold text-gray-800">{kind === 'vocab' ? '🔤 어휘' : '📖 독해'} 미리보기</p>
        <LevelBadge lv={lv} />
        {content && content.grade && <span className="text-xs text-gray-400 font-bold">{content.grade}학년 기준</span>}
        <button type="button" onClick={onClose} className="ml-auto text-sm font-bold text-gray-400 hover:text-gray-700">닫기 ✕</button>
      </div>
      {!content ? <p className="text-sm text-gray-400 font-bold animate-pulse">불러오는 중… (아직 안 만들어졌으면 지금 만들어요)</p> : kind === 'vocab' ? (
        <div className="space-y-3">
          {listOf(content.words).map((w, i) => (
            <div key={i} className="p-3 rounded-xl bg-gray-50 text-sm">
              <p className="font-bold">{i + 1}. {w.word} <span className="font-normal text-gray-500">— {w.meaning}</span></p>
              <p className="text-gray-500 italic">"{w.example}"</p>
              <p className="mt-1 font-bold text-gray-700">Q. {w.quiz && w.quiz.question}</p>
              <p className="text-green-700">정답: {w.quiz && listOf(w.quiz.options)[w.quiz.answerIndex]}</p>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-gray-50">
            <p className="font-bold text-gray-800 mb-2">{content.title}</p>
            <Passage content={content} />
            <p className="text-[11px] text-gray-400 mt-2">{String(content.passage || '').replace(/\s/g, '').length}자 · {listOf(content.paragraphs).length || '?'}문단</p>
          </div>
          <div className="space-y-3">
            {listOf(content.questions).map((q, i) => (
              <div key={i} className="p-3 rounded-xl bg-gray-50 text-sm">
                <SkillTag skill={q.skill} />
                <p className="font-bold text-gray-800">{i + 1}. {q.question}</p>
                <ol className="list-decimal ml-5 text-gray-600">{listOf(q.options).map((o, j) => <li key={j} className={j === q.answerIndex ? 'text-green-700 font-bold' : ''}>{o}</li>)}</ol>
                <p className="text-xs text-gray-500 mt-1 bg-white p-2 rounded-lg">💡 {q.explanation}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StudyAdmin({ callAPI, alertMsg, students, selectedDate }) {
  const [logs, setLogs] = useState({ vocab: [], reading: [] });
  const [made, setMade] = useState({ vocab: {}, reading: {} });
  const [levels, setLevels] = useState({});
  const [quiz, setQuiz] = useState({});
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);   // {kind, lv, content}
  const [range, setRange] = useState(30);

  const loadDay = () => {
    callAPI('getVocabLogsForDate', { date: selectedDate }).then((v) => v && setLogs((p) => ({ ...p, vocab: v })));
    callAPI('getReadingLogsForDate', { date: selectedDate }).then((v) => v && setLogs((p) => ({ ...p, reading: v })));
    callAPI('getDailyMade', { date: selectedDate }).then((v) => v && setMade(v));
  };
  useEffect(() => { loadDay(); setPreview(null); }, [selectedDate]);
  useEffect(() => {
    callAPI('getLevels').then((v) => v && setLevels(v));
    callAPI('getAllQuiz').then((v) => v && setQuiz(v));
  }, []);

  const since = addDays(selectedDate, -range);
  const rows = useMemo(() => students.map((s) => {
    const lv = levels[s.id] || {};
    return { s, lv, eff: effLevel(lv), skills: skillStats(quiz[s.id], since) };
  }), [students, levels, quiz, since]);
  const classSkill = useMemo(() => {
    const o = {}; LITERACY_SKILLS.forEach((k) => { o[k] = { ok: 0, n: 0 }; });
    rows.forEach((r) => LITERACY_SKILLS.forEach((k) => { o[k].ok += r.skills[k].ok; o[k].n += r.skills[k].n; }));
    return o;
  }, [rows]);
  const countBy = useMemo(() => { const c = { hi: 0, mid: 0, lo: 0 }; rows.forEach((r) => { c[r.eff] += 1; }); return c; }, [rows]);

  const openPreview = async (kind, lv) => {
    setPreview({ kind, lv, content: null });
    const c = await callAPI('getDailyFull', { kind, lv, date: selectedDate });
    if (c) { setPreview({ kind, lv, content: c }); setMade((m) => ({ ...m, [kind]: { ...m[kind], [lv]: true } })); } else setPreview(null);
  };
  const regen = async (kind) => {
    const done = logs[kind].length;
    const name = kind === 'vocab' ? '어휘' : '독해';
    if (!confirm(done > 0 ? `이미 ${done}명이 이 날 ${name}를 마쳤어요. 다시 만들면 그 학생들 결과 화면과 새 문제가 달라요. 그래도 상·중·하 모두 지우고 다시 만들까요?` : `이 날 ${name}(상·중·하 모두)를 지울까요? 학생이 열 때 새로 만들어져요.`)) return;
    setBusy(kind);
    const r = await callAPI(kind === 'vocab' ? 'regenerateDailyVocab' : 'regenerateDailyReading', { date: selectedDate });
    setBusy('');
    if (r) { alertMsg(`${name}를 지웠어요. 학생이 열면 수준별로 새로 만들어져요.`); setPreview(null); loadDay(); }
  };
  const setManual = async (sid, v) => {
    const r = await callAPI('setManualLevel', { userId: sid, level: v });
    if (r) setLevels((p) => ({ ...p, [sid]: { ...(p[sid] || {}), manual: v || undefined } }));
  };
  const recompute = async () => {
    setBusy('lv');
    const r = await callAPI('recomputeLevels', { userIds: students.map((s) => s.id) });
    setBusy('');
    if (r) { setLevels(r); alertMsg('최근 기록으로 자동 수준을 다시 계산했어요.'); }
  };

  const KindCard = ({ kind }) => {
    const L = logs[kind];
    const avg = L.length ? Math.round((L.reduce((a, l) => a + l.score, 0) / L.reduce((a, l) => a + (l.total || 1), 0)) * 100) : null;
    return (
      <div className="p-4 sm:p-5 rounded-3xl bg-gray-50 border border-gray-200">
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <h3 className="text-lg font-bold text-gray-800">{kind === 'vocab' ? '🔤 오늘의 어휘' : '📖 오늘의 독해'}</h3>
          <button type="button" disabled={busy === kind} onClick={() => regen(kind)} className={`ml-auto text-xs font-bold px-3 py-2 rounded-lg text-white ${busy === kind ? 'bg-gray-400' : 'bg-purple-500 hover:bg-purple-600'}`}>{busy === kind ? '지우는 중…' : '🔄 새로 만들기'}</button>
        </div>
        <div className="flex items-center gap-3 mb-3 p-3 bg-white rounded-xl border border-gray-100">
          <span className="text-2xl font-black text-blue-600">{L.length}</span>
          <span className="text-gray-400 font-bold">/ {students.length}명 완료</span>
          {avg != null && <span className="ml-auto text-sm font-bold text-gray-500">평균 정답률 {avg}%</span>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-gray-500">미리보기</span>
          {LEVELS.map((lv) => (
            <button key={lv} type="button" onClick={() => openPreview(kind, lv)} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-white border border-gray-200 hover:bg-gray-100 flex items-center gap-1">
              <LevelBadge lv={lv} /> {made[kind][lv] ? '✓ 만들어짐' : '아직'}
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="animate-fade-in space-y-6">
      <p className="text-sm font-bold text-gray-500">📅 {selectedDate} 기준이에요. 위 날짜 선택기로 다른 날도 볼 수 있어요.</p>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <KindCard kind="vocab" />
        <KindCard kind="reading" />
      </div>
      {preview && <Preview {...preview} onClose={() => setPreview(null)} />}

      <div>
        <div className="flex items-center gap-2 flex-wrap mb-2">
          <h3 className="text-lg font-bold text-gray-800">📊 학생별 수준 · 문해력</h3>
          <span className="text-xs font-bold text-gray-500">상 {countBy.hi} · 중 {countBy.mid} · 하 {countBy.lo}</span>
          <select value={range} onChange={(e) => setRange(Number(e.target.value))} className="ml-auto text-xs font-bold p-2 rounded-lg border border-gray-200 bg-white">
            {[14, 30, 60, 365].map((d) => <option key={d} value={d}>문해력: 최근 {d === 365 ? '1년' : d + '일'}</option>)}
          </select>
          <button type="button" disabled={busy === 'lv'} onClick={recompute} className="text-xs font-bold px-3 py-2 rounded-lg bg-white border border-gray-200 hover:bg-gray-100">{busy === 'lv' ? '계산 중…' : '⟳ 자동 수준 다시 계산'}</button>
        </div>
        <p className="text-xs text-gray-500 mb-3">자동 수준 = 최근 어휘·독해 10번 정답률 (85% 이상 <b>상</b>, 55% 미만 <b>하</b>, 기록 4번 전까지는 <b>중</b>). 칸에서 직접 고르면 그 수준으로 고정돼요. 학생 화면에는 수준이 보이지 않아요.</p>
        <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
          <table className="min-w-[760px] w-full text-sm border-separate border-spacing-0">
            <thead>
              <tr className="text-xs text-gray-500">
                <th className="sticky left-0 bg-white text-left p-2 border-b">이름</th>
                <th className="p-2 border-b text-left">수준</th>
                <th className="p-2 border-b">최근 정답률</th>
                <th className="p-2 border-b">오늘 어휘</th>
                <th className="p-2 border-b">오늘 독해</th>
                {LITERACY_SKILLS.map((k) => <th key={k} className="p-2 border-b whitespace-nowrap">{k}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ s, lv, eff, skills }) => {
                const v = logs.vocab.find((l) => l.userId === s.id), r = logs.reading.find((l) => l.userId === s.id);
                return (
                  <tr key={s.id} className="hover:bg-gray-50">
                    <td className="sticky left-0 bg-white p-2 border-b font-bold text-gray-700 whitespace-nowrap">{s.name}</td>
                    <td className="p-2 border-b whitespace-nowrap">
                      <LevelBadge lv={eff} />
                      <select value={lv.manual || ''} onChange={(e) => setManual(s.id, e.target.value)} className="ml-1 text-xs p-1 rounded border border-gray-200 bg-white">
                        <option value="">자동({LEVEL_LABEL[lv.auto || 'mid']})</option>
                        {LEVELS.map((x) => <option key={x} value={x}>{LEVEL_LABEL[x]} 고정</option>)}
                      </select>
                    </td>
                    <td className={`p-2 border-b text-center font-bold ${pctCls(lv.pct)}`}>{lv.pct == null ? '–' : lv.pct + '%'}<span className="text-[10px] text-gray-400 font-normal"> {lv.n ? `(${lv.n}회)` : ''}</span></td>
                    <td className="p-2 border-b text-center">{v ? <span>{v.score}/{v.total} {v.lv && <LevelBadge lv={v.lv} />}</span> : <span className="text-gray-300">–</span>}</td>
                    <td className="p-2 border-b text-center">{r ? <span>{r.score}/{r.total} {r.lv && <LevelBadge lv={r.lv} />}</span> : <span className="text-gray-300">–</span>}</td>
                    {LITERACY_SKILLS.map((k) => { const p = pctOf(skills[k].ok, skills[k].n); return <td key={k} className={`p-2 border-b text-center font-bold ${pctCls(p)}`} title={`${skills[k].ok}/${skills[k].n}`}>{p == null ? '–' : p + '%'}</td>; })}
                  </tr>
                );
              })}
              <tr className="bg-gray-50 font-bold">
                <td className="sticky left-0 bg-gray-50 p-2">반 전체</td>
                <td className="p-2" colSpan={4}></td>
                {LITERACY_SKILLS.map((k) => { const p = pctOf(classSkill[k].ok, classSkill[k].n); return <td key={k} className={`p-2 text-center ${pctCls(p)}`}>{p == null ? '–' : p + '%'}</td>; })}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-gray-400 mt-2">문해력 5영역은 새 독해(5문항)부터 모여요. 예전 3문항 기록은 영역 구분이 없어서 빠져요.</p>
      </div>
    </div>
  );
}

/* 학년 설정 (선생님 설정 탭) */
function GradeSetting({ callAPI, alertMsg }) {
  const [cfg, setCfg] = useState(null);
  useEffect(() => { callAPI('getConfig').then((c) => c && setCfg(c)); }, []);
  if (!cfg) return null;
  const save = async (g) => {
    const r = await callAPI('saveConfig', { grade: g });
    if (r) { setCfg(r); alertMsg(`${g}학년에 맞춰 만들게요!`); }
  };
  return (
    <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 mb-8">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="font-bold text-emerald-900">이 학년도 학생들은</span>
        <select value={cfg.grade} onChange={(e) => save(Number(e.target.value))} className="p-2 rounded-lg border-2 border-emerald-200 font-bold bg-white">
          {[1, 2, 3, 4, 5, 6].map((g) => <option key={g} value={g}>{g}학년</option>)}
        </select>
      </div>
      <p className="text-xs text-emerald-800 mt-2">오늘의 어휘·독해, AI 글 피드백, 글똥누기 주제 만들기가 이 학년 눈높이로 만들어져요. 이미 만들어진 오늘 자료는 그대로라서, 바로 바꾸려면 "어휘·독해 현황"에서 🔄 새로 만들기를 눌러 주세요.</p>
    </div>
  );
}

export { StudyAdmin, GradeSetting };
