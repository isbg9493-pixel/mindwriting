# 마음 쑥쑥 글쓰기 — 프로젝트 규칙집

초등 학급용 감정 기록·글쓰기·어휘·독해 앱 (학년은 학년도마다 설정, 2026은 5학년). 학생은 아이패드, 선생님은 노트북.
원본: GAS + 시트 + 브라우저 Babel React (2026-11) → 2026-12 Firebase + 빌드형 React로 이식.
**학년도별로 데이터가 쌓인다** (2026학년도, 2027학년도 …).

## 1. 역할 분담

| 누가 | 하는 일 |
|---|---|
| 화면 (`src/`, GitHub Pages) | 감정·글·댓글·답글·설정·주제뱅크를 **Firebase와 직접** 주고받음 |
| GAS (`gas/Code.gs`) | **비밀이 필요한 일만**: 로그인 문지기(커스텀 토큰), Gemini, 오늘의 어휘·독해 생성, 퀴즈 채점, 비밀번호·계정 관리, 시트 이사 |
| Firebase 보안 규칙 (`database.rules.json`) | 학생은 자기 것만, 선생님은 전체. 정답·비밀번호는 `private/`(아무도 못 읽음, GAS만 접근) |

## 2. 파일 역할

| 파일 | 역할 |
|---|---|
| `src/lib/api.js` | 예전 GAS `doPost`의 자리. `callAPI('액션', payload)` → Firebase 또는 GAS. **돌려주는 모양은 원본 GAS와 같게 유지** |
| `src/lib/firebase.js` | Firebase SDK를 부르는 유일한 파일 |
| `src/lib/constants.js` | 글 종류·감정·테마 (원본 그대로) |
| `src/App.jsx` | 화면 흐름, 로그인 유지, 학년도 선택 |
| `src/views/*.jsx` | 화면 (원본 컴포넌트 그대로 옮김). teacher.jsx에 `YearManager` 추가 |
| `src/views/teacherBoards.jsx` | 선생님 '😊 마음'(`MoodBoard`)·'📝 글 모아보기'(`WritingBoard`) 화면 + 가운데 뜨는 창 `Drawer`(body 로 portal) |
| `docs/config.js` | Firebase 설정값 + GAS 주소 (비밀 아님) |
| `docs/assets/app.js, app.css` | **빌드 결과물** — 직접 고치지 말 것. `./build.sh`로 만든다 |
| `gas/Code.gs` | GAS 서버 전체. 편집기에 붙여 넣어 배포 |
| `database.rules.json` | 보안 규칙 원본. 바뀌면 콘솔 규칙 탭에 붙여 넣기 |

## 3. 데이터 구조 (Realtime Database)

