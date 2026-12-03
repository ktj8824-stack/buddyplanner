/* 라운딩 전 식사 '만나는 시간' 시험 — 실행: node test/meal-meet.test.js
   12-04 점검 B24: 티오프 07:20 인데 만나는 시간을 '오후 6:00'으로 잘못 고르면 전날 저녁으로 계산돼
   기상·출발 알람이 전날(이미 지난 시각)로 잡히던 문제 → 받지 않고 오전·오후를 확인하라고 안내 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ctx = { window: {}, document: {}, localStorage: { getItem() { return null; }, setItem() {} }, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'data.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'register.js'), 'utf8') + '\n;this.Register = Register;', ctx);
const R = ctx.Register;
let fail = 0, total = 0;
const check = (name, got, want) => { total++; const ok = got === want; if (!ok) fail++; console.log(`${ok ? '통과' : '실패'} · ${name}${ok ? '' : ` — 받은 값 ${JSON.stringify(got)}, 기대 ${JSON.stringify(want)}`}`); };
R.timeH = 7; R.timeM = 20;
check('06:00 (티오프 전) 은 괜찮음', R._mealMeetAfterTee('06:00'), false);
check('07:00 (티오프 20분 전) 은 괜찮음', R._mealMeetAfterTee('07:00'), false);
check('18:00 (오후로 잘못 고름) 은 막음', R._mealMeetAfterTee('18:00'), true);
check('07:30 (티오프 뒤) 은 막음', R._mealMeetAfterTee('07:30'), true);
check('23:00 (전날 밤 8시간 전) 도 막음', R._mealMeetAfterTee('23:00'), true);
check('비어 있으면(자동) 괜찮음', R._mealMeetAfterTee(''), false);
R.timeH = 0; R.timeM = 30;
check('자정 넘긴 00:30 티오프의 전날 23:30 은 괜찮음', R._mealMeetAfterTee('23:30'), false);
// 안내 문구: 골프장 도착이 티오프보다 늦으면 '빠듯해요'가 아니라 '늦어요'
R.timeH = 7; R.timeM = 20; R.mealDuration = 30; R.mealRestaurant = { name: '능원 해장국', distMin: 5 };
R.mealMeetTime = '07:00';
check("07:00 만나면 07:35 도착 → '늦어요'", /늦어요/.test(R._mealHint()), true);
R.mealMeetTime = '06:40';
check("06:40 만나면 07:15 도착 → '빠듯해요'", /빠듯해요/.test(R._mealHint()), true);
R.mealMeetTime = '06:00';
check('06:00 만나면 경고 없음', /⚠️/.test(R._mealHint()), false);
// 타임라인: 06:00 만나서 30분 식사 → 06:30 식당 출발 → 06:35 골프장
const s = { teeOff: '07:20', course: { name: '레이크사이드CC' }, hasMeal: true, mealRestaurant: { name: '능원 해장국', distMin: 5 }, mealDuration: 30, mealMeetTime: '06:00', travelToRestaurant: 35, prepTime: 30, date: new Date('2026-12-05T00:00:00+09:00') };
const State = vm.runInContext('State', ctx);
try { State.calculateTimeline(s); } catch (e) { console.log('계산 오류', e.message); }
const tl = s.timeline || {};
check('타임라인 집 출발 05:25', tl.homeDepart, '05:25');
check('타임라인 골프장 도착 06:35', tl.arrival, '06:35');
console.log(`\n${total - fail}/${total} 통과`);
process.exit(fail ? 1 : 0);
