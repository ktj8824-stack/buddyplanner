/* 단체 일정 — 대기 중인 회원 시험 — 실행: node test/group-wait.test.js
   12-29 점검(버디): 모임 라운딩 자리가 다 차서 '대기 1번'이 된 회원이
   참석자 화면 '차량 · 카풀'에 '한버디 차 · 혼자 가요'로 나오고, 조 편성 '미정'에도 나오고,
   총무가 다른 회원의 '태울 차'를 고를 때 대기자 차도 고를 수 있던 것 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const store = {};
const ctx = {
  window: {}, console, setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  document: { querySelectorAll: () => [], createElement: () => ({}) },
  U: { esc: s => String(s == null ? '' : s), jsq: s => JSON.stringify(String(s)), $: () => null, toast() {}, isNativeApp: () => true, el: () => ({ innerHTML: '', addEventListener() {}, classList: { add() {} } }) },
  State: { schedules: [] },
  Timeline: { groupAlarmLocked: () => false },
  App: { closeModal() {} },
  Cloud: { isConfigured: () => false, isSignedIn: () => false },
  Billing: { isNative: () => true },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'group.js'), 'utf8') + '\n;this.Group = Group;', ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'club.js'), 'utf8') + '\n;this.Club = Club;', ctx);
const G = ctx.Group;
let fail = 0, total = 0;
const check = (name, got, want) => { total++; const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(`${ok ? '통과' : '실패'} · ${name}${ok ? '' : ` — 받은 값 ${JSON.stringify(got)}, 기대 ${JSON.stringify(want)}`}`); };

const C = m => (G._coming ? G._coming(m) : null);
check('참석은 오는 사람', C({ status: 'yes' }), true);
check('답 없음은 아직 빼지 않음(일반 단체 일정은 미정으로 보임)', C({ status: 'pending' }), true);
check('불참은 빼요', C({ status: 'no' }), false);
check('대기는 빼요', C({ status: 'wait' }), false);

// 참석자 화면 그리기: 12명이 다 찬 모임 라운딩, 한버디는 대기 1번
const members = [{ id: 1, name: '정총무', status: 'yes', transport: 'self', is_owner: true }];
['박버디', '최파', '이보기', '강알바', '윤홀인', '조싱글', '서롱기', '배퍼터', '오신입', '남궁신', '김이글'].forEach((n, i) => members.push({ id: 10 + i, name: n, status: 'yes', transport: 'self' }));
members.push({ id: 30, name: '한버디', status: 'wait', transport: 'self' });
members.push({ id: 31, name: '문니어', status: 'pending', transport: null });
G.code = 'e6b2da0e4b264ed6'; G.pickId = 30;
G.ev = { id: 1, code: G.code, title: '셋째일요회', club_id: 1, cap: 12, round_date: '2027-03-21', tee_off: '07:30', course: { name: '레이크사이드CC' }, teams: [], members, i_am_owner: false };
const el = { innerHTML: '', dataset: {}, querySelector: () => null, querySelectorAll: () => [] };
let html = '';
try { G.renderDetail(el); html = el.innerHTML; } catch (e) { console.log('그리기 오류', e.stack.split('\n').slice(0,3).join(' | ')); }
check('화면을 그림', html.length > 0, true);
check("대기 중인 한버디는 '한버디 차'로 안 나옴", html.includes('한버디 차'), false);
check("참석한 박버디는 '박버디 차'로 나옴", html.includes('박버디 차'), true);

console.log(`\n${total - fail}/${total} 통과`);
process.exit(fail ? 1 : 0);