```
meta/currentYear                 학생이 로그인하는 학년도 ("2027")
meta/years/{y}                   {label, createdAt}
shared/topicBank/{id}            {topic, tips}         모든 학년도 공용 (손으로 넣은 주제)
shared/topicArchive/{id}         {topic, tips, questions[], starters[], words[], source:'db'|'ai', dbNo, dbTopic, keyword, createdAt, useCount, lastUsed}  AI로 만든 글똥누기 주제 보관함 (공용)
years/{y}/students/{sid}         {name, loginId, mustChange}
years/{y}/settings               {topic, tips, questions[], starters[], words[], archiveId}   글똥누기 오늘의 주제 (+비계)
years/{y}/moodIdx/{sid}/{date} = true                   감정을 남긴 날짜 목록 (학생 알림 내역에서 지난 감정 댓글 찾기)
years/{y}/notiHidden/{sid|teacher}/{알림키} = true       지운 알림 (지워야 안 보임)
years/{y}/roster/{sid}           {name}                친구 고르기용 명단 (같은 학년도 학생 읽기, 아이디 없음)
years/{y}/survey/{YYYY-MM}       {title, intro, self[], blocks[], open, openedAt, closedAt}  그 달 학급살이 설문 (열 때 문항 복사)
years/{y}/surveyRes/{월}/{sid}   {at, self[], q1_1[], q1_2, …}   응답 — 선생님만 읽음, 학생은 열려 있을 때 한 번만 씀
years/{y}/surveyDone/{월}/{sid} = true                  냈는지 표시 (학생 자기 것 읽기)
shared/surveyTemplate            {title, intro, self[]}  설문 문항 고치기 저장본
years/{y}/moods/{date}/{sid}     {category, emotion, intensity, reason, at, comment, commentSeen, commentAt, studentReply, replySeen, replyAt}
years/{y}/writings/{sid}/{wid}   {date, type, originalDraft, final, feedback{}, topic, at, teacherComment, commentSeen, commentAt, studentReply, replySeen, replyAt,
                                  rev{text, at, n}(🌱 댓글 받고 다시 쓴 가장 새 원고 — final 은 그대로), revSeen(false = 선생님이 아직 안 봄)}
years/{y}/writeIdx/{sid}/{date}/{type} = wid           "하루에 종류별 한 편" 잠금
years/{y}/daily/{date}/lv/{lo|mid|hi}/{vocab|reading}  🆕 수준별 학생용 (정답 없음). 예전 자료는 daily/{date}/{kind}
years/{y}/config                {grade(1~6, 기본 5), wallOff, commentsOff, mklHub, forceStudy(false 면 어휘·독해 강제 끔, 없으면 켜짐), todayType(오늘의 글 종류, '' = 없음)}   학년·담벼락·MKL·오늘 할 일 (학생 읽기)
shared/commentPresets/{mood|writing}  [자주 쓰는 댓글 문구 ≤12개]  선생님이 등록한 단추 (모든 학년도 공용)
years/{y}/mkl/{sid}              {hub:'s07'}  이 학생이 연결한 체크보드 번호 — 학생이 한 번만 씀, 선생님이 풀기
years/{y}/levels/{sid}           {auto, manual, pct, n, at}   수준 lo/mid/hi — 학생은 자기 것만 읽기, 화면엔 절대 안 보임
years/{y}/wall/{wid}             {sid, name, type, date, final, topic, at}   공개한 글 복사본 (규칙이 원본 final·type·이름과 같은지 확인)
years/{y}/wallComments/{wid}/{cid} {sid('teacher'=선생님), name, text(≤300), at}  학생은 쓰기·자기 것 지우기만, 수정 불가
years/{y}/wallSeen/{sid|teacher}  마지막으로 담벼락 본 때 (새 댓글 알림)
years/{y}/quiz/{sid}/{date}/{kind}                      채점 결과 (GAS만 씀)
years/{y}/quizSummary/{date}/{kind}/{sid} = {score,total,lv,summary?}  교사 현황판용 (예전 것은 점수 숫자). summary = 독해 한 문장 요약(채점 안 함)
private/users/{y}/{sid}          {id, pw(SHA-256), salt, name, mustChangePassword}
private/daily/{y}/{date}/lv/{lv}/{kind}  정답 포함 원본 (예전: private/daily/{y}/{date}/{kind}). 어휘는 words[5] + review[≤2](복습 문제)
private/vocabLog/{y}/{lv}/{date}  {words:[{word, meaning, example}]}  어휘 기록장 — 지난 낱말 피하기·복습 고르기 (GAS만)
private/readingLog/{y}/{date}/{lv} {title, topic}  독해 기록장 — 최근 30일 지문의 제목·소재를 피해서 새로 만든다 (GAS만)
```
- `sid` = 로그인 아이디를 Firebase 키로 바꾼 것 (`fbKey`: `. # $ [ ] / %` → `%XX`). api.js와 Code.gs의 함수가 **같아야 한다**.
- 입장권(커스텀 토큰) uid: 학생 `s_{y}_{sid}`, 선생님 `teacher`. 토큰 claims: `{role, y, sid}` → 보안 규칙이 이걸로 판단.

