/* 스크린 골프 예약 문자(Register.parseBookingText) 시험 — 실행: node test/parse-screen-booking.test.js
   12-02 점검 B22: '[골프존] … 매장명: 골프존파크 강남역점' 에서 매장 이름 대신 회사 이름 '골프존'을 잡던 문제
   js/register.js 를 그대로 읽어 Register 객체만 꺼내 씀 (브라우저 없이) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'register.js'), 'utf8');
const ctx = { window: {}, document: {}, localStorage: { getItem() { return null; }, setItem() {} }, console };
vm.createContext(ctx);
// register.js 가 js/data.js 의 상수(PRE_MEAL_DEFAULT 등, 12/04 v295)를 쓰므로 앱과 같은 순서로 먼저 읽음
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'data.js'), 'utf8'), ctx);
vm.runInContext(src + '\n;this.Register = Register;', ctx);
const R = ctx.Register;
const NOW = new Date('2026-12-02T12:00:00+09:00');
const CASES = [
  ['골프존 알림톡 (매장명 줄)', '[골프존] 예약이 완료되었습니다.\n매장명: 골프존파크 강남역점\n예약일시: 2026-12-04(금) 20:00~22:00\n방번호: 3번\n인원: 4명', { course: '골프존파크 강남역점', h: 20, playMin: 120, room: 3, people: 4 }],
  ['카카오VX (오후 8시 ~ 오후 10시)', '[카카오VX] 프렌즈스크린 역삼점 예약 확정\n12월 4일(금) 오후 8시 ~ 오후 10시\n2번룸 · 3인', { course: '프렌즈스크린 역삼점', h: 20, playMin: 120, room: 2, people: 3 }],
  ['대괄호 없는 문자', '골프존파크 잠실새내점\n12/04 21:30~23:30 5번방 4명', { course: '골프존파크 잠실새내점', h: 21, playMin: 120, room: 5 }],
  ['대괄호가 매장 이름', '[골프존파크 강남역점] 예약 완료\n12/05(금) 20:00~22:00 3번 방 4명', { course: '골프존파크 강남역점', h: 20, playMin: 120 }],
  ['골프장 문자는 그대로', '[레이크사이드CC] 예약 확정\n11/15(토) 07:12 남코스 4인', { course: '레이크사이드CC', h: 7, screen: false }],
];
let fail = 0;
for (const [name, text, want] of CASES) {
  const r = R.parseBookingText(text, NOW);
  const got = { course: r.course, h: r.time && r.time.h, playMin: r.playMin, room: r.room, people: r.people, screen: !!r.screen };
  const bad = Object.entries(want).filter(([k, v]) => got[k] !== v);
  if (bad.length) { fail++; console.log('실패 ·', name, '→', JSON.stringify(got), '기대', JSON.stringify(want)); } else console.log('통과 ·', name);
}
console.log(`\n${CASES.length - fail}/${CASES.length} 통과`);
process.exit(fail ? 1 : 0);
