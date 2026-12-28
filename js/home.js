/* ========================================================
   BuddyPlanner — Golfzon G Lounge Style Premium Home JS
   ======================================================== */

const Home = {
  /** 홈 '타임라인' 바로가기: 가장 가까운 예정 라운딩의 타임라인 (없으면 캘린더) */
  openNextTimeline() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    let best = -1, bestT = Infinity;
    (State.schedules || []).forEach((s, i) => {
      const t = new Date(s.date).getTime();
      if (t >= today.getTime() && t < bestT) { bestT = t; best = i; }
    });
    if (best >= 0) App.viewTimeline(best); else App.navigate('calendar');
  },
  init() {
    this.render();
  },

  /** 날짜·시각 기준으로 다음에 할 일을 알려 주는 큰 문구 */
  heroMessage(s, tl, diffDays, dateObj, now = new Date()) {
    const at = (hm) => {
      const [h, m] = String(hm || '').split(':').map(Number);
      if (!Number.isFinite(h)) return null;
      const d = new Date(dateObj); d.setHours(h, m || 0, 0, 0);
      if (State.tlPrevDay(s, hm)) d.setDate(d.getDate() - 1); // 새벽 티오프: 준비·출발이 전날 밤
      return d;
    };
    const left = (d) => {
      const min = Math.max(0, Math.round((d - now) / 60000));
      return min >= 60 ? `${Math.floor(min / 60)}시간 ${min % 60 ? (min % 60) + '분' : ''}`.trim() : `${min}분`;
    };
    const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
    const prep = tl.prepStart, dep = tl.homeDepart, tee = tl.teeOff || s.teeOff;
    const KI = kindInfo(s), RD = kindOf(s) === 'round';
    const W = RD ? '라운딩' : KI.label, TS = KI.start;   // 스크린·연습장·파3: '오늘 스크린!' · '시작까지 20분'

    if (diffDays <= 0) {
      const tPrep = at(prep), tDep = at(dep), tTee = at(tee);
      const rl = (typeof ROUND_LENGTHS !== 'undefined' && (ROUND_LENGTHS[s.roundLength] || ROUND_LENGTHS['18'])) || { min: 300 };
      const tEnd = tTee ? new Date(tTee.getTime() + (RD ? rl.min : (Number(s.playMin) || KI.play)) * 60000) : null;
      if (tPrep && now < tPrep) return { heading: `오늘 ${W}!<br>${prep} 준비 시작`, btnText: '출발 타임라인 확인' };
      if (tDep && now < tDep) return { heading: `${tDep - now < 3600000 ? `출발까지 ${left(tDep)}` : `${dep} 출발`},<br>준비물 챙기셨나요?`, btnText: '출발 타임라인 확인' };
      // 11/24: 출발 시각이 5분 넘게 지났는데 '출발했어요'·자동 길안내 기록이 없으면 (늦잠) — 한 줄 제목 + 지금 나가면 몇 시 도착
      try {
        const d0 = new Date(dateObj); d0.setHours(0, 0, 0, 0);
        const done = (s.tlDone && s.tlDone.day === d0.getTime()) ? s.tlDone.keys : [];
        const left0 = (s.trip && s.trip.day === d0.getTime() && s.trip.left) || {};
        const gone = ['depart', 'meet', 'meetDepart', 'restDepart', 'arrival'].some(k => done.indexOf(k) >= 0 || left0[k]);
        let away = false;   // 위치로 보아 이미 집을 나섰으면 늦잠 아님
        if (tDep && tTee && !gone && now - tDep >= 5 * 60000 && now < tTee && typeof Timeline !== 'undefined' && Timeline.liveEta) {
          const pr = Timeline.liveEta(s, 'now'), hit = (Timeline._etaC || {})[pr.key];
          if (hit && 'val' in hit) away = !!(hit.val && hit.val.atHome === false);
          else { away = true; if (this._olWait !== pr) { this._olWait = pr; pr.then(() => { if (State.screen === 'home') this.render(); }).catch(() => {}); } }
        }
        if (tDep && tTee && !gone && !away && now - tDep >= 5 * 60000 && now < tTee) {
          const tP = at(prep);
          const prepMin = tP ? Math.max(0, Math.round((tDep - tP) / 60000)) : 0;
          return { heading: `<span class="nowrap">출발 ${left(new Date(now.getTime() * 2 - tDep.getTime()))} 지났어요</span>`, btnText: '타임라인 보기', eta: true, notLeft: { prepMin } };
        }
      } catch (e) { /* */ }
      // 친구 집(집결지) 들르는 날: 출발한 뒤 픽업 전에는 '05:28 ○○ 픽업'
      const tMeet = tl.hasMeetingPoint ? at(tl.meetArrival) : null;
      if (tMeet && now < tMeet) return { heading: `${tl.meetArrival} ${U.esc(this.shortName(tl.meetingPointName))} 픽업,<br>안전 운전하세요.`, btnText: '타임라인 보기', eta: true };
      if (tTee && now < tTee) return { heading: `${tTee - now < 3600000 ? `${TS}까지 ${left(tTee)}` : `${TS} ${tee}`},<br>안전 운전하세요.`, btnText: '타임라인 보기', eta: true };
      if (tEnd && now < tEnd) return { heading: RD ? `즐거운 라운딩<br>되세요! ⛳` : kindOf(s) === 'practice' ? `오늘도 연습<br>화이팅! 🏌️` : `즐거운 ${W}<br>되세요! ${KI.icon}`, btnText: '타임라인 보기' };
      if (kindOf(s) === 'practice') return { heading: `오늘 연습<br>수고하셨어요!`, btnText: '타임라인 보기' };
      let rec = null;
      try {
        const all = JSON.parse(localStorage.getItem('bp_records_v1') || '{}');
        const p = n => String(n).padStart(2, '0');
        const ymd = `${dateObj.getFullYear()}-${p(dateObj.getMonth() + 1)}-${p(dateObj.getDate())}`;
        const k = Object.keys(all).find(x => x.split('#')[0] === ymd);
        rec = k ? all[k] : null;
      } catch (e) {}
      if (rec) return { heading: `${typeof rec.score === 'number' ? '오늘 ' + rec.score + '타,' : '오늘 라운딩,'}<br>수고하셨어요!`, btnText: '기록 보기', btnAction: "App.navigate('record')" };
      return { heading: `오늘 라운딩<br>어떠셨어요?`, btnText: '스코어 기록하기', btnAction: "Home.openScoreForm()" };
    }
    if (diffDays === 1) return { heading: RD ? `내일 라운딩,<br>오늘은 일찍 쉬세요.` : `내일 ${W},<br>${tee} ${TS}이에요.` };
    if (diffDays <= 6) return { heading: `${DAYS[dateObj.getDay()]}요일 ${W},<br>준비물 미리 챙겨요.` };
    return { heading: `${W}까지 ${diffDays}일,<br>동선은 준비 완료!` };
  },

  /** 히어로에 넣을 짧은 장소 이름 (주소가 길면 앞부분만) */
  shortName(n) {
    n = String(n || '친구 집').trim();
    return n.length > 9 ? n.slice(0, 8) + '…' : n;
  },

  /** 기록 화면을 열고 바로 스코어 입력창 (빈 카드·라운딩 후 안내에서 사용) */
  openScoreForm() {
    App.navigate('record');
    setTimeout(() => { if (typeof Record !== 'undefined' && Record.showRecordForm) Record.showRecordForm(); }, 200);
  },

  /** 홈 출발 알람 스위치: 타임라인의 알람 켜기/끄기와 같은 동작 */
  toggleAlarm(idx) {
    const s = State.schedules[idx];
    if (!s) return;
    Timeline.schedIdx = idx;
    if (s.alarmOff) Timeline.alarmOn(); else Timeline.alarmOffFor(idx);
    this.render();
  },

  /** 🔔 알림: 다가오는 라운딩의 알람 시각 */
  showAlarms() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const list = (State.schedules || []).map((s, i) => ({ s, i })).filter(x => new Date(x.s.date) >= today)
      .sort((a, b) => new Date(a.s.date) - new Date(b.s.date)).slice(0, 5);
    const body = list.length ? list.map(({ s, i }) => {
      const tl = s.timeline || {};
      return `<button class="v2-li" onclick="App.closeModal(); App.viewTimeline(${i})">
        <span class="k"><b style="font-weight:800;">${U.esc(s.course ? s.course.name : '골프장')}</b>
        <small>${U.fmtDateShort(s.date)} · ${s.alarmOff ? '알람 꺼짐' : Timeline.groupAlarmLocked(s) ? '알람 꺼짐 · 로그인하면 울려요' : `준비 ${tl.prepStart || '--:--'} · 출발 ${tl.homeDepart || '--:--'}`}</small></span>
        <svg class="v2-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg></button>`;
    }).join('') : `<div class="v2-cal-empty">예정된 알람이 없어요.<br>라운딩을 등록하면 단계마다 알려 드려요.</div>`;
    App.showModal('알림', `<div class="v2-list" style="border:none;">${body}</div>`);
  },

  /** 오늘 라운딩이 끝났고 바로 다음 날 일정이 있으면 오늘 일정을 돌려줌 (없으면 null) */
  finishedToday(upcoming, today, now = new Date()) {
    if (!upcoming || upcoming.length < 2) return null;
    const day0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
    const s0 = upcoming[0];
    if (+day0(s0.date) !== +today || +day0(upcoming[1].date) - +today !== 864e5) return null;
    const tee = (s0.timeline && s0.timeline.teeOff) || s0.teeOff || '';
    const end = new Date(today);
    const m = String(tee).match(/^(\d{1,2}):(\d{2})$/);
    if (m) end.setHours(+m[1] + 6, +m[2], 0, 0); else end.setHours(18, 0, 0, 0);
    return now >= end ? s0 : null;
  },

  /** 비 예보 한 줄 채우기: 티오프부터 4시간 중 가장 높은 비 확률이 60% 이상일 때만 (30분 동안 다시 받지 않음) */
  /** 취소된 단체 모임 알림 확인 → 다시 안 보임 (일정은 캘린더에 '취소됨'으로 남음) */
  seenCancel(idx) {
    const s = State.schedules[idx];
    if (s && s.groupCancelled) { s.groupCancelled.seen = true; State.saveSchedules(); }
    this.render();
  },
  RAIN_MIN: 60,
  _rainC: {},
  _fillRain(s, dd) {
    if (typeof WeatherAPI === 'undefined' || !WeatherAPI.fetchRoundForecast) return;
    if (typeof Billing !== 'undefined' && Billing.hasPro && !Billing.hasPro()) return;   // 라운딩 당일 예보는 PRO 기능 (골프장 날씨 보기와 같게)
    const key = [s.date, s.teeOff, s.course.lat, s.course.lng].join('|');
    const show = (f) => {
      const el = document.getElementById('home-rain');
      if (!el || !f || !Array.isArray(f.hours) || !f.hours.length) return;
      const top = f.hours.reduce((a, b) => (b.pop > a.pop ? b : a), f.hours[0]);
      if (!(top.pop >= this.RAIN_MIN)) return;
      const h = parseInt(top.time, 10);
      // 12/15 점검: 눈·어는 비 예보인데 '비'로 나오던 것 → 날씨 코드대로 '눈' / '어는 비'
      const word = WeatherAPI.precipWord ? WeatherAPI.precipWord(top.code) : '비';
      const ico = word === '비' ? '☔' : word === '눈' ? '❄️' : '🧊';
      el.innerHTML = `<span class="home-rain-ico">${ico}</span><span class="home-rain-t">${dd === 0 ? '오늘' : '내일'} ${h}시 ${word} ${top.pop}% · 골프장 운영 여부 확인</span><span class="home-rain-go">날씨 ›</span>`;
      el.hidden = false;
    };
    const c = this._rainC[key];
    if (c && Date.now() - c.t < 30 * 60000) { if (c.f) setTimeout(() => show(c.f), 0); return; }
    this._rainC[key] = { t: Date.now(), f: null };
    WeatherAPI.fetchRoundForecast(s.course.lat, s.course.lng, s.date, s.teeOff).then(f => {
      this._rainC[key] = { t: Date.now(), f: f && f.hours ? f : null };
      show(f);
    }).catch(() => {});
  },

  render() {
    const el = U.$('#screen-home');
    if (!el) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const currentYear = today.getFullYear();
    const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
    const ico = {
      chev: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
      plus: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
      flag: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 21V4"/><path d="M6 4h10l-2.5 4L16 12H6"/></svg>',
      bell: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
      menu: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
      group: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><circle cx="16.5" cy="9" r="2.6"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><path d="M15 14.6c2.4-.3 4.6 1.1 5.2 4"/></svg>',
      food: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3v7a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V3"/><path d="M8 12v9"/><path d="M17 21V3c-2 1.5-3 4-3 7 0 1.7 1 2.7 3 3"/></svg>',
      chat: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.2A8 8 0 1 1 20 11.5z"/></svg>',
      gift: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v9h14v-9"/><path d="M12 8c-2-4-6-3-5 0M12 8c2-4 6-3 5 0"/></svg>',
      bag: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l-1 14H7z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/></svg>'
    };

    // 1. 다가오는 라운딩
    // 12/08: 총무가 취소한 단체 모임으로 받은 일정은 큰 카드에서 빼고 아래 한 줄로 알림
    const cxList = (State.schedules || []).filter(s => s && s.groupCancelled && !s.groupCancelled.seen && new Date(s.date) >= today);
    const upcoming = (State.schedules || []).filter(s => new Date(s.date) >= today && !(s && s.groupCancelled))
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    // 12/05 (12/04 점검): 토·일 연속 라운딩 — 오늘 라운딩이 끝났고(티오프 + 6시간, 모르면 18:00) 내일 일정이 있으면
    // 큰 카드는 내일(기상·출발)로 바꾸고, 오늘 스코어 기록은 카드 아래 작은 줄로
    const doneToday = this.finishedToday(upcoming, today);
    if (doneToday) upcoming.shift();

    // 상단 히어로: 예전 G라운지 스타일 (문구 + 미니 타임라인 + 골퍼 그림)
    const arrow = '<div class="mini-tl-arrow"><svg viewBox="0 0 24 24" width="11" height="11" stroke="currentColor" stroke-width="2.5" fill="none"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div>';
    let subTag = '스마트 라운딩 플래너', mainHeading = '첫 라운딩을<br>등록해 보세요.', btnText = '새 일정 등록하기', btnAction = "App.navigate('register')";
    let dep = '--:--', arr = '--:--', tee = '--:--', etaHtml = '', pick = '', tagArr = '골프장', tagTee = '티오프';
    if (!upcoming.length && (State.schedules || []).length) mainHeading = '다음 라운딩을<br>등록해 보세요.';   // 지난 라운딩만 있을 때
    if (upcoming.length) {
      const s = upcoming[0];
      const idx = State.schedules.indexOf(s);
      if (!s.timeline && State.calculateTimeline) { try { State.calculateTimeline(idx); } catch (e) {} }
      const tl = s.timeline || {};
      const dateObj = new Date(s.date);
      const tg = new Date(dateObj); tg.setHours(0, 0, 0, 0);
      const diffDays = Math.round((tg - today) / 864e5);
      const cName = s.course ? s.course.name : (s.courseName || '골프장');
      const msg = this.heroMessage(s, tl, diffDays, dateObj);
      subTag = `${U.esc(cName)} · ${diffDays <= 0 ? 'D-Day' : 'D-' + diffDays}`;
      mainHeading = msg.heading;
      btnText = msg.btnText || '타임라인 보기';
      btnAction = msg.btnAction || `App.viewTimeline(${idx})`;
      if (msg.eta) { try { etaHtml = Timeline.etaLineHtml(s, 'home-eta', 'margin:-6px 0 12px', msg.notLeft ? { notLeft: msg.notLeft } : null); } catch (e) { etaHtml = ''; } }   // 가는 중: 지금 길로 몇 시 도착
      dep = tl.homeDepart || '--:--'; arr = tl.arrival || '--:--'; tee = tl.teeOff || s.teeOff || '--:--';
      tagArr = kindOf(s) === 'round' ? '골프장' : '도착'; tagTee = kindInfo(s).start;
      if (kindOf(s) !== 'round') subTag = `<span class="v2-kind k-${kindOf(s)}">${kindInfo(s).label}</span>` + subTag;
      pick = tl.hasMeetingPoint && tl.meetArrival ? tl.meetArrival : '';   // 친구 집 픽업도 작은 동선에 표시
    }
    // 내 일정으로 등록하지 않은 단체 라운딩이 다음 일정이면: 등록하라고 안내 (출발·골프장·티오프는 등록해야 계산됨)
    let grp = null;
    try {
      const p2 = n => String(n).padStart(2, '0');
      const ymdOf = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
      const mine = new Set((State.schedules || []).map(x => x && x.groupCode).filter(Boolean));
      const list = (typeof Group !== 'undefined' && Group.cachedList) ? Group.cachedList() : [];
      grp = list.filter(x => x && x.code && x.round_date && x.round_date >= ymdOf(today) && !mine.has(x.code) && x.my_status !== 'no' && x.my_status !== 'wait' && !x.cancelled && !(Group.isCancelled && Group.isCancelled(x.code)))   // 불참으로 답한 단체 라운딩은 안내하지 않음
        .sort((x, y) => String(x.round_date).localeCompare(String(y.round_date)) || String(x.tee_off || '').localeCompare(String(y.tee_off || '')))[0] || null;
      // 같은 날이거나 더 이른 내 일정이 있으면 내 일정이 먼저
      if (grp && upcoming.length && ymdOf(new Date(upcoming[0].date)) <= grp.round_date) grp = null;
    } catch (e) { grp = null; }
    if (grp) {
      const gd = new Date(grp.round_date + 'T00:00:00');
      const gDiff = Math.round((gd - today) / 864e5);
      subTag = `${U.esc(grp.course_name || grp.title || '단체 라운딩')} · ${gDiff <= 0 ? 'D-Day' : 'D-' + gDiff} · 단체`;
      mainHeading = `${gd.getMonth() === today.getMonth() ? '' : (gd.getMonth() + 1) + '월 '}${gd.getDate()}일 단체 라운딩<br>일정 등록하세요`;
      btnText = '단체 라운딩 등록';
      btnAction = `Group.openCode(${U.jsq(grp.code)})`;
      dep = '--:--'; arr = '--:--'; tee = '--:--'; etaHtml = ''; pick = '';
    }
    // 12/08: 취소된 단체 모임 확인 (5분에 한 번) — 바뀌면 알람 끄고 홈을 다시 그림
    try {
      if (typeof Group !== 'undefined' && Group.syncCancelled && Date.now() - (this._cxAt || 0) > 5 * 60 * 1000) {
        this._cxAt = Date.now();
        Group.syncCancelled().then(ch => { if (ch && State.screen === 'home') this.render(); }).catch(() => {});
      }
    } catch (e) { /* */ }
    // 단체 목록은 가끔 서버에서 새로 받아 둠 (바뀌었으면 홈을 다시 그림)
    try {
      if (typeof Group !== 'undefined' && Group.refreshListQuiet && Group.signedIn && Group.signedIn() && Date.now() - (this._grpAt || 0) > 5 * 60 * 1000) {
        this._grpAt = Date.now();
        const before = localStorage.getItem('bp_ge_list') || '';
        Group.refreshListQuiet().then(() => { if ((localStorage.getItem('bp_ge_list') || '') !== before && State.screen === 'home') this.render(); }).catch(() => {});
      }
    } catch (e) { /* */ }
    // 단체 링크로 받은 일정인데 로그인 안 함 → 알람이 안 울린다는 걸 홈에서도 알려 줌 (타임라인과 같은 안내)
    // 12/08 점검: 라운딩 전날·당일(티오프 전) 골프장 비 예보가 60% 이상이면 큰 카드 아래 한 줄 (실제 예보 — 골프장 날씨 보기와 같은 곳)
    let rainHtml = '';
    try {
      const s0 = !grp && upcoming[0];
      if (s0 && kindOf(s0) === 'round') {
        const tg0 = new Date(s0.date); tg0.setHours(0, 0, 0, 0);
        const dd = Math.round((tg0 - today) / 864e5);
        const tee0 = State.tlAt ? State.tlAt(s0, s0.teeOff) : null;
        if ((dd === 1 || (dd === 0 && (!tee0 || Date.now() < tee0.getTime()))) && s0.course && s0.course.lat) {
          rainHtml = `<button type="button" class="home-rain" id="home-rain" hidden onclick="App.showWeather(${State.schedules.indexOf(s0)})"></button>`;
          this._fillRain(s0, dd);
        }
      }
    } catch (e) { rainHtml = ''; }
    let cxHtml = '';
    if (cxList.length) {
      const c = cxList[0], ci = State.schedules.indexOf(c);
      cxHtml = `<div class="v2-alarm-box off home-cx" id="home-cx">
          <div><b>🚫 ${U.esc(U.fmtDateShort(new Date(c.date)))} ${U.esc((c.course && c.course.name) || '단체')} 모임이 취소됐어요</b><small>모임을 만든 사람이 취소했어요 · 이 모임 알람은 꺼 두었어요</small></div>
          <button class="v2-btn-line sm" onclick="Home.seenCancel(${ci})">확인</button>
        </div>`;
    }
    let lockHtml = '';
    try {
      const s0 = !grp && upcoming[0];
      if (s0 && Timeline.groupAlarmLocked(s0) && !Timeline.isRoundOver(s0)) {
        lockHtml = `<div class="v2-alarm-box off home-alarm-lock" id="home-alarm-lock">
          <div><b>알람이 꺼져 있어요</b><small>카카오 로그인하면 기상·출발 알람이 울려요</small></div>
          <button class="v2-btn-line sm" onclick="App.navigate('login')">로그인</button>
        </div>`;
      }
    } catch (e) { lockHtml = ''; }
    let doneLine = '';
    if (doneToday) {
      try {
        const m0 = this.heroMessage(doneToday, doneToday.timeline || {}, 0, new Date(doneToday.date));
        doneLine = `<button class="home-done-line" onclick="${m0.btnAction || "Home.openScoreForm()"}">오늘 라운딩 · ${m0.btnText || '스코어 기록하기'} ›</button>`;
      } catch (e) { doneLine = ''; }
    }
    const showTl = true;   // 일정이 없을 때도 출발·골프장·티오프 칸을 --:-- 로 보여 줌
    const heroHtml = `
      <div class="home-glounge-wrapper">
        <div class="home-glounge-hero">
          <div class="glounge-hero-text">
            <div class="hero-sub-tag">${subTag}</div>
            <div class="hero-main-title">${mainHeading}</div>${etaHtml}
            ${showTl ? `
            <div class="hero-inline-timeline${pick ? ' has-pick' : ''}" onclick="${btnAction}">
              <div class="mini-tl-node"><span class="mini-tl-tag tag-depart">출발</span><span class="mini-tl-val">${dep}</span></div>
              ${arrow}${pick ? `
              <div class="mini-tl-node"><span class="mini-tl-tag tag-depart">픽업</span><span class="mini-tl-val">${pick}</span></div>
              ${arrow}` : ''}
              <div class="mini-tl-node"><span class="mini-tl-tag tag-arrival">${tagArr}</span><span class="mini-tl-val">${arr}</span></div>
              ${arrow}
              <div class="mini-tl-node highlight"><span class="mini-tl-tag tag-teeoff">${tagTee}</span><span class="mini-tl-val">${tee}</span></div>
            </div>` : ''}
            <button class="glounge-pill-btn" onclick="${btnAction}">${btnText}
              <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2.5" fill="none"><polyline points="9 18 15 12 9 6"></polyline></svg>
            </button>${doneLine}
          </div>
          <div class="glounge-hero-figure"><img src="img/glounge_hero_golfer.png" alt="" /></div>
        </div>
      </div>`;

    // 2. 스코어 기록 (18홀만 통계)
    let rec = null, best = null, yearly = 0, total = 0;
    try {
      const records = JSON.parse(localStorage.getItem('bp_records_v1') || '{}');
      const dOf = k => (typeof Record !== 'undefined' ? Record.dateOf(k) : String(k).split('#')[0]);
      const isNine = r => (typeof Record !== 'undefined' ? Record.isNine(r) : false);
      const keys = Object.keys(records).filter(k => records[k]).sort((a, b) => dOf(b).localeCompare(dOf(a)) || b.localeCompare(a));
      total = keys.length;
      keys.forEach(k => {
        const r = records[k];
        if (dOf(k).startsWith(String(currentYear))) yearly++;
        if (typeof r.score === 'number' && !isNine(r)) {
          if (!rec) rec = r;
          if (!best || r.score < best.score) best = r;
        }
      });
    } catch (e) { console.warn('Record data parse warning:', e); }

    const scoreHtml = rec ? `
      <div class="v2-score-card" onclick="App.navigate('record')">
        <div class="v2-score-ico">${ico.flag}</div>
        <div class="t"><b>최근 ${rec.score}타 · 베스트 ${best.score}타</b><small>올해 ${yearly}라운드${rec.course ? ' · ' + U.esc(rec.course) : ''}</small></div>
        <button class="v2-score-btn" onclick="event.stopPropagation(); Home.openScoreForm()">기록</button>
      </div>` : `
      <div class="v2-score-card" onclick="Home.openScoreForm()">
        <div class="v2-score-ico">${ico.flag}</div>
        <div class="t"><b>${total ? '스코어를 기록해 보세요' : '첫 스코어를 기록해 보세요'}</b><small>최근 스코어, 라이프 베스트, 올해 라운드가 여기에 쌓여요</small></div>
        <button class="v2-score-btn" onclick="event.stopPropagation(); Home.openScoreForm()">기록</button>
      </div>`;

    // 3. 이번 주
    // 오늘부터 7일 (예전엔 일~토 고정이라 토요일엔 지난 날만 보이고 내일 라운딩이 안 보였음)
    const start = new Date(today);
    let weekHtml = '';
    for (let i = 0; i < 7; i++) { const w = (today.getDay() + i) % 7; weekHtml += `<span class="dn ${w === 0 ? 'sun' : w === 6 ? 'sat' : ''}">${DAYS[w]}</span>`; }
    for (let i = 0; i < 7; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      weekHtml += `<span class="dd ${d.getTime() === today.getTime() ? 'today' : ''}" onclick="Home.openDay(${d.getFullYear()},${d.getMonth()},${d.getDate()})">${d.getDate()}</span>`;
    }
    for (let i = 0; i < 7; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      weekHtml += `<span class="dot">${State.hasScheduleOnDate(d.getFullYear(), d.getMonth(), d.getDate()) ? '<i></i>' : ''}</span>`;
    }

    const pm = Points.meta();
    const third = App.COMMUNITY_OPEN
      ? `<div class="v2-tile" onclick="App.navigate('community')"><i class="img" style="background:#faf5ff"><img src="img/icons/community.png?v=1" alt=""></i><span>커뮤니티</span></div>`
      : '';

    el.innerHTML = `
      <div class="screen-scroll dash-scroll bg-light">
        ${heroHtml}
        <div class="home-glounge-sheet v2-home-sheet">
        <div class="v2-home-body">
          ${cxHtml}${rainHtml}${lockHtml}${typeof Club !== 'undefined' && Group.signedIn() ? Club.todoHTML() : ''}
          <div class="v2-new-pair">
            <div class="v2-new-card" onclick="App.navigate('register')">
              <div class="v2-new-ico img"><img src="img/icons/register.png?v=1" alt=""></div>
              <div class="v2-new-txt"><b>새 라운딩 등록</b><small>출발시간 자동계산</small></div>
            </div>
            <div class="v2-new-card" onclick="Group.openList()">
              <div class="v2-new-ico img" style="background:#fef9c3"><img src="img/icons/group.png?v=1" alt=""></div>
              <div class="v2-new-txt"><b>단체 등록<i class="pro-tag inline">PRO</i></b><small>${typeof Club !== 'undefined' && Club.on() ? '모임 · 연단체 관리' : '링크로 한 번에 공유'}</small></div>
            </div>
          </div>
          <div class="v2-card">
            <div class="v2-week-head"><span class="v2-h2">이번 주</span><button class="v2-link" onclick="App.navigate('calendar')">전체 일정</button></div>
            <div class="v2-week">${weekHtml}</div>
          </div>
          ${typeof AutoNav !== 'undefined' && AutoNav.promoHtml ? AutoNav.promoHtml() : ''}
          ${scoreHtml}
          <div class="v2-tiles">
            <div class="v2-tile" onclick="App.navigate('raffle')"><i class="img" style="background:#fdf2f8"><img src="img/icons/raffle.png?v=1" alt=""></i><span>럭키드로우</span></div>
            <div class="v2-tile" onclick="App.navigate('restaurant')"><i class="img" style="background:#fff7ed"><img src="img/icons/restaurant.png?v=1" alt=""></i><span>추천맛집</span></div>
            ${third}
            <div class="v2-tile" onclick="App.navigate('market')"><i class="img" style="background:#ecfeff"><img src="img/icons/market.png?v=1" alt=""></i><span>마켓</span></div>
          </div>
          <div class="v2-point-row">
            <span class="lbl">내 포인트 <b><span data-points>${Points.balance().toLocaleString()}</span> P</b></span>
            <button class="v2-ad-btn" onclick="Profile.watchAd()">광고 보고 ${pm.ad_points}P 받기</button>
          </div>
          </div>
        </div>
      </div>
    `;
  },

  /** 이번 주 날짜를 누르면 그 날짜의 일정 화면 */
  openDay(y, m, d) {
    State.calYear = y; State.calMonth = m;
    Calendar._pendingSel = { y, m, d };
    App.navigate('calendar');
  }
};