## 4. 상태 흐름 (학생)
로그인 → (비번 초기화됐으면 새 비번) → 오늘 감정 없으면 감정 체크 → **[강제 켜짐]** 어휘 미완료면 어휘 → 독해 미완료면 독해 → 메뉴 → 글쓰기
- 🔒 **어휘·독해 강제**는 선생님 설정 → 📋 오늘 할 일에서 켜고 끈다(`config/forceStudy`, 기본 켜짐 — 아이들이 안 해서 일부러 강제한 것). 끄면 감정만 하고 바로 메뉴.
- 📋 **오늘 할 일**(메뉴 맨 위, 2026-12-11): 마음·어휘·독해·글 네 칸(`[data-todo]`), 안 한 칸을 누르면 그리로. 강제를 꺼도 안 한 것이 보인다.
- ✍️ **오늘의 글**(`config/todayType`): 선생님이 정하면 메뉴에 그 종류가 크게(`#today-writing`), 나머지 종류는 작게. 오늘 할 일의 '글' 칸도 그 종류 기준.
- 글쓰기(2026-12 개편, `src/views/writingArea.jsx`): 생각 꺼내기 → 문단 쓰기(한 장에 이어서) → 중심 문장 찾기 → 한 편으로 모으기 → AI 피드백 → 고쳐서 제출. 글똥누기는 바로 쓰기.
- 글은 종류별 하루 한 편. 쓰던 글은 기기에 자동 저장(`ms_draft_…`). 안내는 화면 안 글로(`warn`) — 브라우저 `alert()` 는 쓰지 않는다.
- **최소 분량**(`lib/diff.js` `MIN_RULE`): 글똥누기 30글자(빈칸 빼고), 나머지 5문장. 모자라면 피드백·제출 모두 막고 몇 개 남았는지 알려 준다(빈 글·한 줄로 MKL 받기 막기).
- **피드백 뒤 고쳐 쓰기**(`reviseMsg`): 띄어쓰기·줄바꿈만 바꾼 건 안 됨. AI가 짚은 문장(sentenceTip.quote)이 초안에 있었으면 그 문장이 바뀌어야 하고, 아니면 문장 하나 이상이 바뀌어야 제출.
- 🌱 **다시 쓰기**(2026-12-11, `views/writing.jsx` `RewriteBox`): 선생님 댓글을 받은 글은 글 보기에서 [다시 쓰기] → `rev{text,at,n}` 저장(처음 낸 `final` 은 그대로, 여러 번 가능·가장 새 것만 남김, 쓰던 건 `ms_rev_{wid}`).
  달라진 문장은 `ChangeView`(writingKit)가 색칠 — 학생 글 보기·선생님 글 카드 공용. 담벼락에 공개한 글이면 담벼락 글도 새 원고로(내렸다 다시 올림). 선생님: 카드·명단에 🌱, 알림 '다시 쓴 글', 열면 `revSeen`.
- 🗂️ **내 글 서랍**(예전 '지난 글 모아보기', `GrowthPanel`): 쓴 글 수·쓴 날·다시 쓴 글, 종류별 편수, 최근 12편 문장 수 막대, 내 마음 달력(최근 28번). **남과 견주는 숫자는 넣지 않는다.**

## 4-1. 글쓰기 비계 원칙 (`src/lib/scaffold.js`, `src/lib/sentence.js`)
목표: 문해력·문장력·구조에 맞게 쓰기. 문제였던 것: 분절적으로 씀, 예시를 정답처럼 따라 씀.
- 예시 대신 **생각 질문**. 모범 글은 "막히면 보기"로만, **다른 주제**로, 문장 역할(중심·뒷받침·이어주는 말) 색칠.
- 문단 = 중심 문장 + 뒷받침 문장, **목표 3문장**(`SENTENCE_GOAL`). 문장 점검은 **안내만**(막지 않음).
- 이어주는 말은 버튼으로 넣고 뒤 문장은 아이가 직접. 앞 문단 끝 문장을 보여 줘서 이어 쓰게 함.
- AI 피드백은 대신 고쳐 쓰지 않는다. `sentenceTip {quote, question}`으로 아이 문장 하나에 질문만.
- 피드백 화면은 **칭찬 1 · 고칠 문장 1 · 질문 1**만 펼쳐 둔다(아쉬운 점·방향은 '더 고쳐 보고 싶다면'에 접힘) — 5칸을 한꺼번에 주면 안 읽는다.
- 3단계는 점검표 체크가 아니라 **문단마다 중심 문장을 눌러 찾기**(다 찾아야 다음). 체크박스는 그냥 다 누르고 넘어갔다. 점검 질문은 읽을거리로만.
- '선생님의 꿀팁' 상자는 1단계(와 글똥누기)에서만 펼쳐 두고, 뒤 단계는 접어 둔다.

