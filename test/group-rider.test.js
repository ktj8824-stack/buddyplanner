/* 단체 일정 — 얻어 타는 참석자 시험 — 실행: node test/group-rider.test.js
   12-22 점검(버디): ① '얻어 탈래요'에 적은 탈 곳(수원역)이 지워지고 서버에 빈 값이 감
   ② 불참으로 바꾼 사람이 운전자 차 '탑승'에 그대로 남음 ③ 로그인 전인데 '알람 켜짐'
   ④ 처음 이름을 고르면 '티오프 08:10 → 08:17 바뀌었어요'가 뜨고, 나중에 차를 정해 줘도 알림이 안 뜸 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const store = {};
let inputValue = '';   // 화면의 '탈 곳' 칸
const sent = [];
const ctx = {
  window: {}, console, setTimeout: () => 0, confirm: () => true, crypto: { getRandomValues: a => a },
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  document: { querySelectorAll: () => [] },
  U: { esc: s => String(s == null ? '' : s), $: sel => (sel === '#gp-ridenote' ? { get value() { return inputValue; } } : null), toast() {}, isNativeApp: () => true },
  State: { schedules: [] },
  Timeline: { groupAlarmLocked: s => !!s.locked },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'group.js'), 'utf8') + '\n;this.Group = Group;', ctx);
const G = ctx.Group;
let fail = 0, total = 0;
const check = (name, got, want) => { total++; const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(`${ok ? '통과' : '실패'} · ${name}${ok ? '' : ` — 받은 값 ${JSON.stringify(got)}, 기대 ${JSON.stringify(want)}`}`); };

const ev = () => ({
  id: 1, code: 'a1b2c3d4e5f60718', title: '송년 라운딩', round_date: '2026-12-27', tee_off: '08:10', course: { name: '레이크사이드CC' },
  teams: [{ no: 1, tee: '08:10' }, { no: 2, tee: '08:17' }],
  members: [
    { id: 1, name: '박회장', status: 'yes', transport: 'self', team_no: 1, is_owner: true },
    { id: 2, name: '김민호', status: 'yes', transport: 'self', team_no: 2 },
    { id: 3, name: '이영수', status: 'yes', transport: 'ride', team_no: 2, car_driver_id: 2 },
    { id: 8, name: '윤태호', status: 'yes', transport: 'ride', team_no: 2, car_driver_id: 2 },
  ], i_am_owner: false,
});

// ① 탈 곳: 다시 그리면 칸이 me.ride_note 값으로 바뀌는 실제 화면처럼 흉내
G.code = 'a1b2c3d4e5f60718'; G.ev = ev(); G.pickId = 3; G.ev.members[2].car_driver_id = null;
G.render = () => { inputValue = G._member(3).ride_note || ''; };
G.rpc = async (fn, body) => { sent.push({ fn, body }); return { ok: true }; };
inputValue = '수원역';
(async () => {
  await G.setMove2('ride');
  check('탈 곳을 적고 칸을 벗어나도 글이 남음', inputValue, '수원역');
  check('서버에 탈 곳이 감', sent.length && sent[sent.length - 1].body.p_ride_note, '수원역');
  inputValue = '수원역'; await G.setMove2('self');
  check('내 차로 바꾸면 탈 곳은 안 보냄', sent[sent.length - 1].body.p_ride_note, null);

  // ② 불참한 사람은 차 탑승에서 빠짐
  G.ev = ev(); G.ev.members[2].status = 'no';
  check('불참한 이영수는 김민호 차 탑승자에서 빠짐', G._ridersOf(2).map(m => m.name), ['윤태호']);
  check('운전자 줄 문구', G._moveText(G.ev.members[1]), '🚗 직접 운전 · 윤태호 태움');
  G.ev.members[2].status = 'yes';
  check('참석이면 그대로 둘 다', G._ridersOf(2).map(m => m.name), ['이영수', '윤태호']);

  // ③ 알람 문구
  check('로그인 전(잠김) 일정은 알람 꺼짐', G._alarmOnFor({ groupCode: 'x', locked: true }), false);
  check('알람을 끈 일정은 꺼짐', G._alarmOnFor({ alarmOff: true }), false);
  check('잠기지 않은 일정은 켜짐', G._alarmOnFor({ groupCode: 'x' }), true);

  // ④ 바뀐 내용 알림
  for (const k of Object.keys(store)) delete store[k];
  G.ev = ev(); const me = G._member(3); me.car_driver_id = null;
  check('이름 고르기 전엔 저장 안 함', (G._noticesHTML(G.ev, null), store.bp_ge_seen || null), null);
  check('처음 이름을 고르면 바뀜 알림 없음', /바뀌었어요/.test(G._noticesHTML(G.ev, me)), false);
  me.car_driver_id = 2;
  check('나중에 차를 정해 주면 "내 차 김민호 차" 알림', /내 차 <b>김민호 차<\/b>/.test(G._noticesHTML(G.ev, me)), true);
  check('티오프는 그대로라 티오프 알림 없음', /티오프/.test(G._noticesHTML(G.ev, me)), false);
  // 예전 버전에서 이름 고르기 전에 저장된 기록(조·차 null)이 있어도 새로 시작
  store.bp_ge_seen = JSON.stringify({ a1b2c3d4e5f60718: { date: '2026-12-27', tee: '08:10', meet: '07:40', meal: '', team: null, car: null } });
  check('예전 기록은 거짓 "티오프 바뀜"을 띄우지 않음', /바뀌었어요/.test(G._noticesHTML(G.ev, me)), false);

  console.log(`\n${total - fail}/${total} 통과`);
  process.exit(fail ? 1 : 0);
})();
