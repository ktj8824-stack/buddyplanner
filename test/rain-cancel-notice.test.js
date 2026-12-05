/* 비로 라운딩 취소 → 동반자에게 보낼 취소 글 시험 — 실행: node test/rain-cancel-notice.test.js
   12-04 점검 3번(버디): 비로 라운딩을 취소하면 삭제만 되던 문제 → 삭제 뒤 [동반자에게 취소 알리기] 문자 초안 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const timers = [];
const ctx = { window: {}, document: {}, console, setTimeout: (f) => { timers.push(f); return timers.length; },
  localStorage: { getItem() { return null; }, setItem() {} } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'calendar.js'), 'utf8') + '\n;this.Calendar = Calendar;', ctx);
const C = ctx.Calendar;
let fail = 0, total = 0;
const check = (name, got, want) => { total++; const ok = got === want; if (!ok) fail++; console.log(`${ok ? '통과' : '실패'} · ${name}${ok ? '' : ` — 받은 값 ${JSON.stringify(got)}, 기대 ${JSON.stringify(want)}`}`); };
const now = new Date(2026, 11, 5, 9, 0);   // 12/5(토) 오전
const sat = { date: new Date(2026, 11, 5), teeOff: '12:30', course: { name: '레이크사이드CC' } };
const sun = { date: new Date(2026, 11, 6), teeOff: '07:20', course: { name: '남서울CC' } };
const wed = { date: new Date(2026, 11, 9), teeOff: '06:10', course: { name: '스카이72' } };
const past = { date: new Date(2026, 11, 4), teeOff: '07:00', course: { name: '지난CC' } };
check('오늘 · 비', C.cancelNoticeMsg(sat, true, now), '오늘 12:30 레이크사이드CC 라운딩은 비 예보 때문에 취소하겠습니다. 양해 부탁드리고, 날 좋을 때 다시 잡겠습니다.');
check('내일 · 비', /^내일 07:20 남서울CC 라운딩은 비 예보 때문에/.test(C.cancelNoticeMsg(sun, true, now)), true);
check('며칠 뒤는 날짜(요일)', /^12\/9\(수\) 06:10 스카이72 라운딩은/.test(C.cancelNoticeMsg(wed, true, now)), true);
check('다른 이유는 비 얘기 없음', /비 예보/.test(C.cancelNoticeMsg(sun, false, now)), false);
check('다른 이유 문구', /사정이 생겨 취소하겠습니다/.test(C.cancelNoticeMsg(sun, false, now)), true);
check('골프장 이름 없어도 문장이 됨', C.cancelNoticeMsg({ date: sun.date, teeOff: '07:20', course: {} }, true, now).startsWith('내일 07:20 라운딩은'), true);
check('오늘 라운딩은 알리기 물어봄', C.offerCancelNotice(sat, now), true);
check('다가오는 라운딩은 알리기 물어봄', C.offerCancelNotice(wed, now), true);
check('지난 라운딩은 묻지 않음', C.offerCancelNotice(past, now), false);
check('일정이 없으면 묻지 않음', C.offerCancelNotice(null, now), false);
console.log(`\n${total - fail}/${total} 통과`);
process.exit(fail ? 1 : 0);