## 4-2. 글똥누기 주제 만들기 (`src/views/topicMaker.jsx`, GAS `generateTopic_`)
- 주제 DB = 선생님 구글 시트(기본 ID는 Code.gs `TOPIC_SHEET_DEFAULT`, 속성 `TOPIC_SHEET_ID`로 바꿈). 첫 탭, 머리글 '일기 주제'·'번호'.
- 📚 DB에서 뽑기: 하나 뽑아 맞춤법만 다듬고 비계 생성 (최근 40개 보관함에 있는 번호는 피함). ✨ 새 주제: DB 15개를 분위기 예시로 새로 만듦.
- 만든 건 **모두 보관함에 자동 저장**. "오늘의 주제로 정하기"를 눌러야 학생에게 나감. 손으로 주제 글자를 바꾸면 비계는 지움.

## 4-3. 알림
- 읽은 알림도 내역에 남고 ✕/모두 지우기로만 사라짐(`notiHidden`). 누르면 그 페이지로 이동 + 반짝(`lib/focus.js`).
- 학생: 오늘 감정 댓글 → 메뉴 카드, 지난 감정 댓글 → `MoodDetailView`, 글 댓글 → 글 보기. 선생님: 답글 → 그 감정/글 카드.

## 4-4. 학급살이 되돌아보기 (월말 설문) — `views/survey.jsx`(학생), `views/surveyAdmin.jsx`(선생님), `lib/surveyTemplate.js`
- 원본: 구글 설문 "학급살이 되돌아보기"(자기평가 15문항 + 친구 돌아보기 1-1~6-2). 이름 고르기 없앰(로그인), 친구 고르기에서 나 제외, "없음"이면 이유 쓰기 생략.
- 제출하면 고칠 수 없음. 쓰는 중엔 기기에 자동 저장(`ms_survey_…`).
- 선생님: 월별 열기·마감, 반 전체 요약, 학생별 달마다 비교(받은 지목 수·자기평가 변화·친구들이 쓴 글), 응답 원문, 문항 고치기, 달 단위 지우기.
- **개인정보**: 응답은 Gemini 등 외부로 절대 보내지 않는다. 친구 지목은 확인 안 된 의견이라는 안내를 화면에 유지. 학생 이름은 선생님 설정 → 학생 계정 관리 → 이름 수정 (students·roster 동시 수정).

## 4-5. 담벼락 (`views/wall.jsx`)
- **기본 비공개**(선생님과 나만). 제출할 때 "🌏 담벼락에 공개하기" 체크, 또는 내 글 보기에서 켜고 끔. 같은 학년도 학생끼리만 봄.
- 비공개로 돌려도 댓글은 남음(다시 공개하면 보임). 학생은 남의 댓글을 못 지움(학교폭력 증거 보존) → 선생님이 지움.
- 선생님: 담벼락 탭에서 모든 글·댓글, 글 내리기, 담벼락 닫기(wallOff)·학생 댓글 막기(commentsOff), 선생님 댓글.
- 알림: 내 공개 글에 친구 댓글 → 학생 알림(🧱), 학생 댓글 → 선생님 알림. 이름 고치면 담벼락 이름도 같이 바뀜.

