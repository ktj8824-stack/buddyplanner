/* 12/15 실사용 점검(버디) 시험 — 실행: node test/winter-pickup.test.js
   1) 두 번째 픽업 장소에 먼저 와서 친구를 기다리는 운전자: '예정보다 ○분 늦어요·사과 글' 대신 골프장 도착 시각
   2) 새벽 눈·어는 비 예보: '비'/'구름 조금'이 아니라 '눈'/'어는 비' */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let fail = 0, total = 0;
const check = (name, got, want) => { total++; const ok = got === want; if (!ok) fail++; console.log(`${ok ? '통과' : '실패'} · ${name}${ok ? '' : ` — 받은 값 ${JSON.stringify(got)}, 기대 ${JSON.stringify(want)}`}`); };

/* ── 날씨 코드 ── */
const wctx = { window: { APP_CONFIG: {} }, console, navigator: {}, fetch: () => Promise.reject(new Error('no')) };
vm.createContext(wctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'api.js'), 'utf8') + '\n;this.WeatherAPI = WeatherAPI;', wctx);
const W = wctx.WeatherAPI;
check('눈(73)은 눈', W.getWeatherDesc(73).text, '눈');
check('어는 비(66)는 구름 조금이 아님', W.getWeatherDesc(66).text, '어는 비 (길 얼음 주의)');
check('어는 이슬비(56)', W.getWeatherDesc(56).text, '어는 이슬비 (길 얼음 주의)');
check('눈 소나기(85)', W.getWeatherDesc(85).text, '눈 소나기');
check('홈 한 줄 말: 눈', W.precipWord(73), '눈');
check('홈 한 줄 말: 어는 비', W.precipWord(67), '어는 비');
check('홈 한 줄 말: 비는 그대로', W.precipWord(63), '비');
check('홈 한 줄 말: 코드 모르면 비', W.precipWord(undefined), '비');
check('눈 예보 안내에 레인그립 없음', /레인그립/.test(W.getGolfAdvice(-5, 2, 70, 73)), false);
check('비 예보 안내는 그대로', /레인그립/.test(W.getGolfAdvice(8, 2, 70, 63)), true);

/* ── 픽업 장소에서 기다리는 중 ── */
const NOW = new Date(2026, 11, 19, 6, 4).getTime();   // 토 06:04, 두 번째 픽업 예정 05:57 · 그곳 출발 06:07
let here = { latitude: 37.6703, longitude: 126.7613 };   // 주엽역 (두 번째 픽업)
const routeCalls = [];
const tctx = {
  window: {}, console, setTimeout, clearTimeout, Promise,
  Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } },
  navigator: { geolocation: { getCurrentPosition: (ok) => ok({ coords: here }) } },
  document: { getElementById: () => null, querySelector: () => null },
  localStorage: { getItem() { return null; }, setItem() {} },
  TmapAPI: { getRouteTime: async (sx, sy, ex, ey) => { routeCalls.push([+ey, +ex]); return Math.abs(+ey - 37.7745) < 0.01 ? 45 : 1; } },
  State: { tlAt: (s, t) => { const [h, m] = String(t).split(':').map(Number); return new Date(2026, 11, 19, h, m); } },
  U: { esc: x => String(x) }
};
vm.createContext(tctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'timeline.js'), 'utf8') + '\n;this.Timeline = Timeline;', tctx);
const T = tctx.Timeline;
const s = {
  date: new Date(2026, 11, 19), teeOff: '07:20', startLat: 37.7005, startLng: 126.7555,
  course: { name: '서원밸리CC', lat: 37.7745, lng: 126.8605 },
  meetingPointObj: { name: '대화역', lat: 37.6762, lng: 126.7473 },
  timeline: { hasMeetingPoint: true, meetArrival: '05:40', meetDepart: '05:50', meetTravelDur: 33, arrival: '06:40', teeOff: '07:20', homeTravelDur: 10,
    pickups: [{ name: '주엽역', lat: '37.6703', lng: '126.7613', leg: 7, arrive: '05:57', depart: '06:07' }] }
};
(async () => {
  const r = await T.liveEta(s, 'now');
  check('주엽역에서 기다리는 중 → 골프장 기준', r && r.toMeet, false);
  check('골프장 도착 시각과 비교', r && r.target, '06:40');
  check('지금 태우고 출발하면 06:49 도착', r && r.arrive, '06:49');
  // 아직 오는 중(주엽역에서 2km 떨어짐)이면 지금처럼 픽업 예정과 비교
  T._etaC = {}; here = { latitude: 37.6870, longitude: 126.7613 };
  const r2 = await T.liveEta(s, 'now');
  check('오는 중이면 픽업 장소 기준(그대로)', r2 && r2.toMeet, true);
  check('오는 중: 픽업 예정 05:57과 비교', r2 && r2.target, '05:57');
  console.log(`\n${total - fail}/${total} 통과`);
  process.exit(fail ? 1 : 0);
})();