## 4-6. 학년·수준·문해력 (`lib/level.js` ↔ GAS `computeLevel_`, `views/studyAdmin.jsx`)
- 학년(config/grade)이 어휘·독해·AI 피드백·주제 만들기 프롬프트에 들어간다.
- 수준 3단계(상 hi·중 mid·하 lo). 채점할 때마다 최근 10번 정답률로 자동(85%↑ 상, 55%↓ 하, 4번 미만 중, 경계 완충 78/62%). 선생님이 고정 가능. **학생 화면에 수준 표시 금지.**
- 오늘 자료는 수준별 1벌씩, **학생이 열 때 그 수준만** 만든다(최대 3벌, 토큰 절약). 채점은 학생이 받은 수준(lv)으로.
- 독해: 최소 3문단(`paragraphs[]`, 화면에 "n문단" 표시), 5문항 = 사실 확인·중심 생각·낱말 뜻·추론·구조·평가 (`skill`). 선생님 화면에 학생별·반 전체 영역 정답률.
- `computeLevel`(JS)과 `computeLevel_`(GAS)은 **같은 규칙**이어야 한다.
- 🔁 **어휘 복습**(2026-12-11, GAS `vocabHistory_`): 새 낱말은 최근 30번에 나온 낱말을 피하고, 3번 전·7번 전 낱말에서 하나씩 골라 **새 복습 문제 2개**를 뒤에 붙인다(뜻은 미리 안 보여 줌, 결과에 🔁). 총점은 5 + 복습 수. 학생별 '틀린 낱말' 복습은 아직 없음(자료가 수준별 공용이라).
- 📚 **겹치지 않게**(2026-12-11): 독해는 `readingHistory_` 가 최근 30일(모든 수준) 지문의 소재·제목을 프롬프트에 넣어 피하게 하고, 글똥누기 ✨ 새 주제는 보관함 최근 60개 주제와 겹치지 않게 한다(DB 뽑기는 화면이 최근 40개 번호를 빼 줌). 글똥누기 주제는 **선생님이 '오늘의 주제로 정하기'를 눌러야** 바뀐다(자동으로 매일 바뀌지 않음).
- ✍️ **독해 한 문장 요약**: 5문제 뒤에 한 문장(8글자 이상)을 써야 채점. 점수에 안 들어가고 선생님 '어휘·독해·수준' 탭에 모아 보임.
- **AI 지문·예문에 실존 인물(연예인·운동선수) 이름을 쓰지 않는다** — 지어낸 이름만. 전기문은 교과서 역사 인물의 널리 알려진 사실만.
- 🌙 **미리 만들기**(`StudyAdmin` `premake`): [이 날 자료 모두 미리 만들기]·[다음 등교일 미리 만들기] → 학생들이 쓰는 수준(+중)의 어휘·독해를 선생님이 먼저 만들어 확인. (선택) GAS `prepareNextDay` 를 시간 트리거에 걸면 매일 저녁 자동.

## 4-7. 💰 MKL 학급 은행 (MKL WORLD, 2026-12 M5) — `lib/mkl.js`, `components/mklLink.jsx`
- 허브 = 우리반 체크보드(classcheck). 엔진 저장소의 `wonri-engine/v1/bank-client.js`를 **실행 중에** 불러 씀(같은 GitHub Pages 출처 → 실패 시 원본 주소). 번들에 넣지 않음.
- 선생님 설정 → "💰 MKL 학급 은행 연결"에 체크보드 연결 코드 저장(`config/mklHub`, 기본값 `MKL_HUB_DEFAULT`). 연결한 학생 목록·[풀기].
- 학생: 머리줄 "💰 MKL 연결" → 체크보드 명단에서 이름(마음 쑥쑥 이름과 같으면 미리 골라 둠) → 체크보드 비밀번호(처음이면 정하기). 연결되면 "💰 잔액".
- 🔢 **체크보드 비밀번호로 로그인**(2026-12-06): MKL 연결을 한 번 해 둔 학생은 로그인 화면 [✅ 체크보드 비밀번호 4자리로 들어가기] → 체크보드 이름 → 4자리.
  화면이 체크보드에 bind 한 뒤 그 기기의 체크보드 idToken 을 GAS `loginHub` 로 보냄 → GAS 가 선생님이 저장한 연결 코드로 만든 체크보드 주소의 `checks/_probe/{번호}.json?auth=토큰` 이 읽히는지 확인(맞는 PIN 으로 bind 한 기기만 읽힘) → `mkl/*` 에서 그 번호와 연결된 계정 하나를 찾아 입장권. 연결 없음·여러 개면 안내.
  로그인 화면은 GAS `hubCode`(열린 액션)로 연결 코드가 있을 때만 단추를 보이고, 지난번에 4자리로 들어온 기기(`ms_login_mode`)는 바로 그 화면 + 이름 미리 고름(`ms_hub_last`). 엔진 bank-client v1.6 의 `idToken()` 필요.
  이 계정이 연결한 체크보드 번호(`mkl/{sid}`)와 이 기기의 체크보드 로그인이 같을 때만 적립 → 같은 기기를 여러 명이 써도 남의 통장에 안 쌓임.
- 적립(app 'writing', 하루 상한은 체크보드 앱 상한): 감정 1 · 오늘의 어휘 1 · 오늘의 독해 1 · 글 제출 2 (`MKL_REWARDS`). ref `writing:{종류}:{날짜[_글종류]}` 하루 한 번.
  `App.jsx`의 callAPI 가 액션 성공 뒤 `mklAfter` 로 부른다. 실패·상한·꺼짐이어도 마음 쑥쑥 흐름은 그대로.
- **개인정보**: 체크보드로 가는 건 적립 줄(활동 이름·숫자)뿐. 감정·글·설문 내용은 절대 보내지 않는다.
- 점검: `sh test/build-test.sh && python3 test/e2e_mkl.py` (가짜 체크보드 은행으로 연결·틀린 비번·적립·중복)

## 4-8. 🔒 개인정보 지키기 (2026-12-06)
- **자동 로그아웃**(`App.jsx`): 학생 20분·선생님 60분 아무 입력이 없으면 로그아웃(1분 전 안내). 마지막 사용 시각 `ms_last_act`(30초마다 저장) → 기기를 두고 갔다가 새로 열어도 기준을 넘었으면 로그아웃. 쓰던 글은 `ms_draft_…`에 남음. 시험용 `window.__msIdleMs`.
- **학년도 내보내기·지우기**(선생님 설정 → 학년도 관리, `lib/yearExport.js`·`lib/zip.js`):
  - 📦 내보내기 = ZIP(압축 없음, 직접 만든 zip): `목록.html` · `학생별/{이름 아이디}.html`(내 글·선생님 댓글·내 답글·감정 기록 — **설문은 넣지 않음**) · `선생님용_전체백업.json`(years/{y} 통째, 설문 포함 — 학생에게 주지 않음)
  - 🗑️ 지우기 = GAS `purgeYear_`(선생님만): years/{y} · private/users/{y} · private/daily/{y} · meta/years/{y} 삭제. **학생 로그인 중인 학년도는 거절**, 화면은 이번에 내보내지 않았으면 한 번 더 묻고 `"2025 지우기"`를 그대로 써야 진행. shared/(주제 뱅크·보관함·설문 문항)는 남김.
- 왜 글을 암호화하지 않나: 해시는 되돌릴 수 없어 글에 못 쓰고, 진짜 암호화는 모든 읽기를 GAS로 돌리거나(느림·한도) 비밀번호 초기화 때 글을 잃는 위험이 생김. 대신 규칙(자기 것만)·자동 로그아웃·보관 기간 뒤 삭제·선생님 계정 2단계 인증으로 지킨다.
- 점검: `python3 test/e2e_privacy.py`

## 4-9. 선생님 마음·글 화면 (2026-12-08 개편, `views/teacherBoards.jsx`)
- 😊 마음(이날 한눈에): 계열 비율 막대 + 거르기 단추(전체·계열·⬜ 아직) → 반 전체 이모지 격자(명단 순, 안 맞는 칸은 흐리게) · ⚠️ 먼저 살펴볼 친구(화남·슬픔 강도 4↑, 새 답글) · 칸을 누르면 가운데 창: 감정·강도·이유·댓글·학생 답글, ◀ ▶(키보드 ← →)로 다음 학생. 학생 답글 읽음 처리는 창을 열 때. 감정 통계 화면은 그대로.
- 📝 글 모아보기(마음과 같은 구조): 한 줄 도구(기간 드롭다운: 고른 날·최근 3/7일·이번 주·직접 / 전체·안 낸 학생·댓글 전 / [💬 댓글 기다리는 글 n ▶]) + 제출 비율 막대 + [📚 모든 종류 ▾](누르면 안에 7종류가 펼쳐짐, 0편인 종류도 고름 → 고르면 그 종류 기준 제출 수·카드, [📖 이 종류 글 모아 읽기 ▶] = 그 종류 글을 학생 순서로 한 편씩 가운데 창, [✕ 모든 종류로]) → 학생 카드 격자(카드마다 낸 글 종류 아이콘: 🟧 테두리 댓글 기다림 · 🟦+💬 댓글 완료 · 숫자 = 여러 편 · 🔔 새 답글, 안 맞는 카드는 흐리게).
  아이콘 = 그 종류 글, 이름 = 그 학생 글 전체가 가운데 창으로. 댓글 기다리는 글 = 댓글 안 단 글을 하나씩, 저장하면 다음 글. 글 카드는 최종본이 먼저, 초안·AI 피드백은 접힘.
- 📈 **흐름으로 살펴볼 친구**(마음, 2026-12-11): 최근 3번 연속 화남·슬픔 계열 / 7~30일째 기록 없음(전에 남기던 학생). 그날 하루만 보는 ⚠️ 줄과 따로.
- 💬 **자주 쓰는 댓글 단추**(`components/presets.jsx`): 댓글 칸 아래 단추를 누르면 문구가 들어가고 이어서 씀. [＋ 지금 쓴 글을 단추로]·[단추 정리]. 선생님이 직접 쓴 말만(AI 문구 아님).
- 🖨️ **학생 요약 한 장**(`lib/yearExport.js` `studentReport`): 학생 글 창의 단추 → 새 창(인쇄·PDF). 여러 날을 보고 있으면 그 기간, 하루면 학년도 전체. 편수·문장 수·감정 분포·어휘/독해·문해력 영역 정답률 + 글·마음 기록. **평가 문장은 만들지 않는다**(숫자·원문만).
- 알림을 누르면 `goMood`→ 그 날짜·그 학생 창, `goWriting` → 최근 30일(더 오래된 글이면 그날부터)·그 글이 맨 위인 창 (`m-{sid}`·`w-{wid}` 반짝).

## 5. 학년도 규칙
- 학생은 `meta/currentYear` 학년도로만 가입·로그인. 학년도가 바뀌면 새로 가입한다.
- 선생님은 대시보드 위 선택 상자로 아무 학년도나 본다(댓글도 가능). "선생님 설정 → 학년도 관리"에서 새 학년도 만들기 / 학생 로그인 학년도 지정.

## 6. 빌드·배포 (Claude가 한다)
```
npm install          # 처음 한 번
./build.sh           # src → docs/assets, index.html의 ?v= 버전 자동 갱신(아이패드 캐시 방지)
sh test/build-test.sh && python3 test/e2e.py   # 가짜 Firebase·GAS로 전체 흐름 점검
python3 test/e2e_mkl.py                         # 💰 MKL 연결·적립 점검
python3 test/e2e_privacy.py                     # 🔒 자동 로그아웃·학년도 내보내기·지우기 점검
python3 test/e2e_grow.py                        # 🌱 다시 쓰기·내 글 서랍·오늘 할 일/강제 끄기·댓글 단추·학생 요약·감정 흐름·미리 만들기
```
GitHub Pages는 `docs/` 폴더를 배포한다 (Settings → Pages → Branch `main`, 폴더 `/docs`).

## 7. 디자인
원본 디자인(Tailwind, 테마 3색 pink/mint/blue)에 글꼴만 MKL WORLD 공통 짝으로 맞춤(2026-12-11): 제목(h1~h3) **Jua**, 본문 **Pretendard**. Jua 는 굵기가 하나라 `font-weight:400` 고정(styles.css). 새 글꼴을 따로 들이지 않는다.
- **학생 화면 디자인(2026-12-11 개편)** — 주제: *창가에서 키우는 화분 + 줄공책*. 색 변수(styles.css `:root`): 새싹 `--sprout` · 화분 `--clay` · 공책 종이 `--paper` · 공책 줄 `--rule` · 선반 `--shelf`.
  - 🪴 **창가 화분**(`components/garden.jsx` `Garden`): 메뉴 맨 위 인사("○○아, …") + 오늘 할 일 네 화분. 한 일은 꽃이 피고(종류마다 꽃 색), 아직인 일은 씨앗, **다음 차례 화분만** '다음 차례!' 깃발 + 살짝 흔들림. 눈에 띄는 장식은 이것 하나뿐 — 다른 카드에 그림·움직임을 더 얹지 않는다. 어휘·독해 큰 카드는 화분과 겹쳐서 뺐다.
  - 📓 **줄공책**(`.paper`): 글 쓰는 칸·다 쓴 글·다시 쓴 글. 글 줄 높이 36px = 공책 줄 간격(바꾸려면 둘을 같이). 
  - 글쓰기 **단계 길**(`StepPath`): 5단계 중 어디인지 점과 선으로(예전엔 '2단계' 딱지 하나).
  - 글 종류 아이콘 칸은 종류마다 제 색(`TYPE_TINT`), ← 뒤로 가기는 44px 알약 단추(`.back-btn`), 흐린 회색 글씨(`text-gray-400`)는 한 단계 진하게, 움직임 줄이기 설정을 따른다.
- **스마트폰 대응(2026-12)**: 기준 폭 390px. 머리글 아이콘은 폰에서 ☰ 메뉴로, 선생님 탭은 가로 스크롤, 글 보기는 폰에서 목록↔상세 한 화면씩(← 학생 명단), 표는 첫 열 고정, 토스트는 폰에서 아래 막대. 점검: `PHONE=1 python3 test/e2e.py` (사진 `test/shots-phone/`).
- 토스트 `alertMsg(msg, onClick, important)`: important면 4초 동안 다른 토스트가 못 덮음.

## 8. 엣지케이스 점검표
- [ ] 새로고침해도 로그인 유지 (Firebase 세션)
- [ ] 같은 날 같은 종류 글 두 번 제출 → 막힘 (writeIdx)
- [ ] 반 전체가 동시에 어휘 열기 → GAS 잠금으로 한 번만 생성
- [ ] 정답이 학생 기기로 오지 않음 (private/daily)
- [ ] 다른 학생 글·감정 읽기/쓰기 → 규칙이 막음
- [ ] 학생이 선생님 댓글 칸 직접 쓰기 → 규칙이 막음
- [ ] 비번 초기화된 학생 → 로그인 직후 새 비번 화면
- [ ] 학년도 바꾼 뒤 지난 학년도 기록이 선생님 화면에서 그대로 보임
- [ ] 빈 글·너무 짧은 글 제출 → 화면이 막고 api 도 빈 글 거절
- [ ] 피드백 뒤 띄어쓰기만 바꿈 → 제출 안 됨
- [ ] 선생님 댓글 없는 글 다시 쓰기 → 단추 없음 + 규칙이 거절(`rev` 는 teacherComment 가 있을 때만)
- [ ] 강제를 끈 반 → 감정 뒤 바로 메뉴, 어휘 화면에 🔒 안내 없음 / 다시 켜면 예전처럼
- [ ] GAS 를 아직 새로 배포하지 않음 → 복습 문제·요약 저장만 빠지고 나머지는 그대로 동작 / 규칙을 아직 안 올림 → 다시 쓰기만 '권한 없음'

## 9. 고친 뒤 선생님이 할 일 (Claude가 못 하는 것)
- `gas/Code.gs` 가 바뀌면: GAS 편집기에 붙여 넣고 **새 버전으로 배포**(배포 관리 → 수정 → 새 버전).
- `database.rules.json` 이 바뀌면: Firebase 콘솔 → Realtime Database → 규칙 탭에 붙여 넣고 게시.
