/* =========================================
   BuddyPlanner — 단체 일정 (총무가 만드는 모임 라운딩)
   · 총무: 만들기, 참석자 관리, 조 편성·차량 배정 (로그인 필요)
   · 참석자: 카톡 링크로 들어와 내 이름 고르고 참석/불참 (로그인 없어도 됨)
   · 단체 톡방: 로그인한 총무·참석자만
   서버: supabase/010_group_events.sql (ge_* 함수)
   ========================================= */

const Group = {
  view: 'list',          // list | create | detail | chat | edit
  code: null,
  ev: null,
  list: [],
  pickId: null,          // (비로그인) 이 기기에서 고른 내 이름
  chat: [], chatTimer: null, chatMe: null, chatErr: '',
  loading: false,
  BASE_URL: 'https://buddyplanner.kr',

  /* ── 기기에 저장: 링크별 비밀 토큰과 내가 고른 이름 ── */
  _store(key) { try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { return {}; } },
  _save(key, obj) { try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) { } },
  token(code) {
    const all = this._store('bp_ge_tok');
    if (!all[code]) {
      const a = new Uint8Array(16);
      (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach((_, i) => { a[i] = Math.random() * 256; });
      all[code] = 'ge-' + Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
      this._save('bp_ge_tok', all);
    }
    return all[code];
  },
  myPick(code) { return this._store('bp_ge_me')[code] || null; },
  setMyPick(code, id) { const all = this._store('bp_ge_me'); if (id) all[code] = id; else delete all[code]; this._save('bp_ge_me', all); },

  signedIn() { return typeof Cloud !== 'undefined' && Cloud.isConfigured() && Cloud.isSignedIn(); },
  async rpc(fn, body, anon = false) {
    const path = `rest/v1/rpc/${fn}`;
    return anon ? Cloud.publicApi(path, { method: 'POST', body }) : Cloud._api(path, { method: 'POST', body });
  },

  /* ── 진입 ── */
  init() {
    if (this.view !== 'chat') this.stopChat();
    if (this.view === 'detail' && this.code) { this.render(); this.load(); return; }
    if (this.view === 'chat' && this.code) { this.render(); this.startChat(); return; }
    if (this.view !== 'create' && this.view !== 'edit') this.view = 'list';
    this.render();
    if (this.view === 'list') this.loadList();
  },
  openList() { this.stopChat(); this.view = 'list'; App.navigate('group'); },
  openCode(code, memberId) {
    code = String(code || '').toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 16);
    if (code.length !== 16) return false;
    this.stopChat();
    this.code = code; this.ev = null; this.view = 'detail'; this.pickId = this.myPick(code);
    // 개인 문자 링크(&m=번호)로 열면 그 이름을 미리 골라 둠 (이미 다른 이름을 골랐으면 그대로)
    if (!this.pickId && memberId) { this.pickId = Number(memberId) || null; this._pickFromLink = true; }
    App.navigate('group');
    return true;
  },

  /** 캘린더 표시용: 내 단체 일정 목록 (마지막으로 받은 목록을 기기에 저장해 두고 씀) */
  cachedList() {
    let base = this.list && this.list.length ? this.list : null;
    if (!base) { try { base = JSON.parse(localStorage.getItem('bp_ge_list') || '[]') || []; } catch (e) { base = []; } }
    return this._withJoined(base);
  },
  /* 12/19: 앱에서 단체 링크를 열면 '내 단체 일정'에 바로 들어감 (로그인 없어도) · 지우면 목록·달력에서 빠짐 */
  _joined() { try { return JSON.parse(localStorage.getItem('bp_ge_joined') || '{}') || {}; } catch (e) { return {}; } },
  _hidden() { try { return JSON.parse(localStorage.getItem('bp_ge_hidden') || '{}') || {}; } catch (e) { return {}; } },
  _remember(e) {
    if (!e || !this.code || !U.isNativeApp()) return;
    const all = this._joined();
    all[this.code] = { code: this.code, title: e.title, course_name: (e.course || {}).name || '', round_date: e.round_date, tee_off: e.tee_off, i_am_owner: !!e.i_am_owner,
      yes_count: e.members.filter(m => m.status === 'yes').length, total: e.members.length, joined_at: (all[this.code] || {}).joined_at || Date.now() };
    this._save('bp_ge_joined', all);
    const h = this._hidden(); if (h[this.code]) { delete h[this.code]; this._save('bp_ge_hidden', h); }   // 지웠던 모임 링크를 다시 열면 다시 들어옴
  },
  _withJoined(list) {
    const hid = this._hidden(); const seen = {}; const out = [];
    (list || []).forEach(x => { if (x && x.code && !hid[x.code] && !seen[x.code]) { seen[x.code] = 1; out.push(x); } });
    Object.values(this._joined()).forEach(x => { if (x && x.code && !hid[x.code] && !seen[x.code]) { seen[x.code] = 1; out.push(x); } });
    return out.sort((a, b) => String(a.round_date).localeCompare(String(b.round_date)));
  },
  /** 단체 일정 지우기: 내 목록·달력에서 빼고, 이 모임으로 만든 내 일정도 지울지 물어봄 */
  removeMine(code) {
    code = code || this.code; if (!code) return;
    const x = this.cachedList().find(v => v.code === code) || {};
    const owner = x.i_am_owner || (this.ev && this.code === code && this.ev.i_am_owner);
    if (!confirm(`'${x.title || '이 단체 일정'}'을(를) 내 목록에서 지울까요?${owner ? '\n(다른 참석자 화면에서는 그대로 보여요. 모임 자체를 없애려면 수정에서 모임 취소를 해 주세요)' : ''}`)) return;
    const linked = (State.schedules || []).filter(sc => sc && sc.groupCode === code);
    if (linked.length && confirm('이 모임으로 만든 내 일정(출발 시간·알람)도 같이 지울까요?')) {
      linked.forEach(sc => { try { if (typeof Timeline !== 'undefined' && Timeline.clearSchedAlarms) Timeline.clearSchedAlarms(sc, true); } catch (e) { } });
      State.schedules = State.schedules.filter(sc => !linked.includes(sc));
      State.saveSchedules();
    }
    const h = this._hidden(); h[code] = Date.now(); this._save('bp_ge_hidden', h);
    const j = this._joined(); delete j[code]; this._save('bp_ge_joined', j);
    U.toast('단체 일정을 지웠어요');
    this.openList();
  },
  _cacheList() { try { localStorage.setItem('bp_ge_list', JSON.stringify((this.list || []).map(x => ({ code: x.code, title: x.title, course_name: x.course_name, round_date: x.round_date, tee_off: x.tee_off, i_am_owner: x.i_am_owner, my_status: x.my_status, yes_count: x.yes_count, total: x.total })))); } catch (e) { } },
  /** 캘린더에서 부름: 서버에서 목록만 새로 받아 저장 (단체 화면은 다시 그리지 않음) */
  async refreshListQuiet() {
    if (!this.signedIn()) return this.cachedList();
    try { this.list = (await this.rpc('ge_my_list', {})) || []; this._cacheList(); } catch (e) { }
    return this.cachedList();
  },
  groupsOn(y, m, d) {
    const p = n => String(n).padStart(2, '0');
    const ymd = `${y}-${p(m + 1)}-${p(d)}`;
    return this.cachedList().filter(x => x && x.round_date === ymd);
  },

  async loadList() {
    if (!this.signedIn()) { this.list = this._withJoined([]); this.render(); return; }
    try { this.list = (await this.rpc('ge_my_list', {})) || []; this._cacheList(); } catch (e) { try { this.list = JSON.parse(localStorage.getItem('bp_ge_list') || '[]') || []; } catch (er) { this.list = []; } }
    this.list = this._withJoined(this.list);
    if (this.view === 'list') this.render();
  },

  async load() {
    if (!this.code) return;
    this.loading = !this.ev;
    try {
      const r = await this.rpc('ge_view', { p_code: this.code }, true);
      if (!r || !r.ok) { this.ev = null; this.err = '단체 일정을 찾을 수 없어요. 링크를 다시 확인해 주세요.'; }
      else {
        this.ev = r.event; this.err = '';
        this._remember(this.ev);
        if (this.ev.my_member_id) { this.pickId = this.ev.my_member_id; this.setMyPick(this.code, this.pickId); }
        if (this.pickId && !this.ev.members.some(m => m.id === this.pickId)) { this.pickId = null; this.setMyPick(this.code, null); }
        if (this._pickFromLink) {
          const pm = this._member(this.pickId);
          if (pm && !pm.claimed && !pm.is_owner) this.setMyPick(this.code, this.pickId); else this.pickId = this.myPick(this.code);
          this._pickFromLink = false;
        }
      }
    } catch (e) {
      this.err = '불러오지 못했어요. 인터넷 연결을 확인해 주세요.';
    }
    this.loading = false;
    if (this.view === 'detail' || this.view === 'edit') this.render();
    if (this.ev && this.code) { const c = this.code; this.syncCancelled([c]).then(ch => { if (ch && this.code === c && this.view === 'detail') this.render(); }).catch(() => {}); }
  },

  /* ── 공통 ── */
  _date(d) {
    if (!d) return '';
    const x = new Date(String(d).length <= 10 ? d + 'T00:00:00' : d);
    return `${x.getMonth() + 1}월 ${x.getDate()}일(${['일', '월', '화', '수', '목', '금', '토'][x.getDay()]})`;
  },
  _minus(t, min) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); if (!m) return '';
    let v = (+m[1]) * 60 + (+m[2]) - min; v = (v + 1440) % 1440;
    return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
  },
  _el() { return U.$('#screen-group'); },
  _member(id) { return this.ev && this.ev.members.find(m => m.id === id); },
  /** 그 차에 타는 사람 — 불참으로 바꾼 사람은 빼요 (12/22: 불참한 사람을 태우러 새벽에 수원역까지 들르던 것) */
  _ridersOf(id) { return ((this.ev && this.ev.members) || []).filter(x => x.car_driver_id === id && x.status !== 'no'); },
  _avatar(name) {
    const colors = ['#fde68a', '#bfdbfe', '#bbf7d0', '#fecaca', '#ddd6fe', '#fed7aa', '#a5f3fc', '#fbcfe8'];
    let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `<div class="gp-av" style="background:${colors[h % colors.length]}">${U.esc(String(name).slice(0, 1))}</div>`;
  },
  _moveText(m) {
    if (m.status === 'no') return '이번엔 불참';
    if (m.transport === 'self') {
      const riders = this._ridersOf(m.id).map(x => x.name);
      return `🚗 직접 운전${riders.length ? ` · ${riders.map(U.esc).join(', ')} 태움` : ''}`;
    }
    if (m.transport === 'ride') {
      const d = this._member(m.car_driver_id);
      return d ? `${U.esc(d.name)} 차 탑승${m.ride_note ? ` · ${U.esc(m.ride_note)}` : ''}` : `차 얻어 타기 희망${m.ride_note ? ` · ${U.esc(m.ride_note)}` : ''}`;
    }
    if (m.status === 'pending') return m.claimed ? '응답 중' : '아직 확인 안 함';
    return m.ride_note ? U.esc(m.ride_note) : '이동 방법 미정';
  },
  _statusChip(m) {
    if (m.status === 'yes') return '<span class="gp-st ok">참석</span>';
    if (m.status === 'no') return '<span class="gp-st no">불참</span>';
    return '<span class="gp-st wait">대기</span>';
  },

  /* ── 조편성 ── */
  _teamMeta(no) { const T = (this.ev && this.ev.teams) || []; return T.find(t => t.no === no) || null; },
  _hasTeamTimes() { return ((this.ev && this.ev.teams) || []).some(t => t.tee); },
  /** 그 사람의 티업: 조 티업 → 없으면 대표 티오프 */
  _teeFor(m) { const t = m && m.team_no ? this._teamMeta(m.team_no) : null; return (t && t.tee) || (this.ev && this.ev.tee_off) || ''; },
  _teamLabel(no) {
    const t = this._teamMeta(no);
    return `${no}조${t && t.tee ? ` · ${t.tee}` : ''}${t && t.course ? ` · ${U.esc(t.course)}` : ''}`;
  },
  personalUrl(m) { return `${this.shareUrl()}&m=${m.id}`; },
  /** 사람별 문자 (그 사람 링크로 열면 이름이 미리 골라져 있음) */
  _smsBody(m) {
    const e = this.ev; const t = this._teamMeta(m.team_no);
    const lines = [`⛳ ${e.title}`, `${this._date(e.round_date)} ${e.course.name}`];
    if (m.team_no) lines.push(`${m.name}님은 ${m.team_no}조 · 티업 ${this._teeFor(m)}${t && t.course ? ` · ${t.course}` : ''}`);
    if (e.meal_before && e.meal_time) lines.push(`아침 ${e.meal_time} ${e.meal_before.name}`);
    lines.push('', '내 일정·일어날 시간 보기 👇', this.personalUrl(m));
    return lines.join('\n');
  },
  /** 12/19: 날짜 칸 — 아이폰 기본 달력 대신 일정 등록과 같은 휠 (오늘·내일 + 요일) */
  _dtRel(ymd) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return '';
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const n = Math.round((new Date(ymd + 'T00:00:00') - t) / 864e5);
    return n === 0 ? '오늘' : n === 1 ? '내일' : n === 2 ? '모레' : n > 0 ? `${n}일 뒤` : `${-n}일 전`;
  },
  _dtTxt(ymd) { return /^\d{4}-\d{2}-\d{2}$/.test(ymd || '') ? U.fmtDateShort(new Date(ymd + 'T00:00:00')) : '날짜를 골라 주세요'; },
  _dateBtn(ymd) {
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(ymd || '');
    return `<button type="button" class="r-dt gp-dt" onclick="Group.openDatePicker()">
      <span class="r-dt-txt"><small id="gp-dt-rel">${this._dtRel(ymd)}</small><b id="gp-dt" class="${ok ? '' : 'is-empty'}">${this._dtTxt(ymd)}</b></span>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
    </button><input id="gp-date" type="hidden" value="${ok ? ymd : ''}">`;
  },
  openDatePicker() {
    const p2 = n => String(n).padStart(2, '0'), ymdOf = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const curV = (U.$('#gp-date') || {}).value || '';
    const cur = /^\d{4}-\d{2}-\d{2}$/.test(curV) ? new Date(curV + 'T00:00:00') : new Date(today.getTime() + 864e5);
    let start = new Date(today); if (cur < start) start = new Date(cur);   // 지난 모임 수정 땐 그 날짜부터
    const days = []; for (let d = new Date(start); days.length < 420; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push(d);
    let idx = days.findIndex(d => ymdOf(d) === ymdOf(cur)); if (idx < 0) idx = 0;
    const REL = { 0: '오늘', 1: '내일', 2: '모레' };
    const html = days.map(d => { const n = Math.round((d - today) / 864e5), w = d.getDay(); return `<div class="wheel-item" data-val="${ymdOf(d)}">${REL[n] ? `<em>${REL[n]}</em>` : ''}${d.getMonth() + 1}월 ${d.getDate()}일 <span class="wd${w === 6 ? ' sat' : w === 0 ? ' sun' : ''}">(${U.DAYS[w]})</span></div>`; }).join('');
    App.showModal('언제 모이나요?', `
      <div class="wheel-picker r-dtw gp-dtw"><div class="wheel-sel-bar"></div><div class="wheel-col w-d" id="w-gp-day">${html}</div></div>
      <div class="r-dtw-btns"><button type="button" class="c" onclick="App.closeModal()">취소</button><button type="button" class="s" onclick="Group.confirmDate()">선택</button></div>`);
    setTimeout(() => {
      const col = U.$('#w-gp-day'); if (!col) return;
      col.scrollTop = idx * 44;
      col.addEventListener('scroll', () => { clearTimeout(col.snapTimer); col.snapTimer = setTimeout(() => Register.updateWheelActive(col), 60); });
      Register.updateWheelActive(col);
    }, 100);
  },
  confirmDate() {
    const col = U.$('#w-gp-day'); if (!col) return;
    const it = col.querySelectorAll('.wheel-item')[Math.round(col.scrollTop / 44)]; if (!it) return;
    const ymd = it.dataset.val;
    const inp = U.$('#gp-date'); if (inp) inp.value = ymd;
    if (this.form) this.form.date = ymd;
    const b = U.$('#gp-dt'); if (b) { b.textContent = this._dtTxt(ymd); b.classList.remove('is-empty'); }
    const r = U.$('#gp-dt-rel'); if (r) r.textContent = this._dtRel(ymd);
    App.closeModal(); U.haptic && U.haptic();
  },
  /** 날짜 칸 옆 요일 '(토)' */
  _dateWd(el) { const w = document.getElementById('gp-date-wd'); if (w) w.innerHTML = U.wdTag(el && el.value); },
  _smsHref(phones, body) {
    const sep = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? '&' : '?';
    return `sms:${phones.join(',')}${sep}body=${encodeURIComponent(body)}`;
  },
  smsMember(id, ev) {
    if (ev) ev.stopPropagation();
    const m = this._member(id); if (!m || !m.phone) return;
    location.href = this._smsHref([m.phone], this._smsBody(m));
  },
  smsTeam(no) {
    const list = this.ev.members.filter(m => m.team_no === no && m.phone && !m.is_owner);
    if (!list.length) { U.toast('이 조에는 전화번호가 없어요.'); return; }
    const e = this.ev; const t = this._teamMeta(no);
    const body = [`⛳ ${e.title}`, `${this._date(e.round_date)} ${e.course.name}`, `${no}조 · 티업 ${(t && t.tee) || e.tee_off}${t && t.course ? ` · ${t.course}` : ''}`,
      `${this.ev.members.filter(m => m.team_no === no).map(m => m.name).join(', ')}`, '', '링크에서 내 이름을 누르면 일어날 시간까지 보여요 👇', this.shareUrl()].join('\n');
    location.href = this._smsHref(list.map(m => m.phone), body);
  },
  /** 조편성표 글 (카톡·복사용) */
  lineupText() {
    const e = this.ev;
    const nos = [...new Set(e.members.map(m => m.team_no).filter(Boolean))].sort((a, b) => a - b);
    return nos.map(no => `${this._teamLabel(no).replace(/&amp;/g, '&')}: ${e.members.filter(m => m.team_no === no).map(m => m.name).join(', ')}`).join('\n');
  },

  /* ── 내 일정 (받는 사람): 조·티업 + 몇 시에 일어나야 하는지 ── */
  _wake: {},
  _myCardHTML(me) {
    const e = this.ev; if (!me || me.status === 'no') return '';
    const tee = this._teeFor(me); const t = this._teamMeta(me.team_no);
    const w = this._wake[this.code + ':' + me.id];
    const meal = e.meal_before && e.meal_time ? `<div class="gm-row"><span>🍲 아침</span><b>${U.esc(e.meal_time)} ${U.esc(e.meal_before.name)}</b></div>` : '';
    let wake;
    if (!w) wake = `<button class="gp-btn navy" onclick="Group.calcWake()">⏰ 몇 시에 일어나야 하는지 보기</button>`;
    else if (w.loading) wake = `<div class="gm-wake wait">출발 시간을 계산하는 중…</div>`;
    else if (w.err) wake = `<div class="gm-wake wait">${U.esc(w.err)}</div><button class="gp-btn line" onclick="Group.calcWake(true)">다시 계산</button>`;
    else wake = `
      <div class="gm-wake">
        <div><span>기상</span><b>${w.wake}</b></div><i>›</i>
        <div><span>출발</span><b>${w.depart}</b></div><i>›</i>
        <div><span>${w.toMeal ? '식당 도착' : '도착'}</span><b>${w.arrive}</b></div>
      </div>
      <div class="gm-base">${w.base === 'home' ? '🏠 집' : '📍 지금 위치'}에서 차로 약 ${w.min}분${w.est ? ' (거리로 어림)' : ''} · 준비 ${w.prep}분 <button class="gp-link" onclick="Group.calcWake(true)">다시 계산</button></div>`;
    return `
      <div class="gp-card gm-card">
        <div class="gm-title">${U.esc(me.name)}님 일정</div>
        <div class="gm-row"><span>⛳ 내 조</span><b>${me.team_no ? `${me.team_no}조` : '조 미정'}${t && t.course ? ` · ${U.esc(t.course)}` : ''}</b></div>
        <div class="gm-row"><span>🕖 티업</span><b class="gold">${U.esc(tee)}</b></div>
        ${meal}
        ${wake}
        ${typeof AutoNav !== 'undefined' ? AutoNav.quickHTML([
          e.meal_before ? { label: '아침 식당', name: e.meal_before.name, lat: e.meal_before.lat, lng: e.meal_before.lng } : null,
          e.course ? { label: '골프장', name: e.course.name, lat: e.course.lat, lng: e.course.lng } : null,
          e.meal_after ? { label: '뒤풀이', name: e.meal_after.name, lat: e.meal_after.lat, lng: e.meal_after.lng } : null,
        ]) : ''}
      </div>`;
  },
  /** 12/20 참석자 카드 하나: 내 조·티업·아침 → 기상·출발·도착 → 출발지·준비·먼저 갈 곳·가는 방법 → [내 일정에 등록] */
  _mergedCardHTML(me) {
    const e = this.ev; const q = this._qa(); const linked = this._linkedSchedule();
    const tee = this._teeFor(me); const t = this._teamMeta(me.team_no);
    const key = this.code + ':' + me.id; const w = this._wake[key];
    if (!w || (!w.loading && (w.prep !== q.prep || w.startKey !== q.start || w.route !== q.route))) setTimeout(() => this.calcWake(true), 0);
    const seg = (k, list) => `<div class="gq-seg">${list.map(([v, label]) => `<button type="button" class="${String(q[k]) === String(v) ? 'on' : ''}" onclick="Group.setQa('${k}', ${typeof v === 'number' ? v : `'${v}'`})">${label}</button>`).join('')}</div>`;
    const P = [30, 45, 60, 90]; if (!P.includes(q.prep)) { P.push(q.prep); P.sort((a, b) => a - b); }
    const meal = e.meal_before && e.meal_before.lat;
    const mv = me.transport === 'ride' ? 'ride' : 'self';
    let wake;
    if (!w || w.loading) wake = `<div class="gm-wake wait">출발 시간을 계산하는 중…</div>`;
    else if (w.err) wake = `<div class="gm-wake wait">${U.esc(w.err)}</div>`;
    else wake = `<div class="gm-wake"><div><span>기상</span><b>${w.wake}</b></div><i>›</i><div><span>출발</span><b>${w.depart}</b></div><i>›</i><div><span>${w.toMeal ? '식당 도착' : '도착'}</span><b>${w.arrive}</b></div></div>
      <div class="gm-base">${w.base === 'home' ? '🏠 집' : w.base === 'office' ? '🏢 회사' : '📍 지금 위치'}에서 차로 약 ${w.min}분${w.est ? ' (거리로 어림)' : ''}</div>`;
    return `
      <div class="gp-card gm-card">
        <div class="gm-head"><div class="gm-title">${U.esc(me.name)}님 일정</div><button class="gp-link danger" onclick="Group.becomeAbsent()">불참으로 바꾸기</button></div>
        ${linked ? (this._alarmOnFor(linked) ? '<div class="gm-done">✓ 내 일정에 등록됨 · 알람 켜짐</div>' : '<div class="gm-done off">✓ 내 일정에 등록됨 · 알람 꺼짐 (카카오 로그인하면 울려요)</div>') : ''}
        <div class="gm-row"><span>⛳ 내 조</span><b>${me.team_no ? `${me.team_no}조` : '조 미정'}${t && t.course ? ` · ${U.esc(t.course)}` : ''}</b></div>
        <div class="gm-row"><span>🕖 티업</span><b class="gold">${U.esc(tee)}</b></div>
        ${e.meal_before && e.meal_time ? `<div class="gm-row"><span>🍲 아침</span><b>${U.esc(e.meal_time)} ${U.esc(e.meal_before.name)}</b></div>` : ''}
        ${wake}
        ${linked ? '' : `<div class="gq-card gq-in">
          <div class="lab">어디서 출발해요?</div>
          ${seg('start', [['집', '🏠 집'], ['회사', '🏢 회사'], ['직접 입력', '✏️ 직접 입력']])}
          <div class="lab">준비 시간</div>
          ${seg('prep', P.map(v => [v, v + '분']))}
          ${meal ? `<div class="lab">어디로 먼저 가요?</div>${seg('route', [['course', '⛳ 골프장'], ['meal', '🍲 아침 식당']])}` : ''}
          <div class="lab">어떻게 가요?</div>
          <div class="gq-seg"><button type="button" class="${mv === 'self' ? 'on' : ''}" onclick="Group.setMove2('self')">🚗 내 차로</button><button type="button" class="${mv === 'ride' ? 'on' : ''}" onclick="Group.setMove2('ride')">🙋 얻어 탈래요</button></div>
          ${mv === 'ride' ? `<input id="gp-ridenote" class="gp-input" maxlength="40" placeholder="어디서 타면 좋을지 (예: 수원역)" value="${U.esc(me.ride_note || '')}" onchange="Group.setMove2('ride')">` : ''}
        </div>`}
        ${linked ? `<button class="gp-btn navy" onclick="App.viewTimeline(${State.schedules.indexOf(linked)})">내 일정 타임라인 보기</button>`
          : `<button class="gp-btn navy" onclick="Group.quickAdd()">📅 내 일정에 등록</button><div class="gm-hint">누르면 내 일정에 들어가고 타임라인이 열려요</div>`}
        ${typeof AutoNav !== 'undefined' ? AutoNav.quickHTML([
          e.meal_before ? { label: '아침 식당', name: e.meal_before.name, lat: e.meal_before.lat, lng: e.meal_before.lng } : null,
          e.course ? { label: '골프장', name: e.course.name, lat: e.course.lat, lng: e.course.lng } : null,
          e.meal_after ? { label: '뒤풀이', name: e.meal_after.name, lat: e.meal_after.lat, lng: e.meal_after.lng } : null,
        ]) : ''}
      </div>`;
  },
  /** 내 일정 알람이 실제로 울리는지 (단체 링크로 받은 일정은 로그인 전엔 잠김) */
  _alarmOnFor(sc) {
    if (!sc || sc.alarmOff) return false;
    try { if (typeof Timeline !== 'undefined' && Timeline.groupAlarmLocked && Timeline.groupAlarmLocked(sc)) return false; } catch (e) { }
    return true;
  },
  /** 서버에 참석/불참 알리기 (조용히) */
  async _respondQuiet(me, status) {
    const note = U.$('#gp-ridenote');
    if (me.transport === 'ride' && note) me.ride_note = note.value;
    const r = await this.rpc('ge_respond', {
      p_code: this.code, p_member: me.id, p_token: this.token(this.code), p_status: status,
      p_transport: status === 'yes' ? (me.transport || 'self') : null,
      p_ride_note: status === 'yes' && me.transport === 'ride' ? (me.ride_note || null) : null
    }, true);
    if (r && r.error === 'taken') { U.toast('다른 기기에서 이미 고른 이름이에요. 모임을 만든 사람에게 풀어 달라고 하세요.'); this.unpick(); return false; }
    if (!r || !r.ok) throw new Error(r && r.error);
    me.status = status; return true;
  },
  async setMove2(t) {
    const me = this._member(this.pickId); if (!me) return;
    // 12/22: 다시 그리기 전에 적은 '탈 곳'을 먼저 받아 둠 (전에는 다시 그리면서 '수원역'이 지워지고 빈 값이 서버로 감)
    const note = U.$('#gp-ridenote'); if (note) me.ride_note = String(note.value || '').trim();
    me.transport = t; this.render();
    try { await this._respondQuiet(me, 'yes'); } catch (err) { U.toast('저장하지 못했어요. 인터넷 연결을 확인해 주세요.'); }
  },
  /** 이름 고르기 전: 불참 알리기 → 이름 고르는 창 */
  openAbsent() {
    const e = this.ev; if (!e) return;
    const list = e.members.filter(m => !m.is_owner);
    this._absentPick = null;
    App.showModal('누가 못 가나요?', `
      <div style="font-size:14px;color:#64748b;margin:-4px 0 12px;">내 이름을 고르고 아래 버튼을 눌러 주세요</div>
      <div class="gp-pickrow" id="gp-absent-names">${list.map(m => `<button data-id="${m.id}" onclick="Group._pickAbsent(${m.id})">${U.esc(m.name)}</button>`).join('')}</div>
      <div class="gp-two" style="margin-top:6px;"><button class="gp-btn line" onclick="App.closeModal()">취소</button><button class="gp-btn del" id="gp-absent-go" disabled onclick="Group.confirmAbsent()">불참으로 알리기</button></div>`);
  },
  _pickAbsent(id) {
    this._absentPick = id; const m = this._member(id);
    document.querySelectorAll('#gp-absent-names button').forEach(b => b.classList.toggle('no', Number(b.dataset.id) === id));
    const go = U.$('#gp-absent-go'); if (go) { go.disabled = false; go.textContent = `${m ? m.name : ''} 불참으로 알리기`; }
  },
  async confirmAbsent() {
    const m = this._member(this._absentPick); if (!m) return;
    App.closeModal();
    this.pickId = m.id; this.setMyPick(this.code, m.id);
    try { if (await this._respondQuiet(m, 'no')) U.toast('불참으로 알렸어요.'); } catch (err) { U.toast('보내지 못했어요. 잠시 후 다시 해 주세요.'); }
    await this.load();
  },
  /** 등록했다가 못 가게 됐을 때 */
  async becomeAbsent() {
    const me = this._member(this.pickId); if (!me) return;
    if (!confirm(`${me.name}님, 이번 모임에 불참으로 바꿀까요?`)) return;
    try { await this._respondQuiet(me, 'no'); } catch (err) { U.toast('보내지 못했어요. 잠시 후 다시 해 주세요.'); return; }
    const linked = (State.schedules || []).filter(sc => sc && sc.groupCode === this.code);
    if (linked.length && confirm('이 모임으로 만든 내 일정(출발 시간·알람)도 지울까요?')) {
      linked.forEach(sc => { try { if (typeof Timeline !== 'undefined' && Timeline.clearSchedAlarms) Timeline.clearSchedAlarms(sc, true); } catch (er) { } });
      State.schedules = State.schedules.filter(sc => !linked.includes(sc)); State.saveSchedules();
    }
    U.toast('불참으로 알렸어요.');
    await this.load();
  },
  async rejoin() {
    const me = this._member(this.pickId); if (!me) return;
    try { await this._respondQuiet(me, 'yes'); U.toast('참석으로 바꿨어요.'); } catch (err) { U.toast('보내지 못했어요. 잠시 후 다시 해 주세요.'); }
    await this.load();
  },

  /** 기준: 집 주소가 있으면 집, 없으면 지금 위치 (앱 없이 카톡 링크로 열어도 동작) */
  async calcWake(force) {
    const e = this.ev; const me = this._member(this.pickId) || (e.i_am_owner ? e.members.find(m => m.is_owner) : null);
    if (!me) return;
    const key = this.code + ':' + me.id;
    if (this._wake[key] && !force && !this._wake[key].err) return;
    this._wake[key] = { loading: true }; this.render();
    const q = this._qa();
    const A = State.userAddresses || {};
    const pickAddr = q.start === '회사' ? (A.office && A.office.lat ? { a: A.office, base: 'office' } : null) : q.start === '집' ? (A.home && A.home.lat ? { a: A.home, base: 'home' } : null) : null;
    const home = A.home && A.home.lat ? A.home : null;
    let from = pickAddr ? { lat: pickAddr.a.lat, lng: pickAddr.a.lng, base: pickAddr.base } : (q.start === '집' && home ? { lat: home.lat, lng: home.lng, base: 'home' } : null);
    if (!from) {
      from = await new Promise(res => {
        if (!navigator.geolocation) return res(null);
        let done = false; const fin = v => { if (!done) { done = true; res(v); } };
        setTimeout(() => fin(null), 9000);
        navigator.geolocation.getCurrentPosition(p => fin({ lat: p.coords.latitude, lng: p.coords.longitude, base: 'here' }), () => fin(null), { timeout: 8000, maximumAge: 600000 });
      });
    }
    if (!from) { this._wake[key] = { err: '위치를 알 수 없어요. 위치 권한을 켜거나, 앱에서 집 주소를 넣어 주세요.', prep: q.prep, startKey: q.start, route: q.route }; this.render(); return; }
    const toMeal = !!(e.meal_before && e.meal_time && e.meal_before.lat) && q.route === 'meal';
    const dest = toMeal ? e.meal_before : e.course;
    let min = null, est = false;
    try { min = await TmapAPI.getRouteTime(from.lng, from.lat, dest.lng, dest.lat); } catch (err) { min = null; }
    if (!min) { est = true; min = (typeof Register !== 'undefined' && Register.estimateDriveMin) ? Register.estimateDriveMin(from.lng, from.lat, dest.lng, dest.lat) : 60; }
    const prep = q.prep || 30;
    const arrive = toMeal ? e.meal_time : this._minus(this._teeFor(me), 40);   // 티업 40분 전 도착 (앱 일정과 같은 기준)
    const depart = this._minus(arrive, min);
    this._wake[key] = { wake: this._minus(depart, prep), depart, arrive, min, est, prep, base: from.base, toMeal, startKey: q.start, route: q.route };
    this.render();
  },

  render() {
    const el = this._el(); if (!el) return;
    if (this.view === 'import') return this.renderImport(el);
    if (this.view === 'create' || this.view === 'edit') return this.renderForm(el);
    if (this.view === 'chat') return this.renderChat(el);
    if (this.view === 'detail') return this.renderDetail(el);
    return this.renderList(el);
  },

  /* ── 목록 ── */
  renderList(el) {
    const signed = this.signedIn();
    const items = (this.list || []).map(x => `
      <div class="gp-item" onclick="Group.openCode('${U.esc(x.code)}')">
        <div class="gp-item-top"><span class="gp-item-t">${U.esc(x.title)}</span>${x.i_am_owner ? '<span class="gp-badge">내가 만든 모임</span>' : '<span class="gp-badge sub">참석</span>'}</div>
        <div class="gp-item-m">⛳ ${U.esc(x.course_name)} · ${this._date(x.round_date)} ${U.esc(x.tee_off)}</div>
        <div class="gp-item-c">참석 ${x.yes_count}/${x.total}</div>
      </div>`).join('');
    const back = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
    const cards = (this.list || []).map(x => `
      <div class="v2-card" style="cursor:pointer;" onclick="Group.openCode(${U.jsq(x.code)})">
        <div class="v2-rcard-top"><b>${U.esc(x.title)}</b><span class="v2-pill ${x.i_am_owner ? 'blue' : 'green'}">${x.i_am_owner ? '내가 만든 모임' : '참석'}</span></div>
        <div class="v2-hint" style="margin-top:6px;">${U.esc(x.course_name)} · ${this._date(x.round_date)} ${U.esc(x.tee_off)}</div>
        <div class="v2-rcard-foot"><span class="st">참석 ${x.yes_count}/${x.total}</span><span><button class="v2-link" style="color:#dc2626; margin-right:10px;" onclick="event.stopPropagation(); Group.removeMine(${U.jsq(x.code)})">삭제</button><span class="v2-link">열기</span></span></div>
      </div>`).join('');
    el.innerHTML = `
      <div class="v2-pagehead"><button class="v2-iconbtn" style="margin-left:-10px;" onclick="App.navigate('home')" aria-label="뒤로가기">${back}</button><h1 style="font-size:1.25rem;">단체 일정</h1></div>
      <div class="v2-scroll"><div class="v2-body">
        <button class="v2-btn-navy" onclick="Group.startCreate()">＋ 새 단체 일정 만들기 <b class="pro-tag inline">PRO</b></button>
        ${Billing.promoActive() && !State.isPro
          ? `<p class="v2-hint" style="margin:0 4px;">출시 기념으로 ${Billing.promoDated() ? Billing.promoLabel() + '까지' : '지금은'} 단체 일정을 무료로 만들 수 있어요. 링크를 받은 참석자도 무료예요.</p>`
          : `<p class="v2-hint pro-note" style="margin:0 4px;">👑 단체 일정 만들기는 PRO 기능이에요. 링크를 받은 참석자는 무료로 볼 수 있어요.</p>`}
        ${!signed ? `<p class="v2-hint" style="margin:0 4px;">단체 일정을 만들려면 로그인이 필요해요. 받은 링크로 참석하는 건 로그인 없이도 돼요.</p>` : ''}
        ${cards ? `<div class="v2-sec-title">내 단체 일정</div>${cards}` : `
        <div class="v2-card">
          <div class="v2-h2" style="margin-bottom:10px;">이렇게 써요</div>
          <div class="v2-hint" style="margin:0; line-height:1.8;">1. 모임을 만드는 사람이 골프장·날짜·참석자 이름을 넣어요<br>2. 카톡 단톡방에 공유해요<br>3. 각자 받은 카드에서 일정을 받고 내 이름을 골라 참석을 눌러요 (로그인 없어도 돼요)<br>4. 단체 톡방에서 차 같이 탈 사람을 얘기하고, 만든 사람이 조·차를 정해요</div>
        </div>`}
      </div></div>`;
  },

  /** 만들기는 PRO (받는 사람은 무료). 결제를 열기 전까지는 config의 GROUP_PRO_ONLY가 true일 때만 막음 */
  proOnly() { return !!(window.APP_CONFIG && window.APP_CONFIG.GROUP_PRO_ONLY); },
  TEAM_GAP: 7,          // 조 간격 (분) — 다음 조 티업을 비워 두면 자동으로 채움
  MAX_TEAMS: 10,
  _emptyTeam() { return { tee: '', course: '', members: [0, 1, 2, 3].map(() => ({ name: '', phone: '' })) }; },
  startCreate() {
    if (!this.signedIn()) { U.toast('단체 일정을 만들려면 로그인해 주세요.'); App.navigate('login'); return; }
    if (this.proOnly() && !Billing.hasPro()) {
      U.toast('단체 등록은 PRO 기능이에요. 링크를 받은 분들은 무료로 볼 수 있어요.', 3500);
      if (typeof App.openUpgrade === 'function') App.openUpgrade(); else App.navigate('upgrade');
      return;
    }
    const me = localStorage.getItem('bp_user_name') || '';
    const teams = [0, 1, 2, 3].map(() => this._emptyTeam());
    teams[0].tee = '07:00';
    if (me) teams[0].members[0].name = me;
    this.form = { mode: 'teams', title: '', course: null, date: '', me, memo: '', meal: null, mealTime: '', teams };
    this.view = 'create'; this.render();
  },

  /* ── 만들기 / 수정 ── */
  renderForm(el) {
    const f = this.form || {};
    const edit = this.view === 'edit';
    if (!edit && f.mode === 'teams') return this.renderTeamForm(el);
    el.innerHTML = `
      <div class="gp-wrap">
        <div class="gp-top"><button class="gp-back" onclick="Group.cancelForm()">‹ ${edit ? '단체 일정' : '목록'}</button>
          <div class="gp-top-t">${edit ? '단체 일정 수정' : '새 단체 일정'}</div></div>
        <div class="gp-sec gp-form">
          <label>모임 이름</label>
          <input id="gp-title" maxlength="40" placeholder="예) 토요 정기 모임" value="${U.esc(f.title)}">
          <label>골프장</label>
          ${edit ? `<div class="gp-fixed">⛳ ${U.esc(f.course && f.course.name)}</div>`
                 : `<button class="gp-pick ${f.course ? 'on' : ''}" onclick="Group.pickCourse()">${f.course ? '⛳ ' + U.esc(f.course.name) : f.courseHint ? `골프장 찾기 · 글에서 ${U.esc(f.courseHint)}` : '골프장 검색하기'}</button>`}
          ${edit && f.teams ? `
          <label>날짜</label>${this._dateBtn(f.date)}
          <label>조별 티업 · 코스 <span class="gp-hint">사람은 상세 화면에서 이름을 눌러 옮겨요</span></label>
          ${f.teams.map((t, i) => `<div class="gt-head edit"><b>${t.no}조</b>
            <input class="gt-tee" id="gp-et-${i}-tee" type="time" value="${U.esc(t.tee)}" aria-label="${t.no}조 티업">
            <input class="gt-course" id="gp-et-${i}-course" maxlength="20" placeholder="코스" value="${U.esc(t.course)}" aria-label="${t.no}조 코스"></div>`).join('')}
          <button class="gt-add" onclick="Group.addEditTeam()">＋ ${f.teams.length + 1}조 추가</button>` : `
          <div class="gp-row2">
            <div><label>날짜</label>${this._dateBtn(f.date)}</div>
            <div><label>티오프 (첫 조)</label><input id="gp-tee" type="time" value="${U.esc(f.tee)}"></div>
          </div>
          <label>다 같이 모이는 시간 <span class="gp-hint">비우면 티오프 30분 전</span></label>
          <input id="gp-meet" type="time" value="${U.esc(f.meet)}">`}
          ${edit ? `
          <label>아침 식당 <span class="gp-hint">같이 먹는다면</span></label>
          <button class="gp-pick ${f.mealBefore ? 'on' : ''}" onclick="Group.pickMeal('before')">${f.mealBefore ? '🍲 ' + U.esc(f.mealBefore.name) : '식당 검색하기'}</button>
          ${f.mealBefore ? `${f.teams ? `<label>아침 식사 시작</label><input id="gp-mealtime" type="time" value="${U.esc(f.mealTime || this._minus(f.teams[0].tee, 80))}">` : ''}<button class="gp-link" onclick="Group.clearMeal('before')">아침 식당 빼기</button>` : ''}
          <label>뒤풀이 식당</label>
          <button class="gp-pick ${f.mealAfter ? 'on' : ''}" onclick="Group.pickMeal('after')">${f.mealAfter ? '🍻 ' + U.esc(f.mealAfter.name) : '식당 검색하기'}</button>
          ${f.mealAfter ? `<button class="gp-link" onclick="Group.clearMeal('after')">뒤풀이 식당 빼기</button>` : ''}
          <label>참석자 더 넣기 <span class="gp-hint">줄바꿈이나 쉼표로 구분</span></label>
          <textarea id="gp-names" rows="3" placeholder="예) 김프로, 이버디"></textarea>
          ` : `
          <label>내 이름 <span class="gp-hint">만든 사람이 일정을 관리해요</span></label>
          <input id="gp-me" maxlength="20" placeholder="참석자들이 알아볼 이름" value="${U.esc(f.me)}">
          <label>참석자 이름 <span class="gp-hint">줄바꿈이나 쉼표로 구분 · 나중에 더 넣을 수 있어요</span></label>
          <textarea id="gp-names" rows="4" placeholder="예) 김프로, 이버디, 박이글">${U.esc(f.names)}</textarea>`}
          <label>공지 메모 <span class="gp-hint">선택</span></label>
          <textarea id="gp-memo" rows="2" maxlength="300" placeholder="예) 회비 5만원, 아침은 같이 먹어요">${U.esc(f.memo)}</textarea>
          <button class="gp-btn navy" id="gp-save" onclick="Group.saveForm()">${edit ? '저장' : '만들기'}</button>
          ${edit ? `<button class="gp-btn del" onclick="Group.remove()">${this.ev && this._isUpcoming(this.ev.round_date) && !this.isCancelled(this.code) ? '모임 취소하기' : '단체 일정 삭제'}</button>` : ''}
        </div>
      </div>`;
  },
  /* ── 조편성으로 만들기 ── */
  _addMin(t, min) { return this._minus(t, -min); },
  /** 비어 있는 조 티업은 앞 조 + 7분으로 채워 보여 줌 (저장할 때도 같은 값) */
  _teeOf(i) {
    const T = this.form.teams;
    if (T[i].tee) return T[i].tee;
    return i > 0 && this._teeOf(i - 1) ? this._addMin(this._teeOf(i - 1), this.TEAM_GAP) : '';
  },
  renderTeamForm(el) {
    const f = this.form;
    const teamHtml = f.teams.map((t, i) => {
      const tee = this._teeOf(i);
      return `
        <div class="gt-team">
          <div class="gt-head">
            <b>${i + 1}조</b>
            <input class="gt-tee ${t.tee ? '' : 'auto'}" id="gt-${i}-tee" type="time" value="${U.esc(tee)}" data-auto="${t.tee ? '' : U.esc(tee)}" aria-label="${i + 1}조 티업 시간" onchange="Group.teamTee()">
            <input class="gt-course" id="gt-${i}-course" maxlength="20" placeholder="코스 (OUT, IN…)" value="${U.esc(t.course)}" aria-label="${i + 1}조 코스">
            ${f.teams.length > 1 ? `<button class="gt-del" onclick="Group.delTeam(${i})" aria-label="${i + 1}조 빼기">✕</button>` : ''}
          </div>
          ${t.members.map((m, j) => `
          <div class="gt-row">
            <span class="gt-no">${j + 1}</span>
            <input id="gt-${i}-n${j}" maxlength="20" placeholder="이름" value="${U.esc(m.name)}" aria-label="${i + 1}조 ${j + 1}번 이름">
            <input id="gt-${i}-p${j}" type="tel" inputmode="tel" maxlength="13" placeholder="전화번호 (선택)" value="${U.esc(m.phone)}" aria-label="${i + 1}조 ${j + 1}번 전화번호">
          </div>`).join('')}
        </div>`;
    }).join('');
    el.innerHTML = `
      <div class="gp-wrap">
        <div class="gp-top"><button class="gp-back" onclick="Group.cancelForm()">‹ 목록</button>
          <div class="gp-top-t">새 단체 일정</div>
          <div class="gp-top-m">조마다 티업 시간과 이름만 넣으면 조편성표가 만들어져요</div></div>
        <div class="gp-sec gp-form">
          <label>모임 이름</label>
          <input id="gp-title" maxlength="40" placeholder="예) 토요 정기 모임" value="${U.esc(f.title)}">
          <label>골프장</label>
          <button class="gp-pick ${f.course ? 'on' : ''}" onclick="Group.pickCourse()">${f.course ? '⛳ ' + U.esc(f.course.name) : f.courseHint ? `골프장 찾기 · 글에서 ${U.esc(f.courseHint)}` : '골프장 검색하기'}</button>
          <label>날짜</label>
          ${this._dateBtn(f.date)}
          <label>내 이름 <span class="gp-hint">조편성에 있는 내 이름과 똑같이 적어 주세요 (만든 사람이 일정을 관리해요)</span></label>
          <input id="gp-me" maxlength="20" placeholder="참석자들이 알아볼 이름" value="${U.esc(f.me)}">

          <label>조편성 <span class="gp-hint">비운 티업은 앞 조 +${this.TEAM_GAP}분 · 전화번호를 넣으면 개인 문자로도 보낼 수 있어요</span></label>
          <div class="gi-imp"><button type="button" class="hl" onclick="Group.importPhoto()">📷 사진으로 넣기</button><button type="button" onclick="Group.importPaste()">📋 붙여넣기</button></div>
          <div class="gi-hint">종이 조편성표·카톡 공지를 찍거나 붙이면 <b>이름·조·전화번호</b>를 알아서 채워요. 넣기 전에 확인 화면이 나와요.</div>
          <input type="file" id="gi-file" accept="image/*" hidden onchange="Group.onImportFile(this)">
          ${teamHtml}
          ${f.teams.length < this.MAX_TEAMS ? `<button class="gt-add" onclick="Group.addTeam()">＋ ${f.teams.length + 1}조 추가</button>` : ''}

          <label>아침 식사 <span class="gp-hint">같이 먹는다면 · 식사 시간에 맞춰 기상 시간을 계산해요</span></label>
          <button class="gp-pick ${f.meal ? 'on' : ''}" onclick="Group.pickTeamMeal()">${f.meal ? '🍲 ' + U.esc(f.meal.name) : '식당 검색하기'}</button>
          ${f.meal ? `<div class="gp-row2" style="margin-top:8px"><div><label style="margin-top:0">식사 시작</label><input id="gp-mealtime" type="time" value="${U.esc(f.mealTime || this._minus(this._teeOf(0), 80))}"></div><div style="display:flex;align-items:flex-end"><button class="gp-link" onclick="Group.clearTeamMeal()">아침 식사 빼기</button></div></div>` : ''}

          <label>공지 메모 <span class="gp-hint">선택</span></label>
          <textarea id="gp-memo" rows="2" maxlength="300" placeholder="예) 회비 5만원, 비 오면 단톡방 공지">${U.esc(f.memo)}</textarea>
          <button class="gp-btn navy" id="gp-save" onclick="Group.saveTeamForm()">조편성 만들기</button>
          <div class="gp-note" style="text-align:center">만든 뒤 카톡 단톡방에 링크 하나만 보내면, 각자 이름을 눌러 자기 조·티업·기상 시간을 봐요.</div>
        </div>
      </div>`;
  },
  /* ── 명단·조편성 가져오기: 📋 붙여넣기 · 📷 사진 → 확인 화면 → 조편성표에 넣기 ── */
  imp: null,
  importPaste() {
    this._readTeamForm();
    const old = U.$('#gi-sheet'); if (old) old.remove();
    document.body.insertAdjacentHTML('beforeend', `
      <div class="gi-sheet-dim" id="gi-sheet" onclick="if(event.target===this)this.remove()">
        <div class="gi-sheet">
          <h3>명단·조편성 붙여넣기</h3>
          <p>카톡 공지·메모·엑셀 칸을 그대로 붙여 주세요. 조와 사람을 나눠서 보여 드려요.</p>
          <textarea id="gi-text" placeholder="예)\n1조 07:00 김프로 010-1234-5678, 이버디, 박이글, 최파\n2조 07:07 정보기 / 강홀인원 / 조캐디 / 윤그린"></textarea>
          <div class="gi-chips"><span>1. 홍길동</span><span>홍길동 010-…</span><span>1조: 김·이·박·최</span><span>엑셀 복사</span></div>
          <div class="gp-two"><button class="gp-btn line" onclick="U.$('#gi-sheet').remove()">취소</button><button class="gp-btn navy" onclick="Group.applyPaste()">읽어서 확인하기</button></div>
        </div>
      </div>`);
    setTimeout(() => { const x = U.$('#gi-text'); if (x) x.focus(); }, 80);
  },
  applyPaste() {
    const x = U.$('#gi-text'); const text = x ? x.value : '';
    const teams = this.parseLineup(text);
    if (!teams.length) { U.toast('이름을 찾지 못했어요. 이름을 줄바꿈이나 쉼표로 나눠 붙여 주세요.'); return; }
    const s = U.$('#gi-sheet'); if (s) s.remove();
    this.imp = { source: 'paste', teams, photo: null, loading: false, courseHint: teams.courseHint || '', dateHint: teams.dateHint || '', titleHint: teams.titleHint || '' };
    this.view = 'import'; this.render();
  },

  /** 붙여넣은 글 → [{tee, course, members:[{name, phone, unsure}]}] (조 표시가 없으면 4명씩 나눔) */
  parseLineup(text, now) {
    const PHONE = /01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/g;
    const STOP = /^(티업|티오프|티타임|집결|집합|시간|명단|참석|참석자|불참|조편성|조|팀|코스|번|님들|회비|공지|원|만원|일시|장소|오전|오후|AM|PM|회장|회장님|총무|총무님|고문|감사|클럽하우스|로비|당일|현장|납부|입금|계좌|정기모임|모임|라운딩|골프|골프장|카트|캐디|캐디피|그린피|식사|조식|중식|석식|뒤풀이|문의|연락|부탁|참고|필참|확정|예정|변경|안내|및|등)$/i;
    // 골프장 이름 ('남서울CC', '레이크사이드컨트리클럽' 등) → 참석자가 아니라 골프장 후보로
    const COURSE = /^[가-힣A-Za-z][가-힣A-Za-z0-9]*(CC|GC|cc|gc|C\.C|G\.C|컨트리클럽|골프클럽|골프장|골프리조트|골프앤리조트)$/;
    const teams = []; let cur = null; let loose = []; let courseHint = '', dateHint = '', titleHint = '';
    // 12/08 점검: 공지 첫 줄 '[12월 정기모임] 12/13(일) 레이크사이드CC' 에서 모임 이름·날짜·골프장을 먼저 읽음 (그 줄은 명단이 아니라 건너뜀)
    const today = now instanceof Date ? now : new Date();
    const readDate = (line) => {
      const m = /(?:^|[^\d])(1[0-2]|0?[1-9])\s*(?:\/|\.|월\s*)\s*(3[01]|[12]\d|0?[1-9])(?:\s*일)?(?![\d:])/.exec(line);
      if (!m) return '';
      const mo = +m[1], d = +m[2];
      let y = today.getFullYear();
      const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      if (new Date(y, mo - 1, d) < new Date(t0.getTime() - 30 * 864e5)) y += 1;   // 한 달 넘게 지난 날이면 내년 (12월에 1월 모임 공지)
      const dt = new Date(y, mo - 1, d); if (dt.getMonth() !== mo - 1) return '';
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    };
    const readHints = (line) => {
      if (!dateHint) dateHint = readDate(line);
      if (!courseHint) { const c = line.split(/[\s,，、/|·\[\]()（）<>【】]+/).find(t => COURSE.test(t)); if (c) courseHint = c; }
      if (!titleHint) { const b = /^[\[【<]\s*([^\]】>]{2,30})\s*[\]】>]/.exec(line); if (b) titleHint = b[1].replace(/\s*(조편성|명단|공지|안내)\s*$/, '').replace(/(1[0-2]|0?[1-9])\s*[\/.]\s*\d{1,2}(\([^)]*\))?/, '').replace(/\S*(CC|GC|cc|gc|컨트리클럽|골프클럽)\b/, '').trim(); }
    };
    const newTeam = () => { cur = { tee: '', course: '', members: [] }; teams.push(cur); return cur; };
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
    lines.forEach(raw => {
      let line = raw.replace(/^[\s\-•·*▶▷►◆◇■□●○✔✓]+/, '');
      // 줄 끝 괄호 메모 '(늦으면 연락 주세요)' '（카트 2대）' 는 지움. 괄호 안이 한 단어 '(최동욱)' 이면 그대로 둠
      line = line.replace(/\s*[(（]([^()（）]*)[)）][\s.!~]*$/, (all, inner) => {
        const t = inner.trim();
        return (!t || /\s/.test(t) || /(요|니다|세요|주세요|바랍니다|포함|별도|예정)$/.test(t) || /\d/.test(t)) ? '' : all;
      });
      if (!line) return;
      const head = /^(?:\[)?\s*(\d{1,2}|[A-Za-z])\s*(조|팀)\s*(?:\])?\s*[:：.)\-]?\s*/.exec(line);
      if (!head) {
        readHints(line);
        // 공지 속 안내 줄은 건너뜀: [제목] · ※★📌 메모 · '장소: …' 같은 항목 줄 · 금액 · '…해 주세요' 같은 문장
        if (/^[\[<(（【※★☆⭐📌📍✅❗❕💡🔔]/u.test(line)) return;
        if (/\d\s*(만\s*)?원(?![가-힣])|\d+만원/.test(line)) return;   // '50,000원 (카트비 포함)' 처럼 원 뒤가 띄어쓰기·괄호여도
        if (/(니다|세요|해요|주세요|바랍니다|드림|부탁)[.!~)]*\s*$/.test(line)) return;
      }
      if (head) { newTeam(); line = line.slice(head[0].length); }
      const tm = /(?:^|\s|\()([01]?\d|2[0-3])\s*[:시]\s*([0-5]\d)\s*(?:분)?/.exec(line);
      if (tm) { if (!cur) newTeam(); if (!cur.tee) cur.tee = `${String(tm[1]).padStart(2, '0')}:${tm[2]}`; line = line.replace(tm[0], ' '); }
      if (!head && /[:：]/.test(line)) return;                                  // '장소: 클럽하우스 로비' 같은 항목 줄
      const target = () => cur || { members: loose, course: '' };
      // 전화번호는 바로 앞 이름에 붙임
      const parts = line.split(PHONE); const phones = line.match(PHONE) || [];
      parts.forEach((seg, i) => {
        const toks = seg.split(/[,，、/|·\t;]+|\s+/).map(s => s.replace(/^\(?\d{1,2}[.)]\s*/, '').replace(/^[(（\[]+|[)）\]:：.]+$/g, '').trim()).filter(Boolean);
        toks.forEach(tok0 => {
          let tok = tok0;
          if (COURSE.test(tok)) { if (!courseHint) courseHint = tok; return; }
          if (/^(OUT|IN|out|in)$/.test(tok) || /(코스|OUT|IN)$/.test(tok) && tok.length <= 8 && !/[0-9]/.test(tok)) { const T = target(); if (!T.course) T.course = tok; return; }
          if (STOP.test(tok) || /^\d+$/.test(tok) || (tok.length < 2 && !/^[가-힣]$/.test(tok)) || tok.length > 12) return;   // '김·이·박' 처럼 성만 적어도 받음
          if (!/^[가-힣A-Za-z][가-힣A-Za-z0-9.]*$/.test(tok)) return;
          if (/[가-힣]{2,}님$/.test(tok)) tok = tok.slice(0, -1);                  // '김프로님' → '김프로'
          if (STOP.test(tok)) return;
          target().members.push({ name: tok, phone: '', unsure: tok.length === 1 });
        });
        if (phones[i]) { const T = target(); const last = T.members[T.members.length - 1]; if (last && !last.phone) last.phone = phones[i].replace(/[^0-9]/g, ''); }
      });
    });
    // 조 표시 없이 이름만 → 4명씩 나눔
    if (loose.length) { for (let i = 0; i < loose.length; i += 4) teams.push({ tee: '', course: '', members: loose.slice(i, i + 4) }); }
    // 같은 이름 두 번은 한 번만
    const seen = new Set();
    teams.forEach(tm => { tm.members = tm.members.filter(m => { if (seen.has(m.name)) return false; seen.add(m.name); return true; }); });
    const res = teams.filter(tm => tm.members.length).slice(0, this.MAX_TEAMS);
    res.courseHint = courseHint;   // 글에 적힌 골프장 이름 (확인 화면에서 알려 줌)
    res.dateHint = dateHint;       // 글에 적힌 날짜 (YYYY-MM-DD, 날짜 칸이 비어 있으면 채움)
    res.titleHint = titleHint.length >= 2 ? titleHint.slice(0, 40) : '';   // '[12월 정기모임]' → 모임 이름 칸
    return res;
  },

  importPhoto() {
    if (!this.signedIn()) { U.toast('사진으로 넣기는 로그인하면 쓸 수 있어요.'); return; }
    this._readTeamForm();
    const f = U.$('#gi-file'); if (f) { f.value = ''; f.click(); }
  },
  async onImportFile(input) {
    const file = input && input.files && input.files[0]; if (!file) return;
    let dataUrl;
    try { dataUrl = await this._shrinkImage(file, 1600); } catch (e) { U.toast('사진을 열지 못했어요. 다른 사진으로 해 주세요.'); return; }
    this.imp = { source: 'photo', teams: [], photo: dataUrl, loading: true };
    this.view = 'import'; this.render();
    try {
      const { url, key } = Cloud.cfg();
      const token = await Cloud._freshToken();
      const r = await fetch(`${url}/functions/v1/group-import`, {
        method: 'POST', headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl.split(',')[1], mime: 'image/jpeg' })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || (d.error === 'login_required' ? '로그인이 풀렸어요. 다시 로그인해 주세요.' : '사진을 읽지 못했어요. 잠시 후 다시 해 주세요.'));
      if (!this.imp || this.view !== 'import') return;
      this.imp.teams = Array.isArray(d.teams) ? d.teams : [];
      this.imp.loading = false;
      if (!this.imp.teams.length) this.imp.err = '사진에서 이름을 찾지 못했어요. 글씨가 잘 보이게 다시 찍거나 붙여넣기를 써 주세요.';
    } catch (e) {
      if (!this.imp) return;
      this.imp.loading = false; this.imp.err = String(e.message || '사진을 읽지 못했어요.');
    }
    if (this.view === 'import') this.render();
  },
  /** 큰 사진을 긴 변 max px JPEG 로 줄임 (전송 빠르게) */
  _shrinkImage(file, max) {
    return new Promise((res, rej) => {
      const img = new Image(); const u = URL.createObjectURL(file);
      img.onload = () => {
        try {
          const k = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(u); res(c.toDataURL('image/jpeg', 0.85));
        } catch (e) { rej(e); }
      };
      img.onerror = (e) => { URL.revokeObjectURL(u); rej(e); };
      img.src = u;
    });
  },

  renderImport(el) {
    const im = this.imp || { teams: [] };
    const n = im.teams.reduce((a, t) => a + t.members.length, 0);
    const ph = im.teams.reduce((a, t) => a + t.members.filter(m => m.phone).length, 0);
    const unsure = im.teams.flatMap(t => t.members.filter(m => m.unsure).map(m => m.name));
    const again = im.source === 'photo' ? `<button class="gp-btn line" onclick="Group.importPhoto()">📷 다시 찍기</button>` : `<button class="gp-btn line" onclick="Group.view='create';Group.render();Group.importPaste()">📋 다시 붙여넣기</button>`;
    el.innerHTML = `
      <div class="gp-wrap">
        <div class="gp-top"><button class="gp-back" onclick="Group.cancelImport()">‹ 조편성으로</button>
          <div class="gp-top-t">읽은 결과 확인</div>
          <div class="gp-top-m">${im.loading ? 'AI가 사진을 읽고 있어요… (10초쯤)' : im.err ? '다시 해 볼까요?' : `${im.teams.length}개 조 · ${n}명${ph ? ` · 전화번호 ${ph}개를` : '을'} 찾았어요`}</div></div>
        <div class="gp-sec">
          ${im.photo ? `<img class="gi-photo" src="${im.photo}" alt="찍은 사진">` : ''}
          ${im.loading ? `<div class="gp-empty"><span class="dots"><span></span><span></span><span></span></span><br>이름·조·전화번호를 찾는 중이에요</div>` : im.err ? `<div class="gi-warn">${U.esc(im.err)}</div>${again}` : `
          ${unsure.length ? `<div class="gi-warn">⚠️ ${im.source === 'photo' ? '손글씨라 ' : ''}<b>${unsure.map(U.esc).join(', ')}</b>${unsure.length > 1 ? '은(는)' : '은(는)'} 확실하지 않아요. 맞는지 확인해 주세요.</div>` : ''}
          <div class="gi-note">이름을 눌러 고칠 수 있어요. 지우면 빠져요. 한 조는 4명까지예요.</div>
          ${im.courseHint ? `<div class="gi-note">⛳ 글에 적힌 골프장 <b>${U.esc(im.courseHint)}</b>은(는) 명단에서 뺐어요.${this.form && this.form.course ? '' : ' 조편성표에 넣은 뒤 \'골프장 찾기\'를 누르면 이 이름으로 바로 찾아 드려요.'}</div>` : ''}
          ${im.teams.map((tm, i) => `
            <div class="gi-team">
              <div class="gi-h"><b>${i + 1}조</b><span><input id="gi-${i}-tee" type="time" value="${U.esc(tm.tee || '')}" aria-label="${i + 1}조 티업">${tm.course ? ` · ${U.esc(tm.course)}` : ''}</span></div>
              ${tm.members.map((m, j) => `<div class="gi-r ${m.unsure ? 'warn' : ''}"><input id="gi-${i}-n${j}" maxlength="20" value="${U.esc(m.name)}" aria-label="${i + 1}조 ${j + 1}번 이름"><input id="gi-${i}-p${j}" type="tel" inputmode="tel" maxlength="13" placeholder="전화 (선택)" value="${U.esc(m.phone || '')}" aria-label="${i + 1}조 ${j + 1}번 전화"></div>`).join('')}
            </div>`).join('')}
          <button class="gp-btn navy" onclick="Group.applyImport()">조편성표에 넣기</button>
          ${again}`}
        </div>
      </div>`;
  },
  cancelImport() { this.imp = null; this.view = 'create'; this.render(); },
  applyImport() {
    const im = this.imp; const f = this.form; if (!im || !f) return;
    const v = id => { const x = U.$('#' + id); return x ? x.value.trim() : ''; };
    // 확인 화면에서 고친 값 읽기 · 한 조 4명이 넘으면 다음 조로 넘김
    const out = [];
    im.teams.forEach((tm, i) => {
      const ms = tm.members.map((m, j) => ({ name: v(`gi-${i}-n${j}`), phone: v(`gi-${i}-p${j}`).replace(/[^0-9]/g, '') })).filter(m => m.name);
      const tee = v(`gi-${i}-tee`);
      for (let k = 0; k < ms.length; k += 4) out.push({ tee: k === 0 && /^\d{2}:\d{2}$/.test(tee) ? tee : '', course: tm.course || '', members: ms.slice(k, k + 4) });
    });
    if (!out.length) { U.toast('넣을 이름이 없어요.'); return; }
    const filled = f.teams.some((t, i) => t.members.some((m, j) => m.name && !(i === 0 && j === 0 && m.name === f.me)));
    if (filled && !confirm('지금 적어 둔 조편성을 읽은 결과로 바꿀까요?')) return;
    const teams = out.slice(0, this.MAX_TEAMS).map(o => {
      const t = this._emptyTeam(); t.tee = o.tee; t.course = o.course;
      o.members.forEach((m, j) => { t.members[j] = { name: m.name, phone: m.phone }; });
      return t;
    });
    if (!teams[0].tee) teams[0].tee = (f.teams[0] && f.teams[0].tee) || '07:00';
    f.teams = teams;
    if (im.courseHint && !f.course) f.courseHint = im.courseHint;   // 글에 적힌 골프장 → 골프장 검색 칸에 미리 넣음 (11-19 점검)
    if (im.dateHint && !f.date) f.date = im.dateHint;              // 12/08: 글에 적힌 날짜로 날짜 칸 채움
    if (im.titleHint && !String(f.title || '').trim()) f.title = im.titleHint;
    const lost = out.length > this.MAX_TEAMS;
    this.imp = null; this.view = 'create'; this.render();
    U.toast(lost ? `조가 ${this.MAX_TEAMS}개를 넘어서 앞의 ${this.MAX_TEAMS}개 조만 넣었어요.` : '조편성표에 넣었어요. 티업 시간과 이름을 한 번 더 확인해 주세요.', 3200);
  },

  _readTeamForm() {
    const v = id => { const x = U.$('#' + id); return x ? x.value : null; };
    const f = this.form; if (!f) return;
    if (v('gp-title') !== null) f.title = v('gp-title');
    if (v('gp-date') !== null) f.date = v('gp-date');
    const prevMe = f.me;
    if (v('gp-me') !== null) f.me = v('gp-me');
    if (v('gp-memo') !== null) f.memo = v('gp-memo');
    if (v('gp-mealtime') !== null) f.mealTime = v('gp-mealtime');
    // 1조 1번 칸에 미리 채워 둔 내 이름은 '내 이름(총무)'을 고치면 같이 바뀜 (명단에 두 번 들어가지 않게)
    const first = f.teams[0] && f.teams[0].members[0];
    const firstEl = U.$('#gt-0-n0');
    if (first && prevMe && f.me !== prevMe && firstEl && firstEl.value === prevMe) firstEl.value = f.me;
    f.teams.forEach((t, i) => {
      // 자동으로 채워 보인 값(앞 조 +7분)은 저장하지 않음 → 앞 조를 바꾸면 따라감
      const el = U.$(`#gt-${i}-tee`);
      if (el) { const auto = el.dataset.auto || ''; t.tee = (!t.tee && auto && el.value === auto) ? '' : el.value; }
      const c = v(`gt-${i}-course`); if (c !== null) t.course = c;
      t.members.forEach((m, j) => {
        const n = v(`gt-${i}-n${j}`); if (n !== null) m.name = n;
        const ph = v(`gt-${i}-p${j}`); if (ph !== null) m.phone = ph;
      });
    });
  },
  teamTee() { this._readTeamForm(); this.render(); },
  addTeam() {
    this._readTeamForm();
    if (this.form.teams.length >= this.MAX_TEAMS) return;
    this.form.teams.push(this._emptyTeam());
    this.render();
    setTimeout(() => { const x = U.$(`#gt-${this.form.teams.length - 1}-n0`); if (x) x.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 50);
  },
  async delTeam(i) {
    this._readTeamForm();
    const t = this.form.teams[i];
    if (t.members.some(m => m.name.trim()) && !(await App.ask(`${i + 1}조를 뺄까요?`, '이 조에 적은 이름도 같이 지워져요.', { ok: '빼기' }))) return;
    this.form.teams.splice(i, 1);
    this.render();
  },
  pickTeamMeal() {
    this._readTeamForm();
    App.openAddressSearch('🍲 아침 식당 검색', (p) => {
      this.form.meal = { name: p.name || p.place_name, lat: parseFloat(p.lat), lng: parseFloat(p.lng) };
      this.render();
    }, { near: this.form && this.form.course && this.form.course.lat ? { lat: this.form.course.lat, lng: this.form.course.lng, label: '골프장' } : null });
  },
  clearTeamMeal() { this._readTeamForm(); this.form.meal = null; this.form.mealTime = ''; this.render(); },
  async saveTeamForm() {
    this._readTeamForm();
    const f = this.form;
    const focus = (id, msg) => { U.toast(msg); if (id === 'gp-date') return this.openDatePicker(); const x = U.$('#' + id); if (x) { x.focus(); x.scrollIntoView({ block: 'center' }); } };
    if (!f.title.trim()) return focus('gp-title', '모임 이름을 적어 주세요.');
    if (!f.course) return U.toast('골프장을 골라 주세요.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return focus('gp-date', '날짜를 골라 주세요.');
    { const t = new Date(); const ymd = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      if (f.date < ymd) return focus('gp-date', '이미 지난 날짜예요. 날짜를 다시 골라 주세요.'); }
    if (!f.me.trim()) return focus('gp-me', '내 이름을 적어 주세요.');
    const teams = f.teams.map((t, i) => ({
      tee: this._teeOf(i), course: (t.course || '').trim(),
      members: t.members.map(m => ({ name: m.name.trim(), phone: m.phone.replace(/[^0-9]/g, '') })).filter(m => m.name)
    }));
    // 뒤쪽 빈 조는 빼고 보냄 (중간 빈 조는 조 번호 유지를 위해 둠)
    while (teams.length > 1 && !teams[teams.length - 1].members.length) teams.pop();
    if (!teams.some(t => t.members.length)) return focus('gt-0-n0', '조에 이름을 한 명 이상 적어 주세요.');
    const noTee = teams.findIndex(t => t.members.length && !/^\d{2}:\d{2}$/.test(t.tee));
    if (noTee >= 0) return focus(`gt-${noTee}-tee`, `${noTee + 1}조 티업 시간을 넣어 주세요.`);
    const names = teams.flatMap(t => t.members.map(m => m.name));
    const dup = names.find((n, i) => names.indexOf(n) !== i);
    if (dup) return U.toast(`'${dup}' 이름이 두 번 들어 있어요. 동명이인은 '김프로2'처럼 구분해 주세요.`, 3500);
    const badPhone = teams.flatMap(t => t.members).find(m => m.phone && !/^0\d{8,10}$/.test(m.phone));
    if (badPhone) return U.toast(`${badPhone.name}님 전화번호를 다시 확인해 주세요.`);
    const mealTime = f.meal ? (/^\d{2}:\d{2}$/.test(f.mealTime) ? f.mealTime : this._minus(teams[0].tee, 80)) : null;
    const btn = U.$('#gp-save'); if (btn) { btn.disabled = true; btn.textContent = '만드는 중…'; }
    try {
      const r = await this.rpc('ge_create_teams', { p_title: f.title, p_course: f.course, p_date: f.date, p_owner_name: f.me, p_teams: teams, p_memo: f.memo || null, p_meal_before: f.meal || null, p_meal_time: mealTime });
      if (!r || !r.ok) throw new Error(r && r.error);
      localStorage.setItem('bp_user_name', localStorage.getItem('bp_user_name') || f.me);
      U.toast('조편성을 만들었어요. 카톡 단톡방에 보내 보세요!');
      this.openCode(r.code);
    } catch (e) {
      const m = String(e && e.message || '');
      U.toast(m.includes('too_many') ? '오늘은 더 만들 수 없어요. 내일 다시 해 주세요.' : '만들지 못했어요. 잠시 후 다시 시도해 주세요.');
      if (btn) { btn.disabled = false; btn.textContent = '조편성 만들기'; }
    }
  },

  _readForm() {
    const v = id => (U.$('#' + id) || {}).value;
    const f = this.form;
    f.title = v('gp-title') || ''; f.date = v('gp-date') || ''; f.tee = v('gp-tee') || ''; f.meet = v('gp-meet') || '';
    f.memo = v('gp-memo') || ''; f.names = v('gp-names') || ''; if (U.$('#gp-me')) f.me = v('gp-me') || '';
    if (f.teams) {
      f.teams.forEach((t, i) => { if (U.$(`#gp-et-${i}-tee`)) { t.tee = v(`gp-et-${i}-tee`) || ''; t.course = v(`gp-et-${i}-course`) || ''; } });
      const firsts = f.teams.map(t => t.tee).filter(x => /^\d{2}:\d{2}$/.test(x)).sort();
      f.tee = firsts[0] || f.tee;
      if (U.$('#gp-mealtime')) f.mealTime = v('gp-mealtime') || '';
    }
  },
  cancelForm() { this.view = this.view === 'edit' ? 'detail' : 'list'; this.render(); if (this.view === 'list') this.loadList(); },
  pickCourse() {
    if (this.form && this.form.mode === 'teams') this._readTeamForm(); else this._readForm();
    App.openAddressSearch('⛳ 골프장 검색', (p) => {
      this.form.course = { name: p.name || p.place_name, lat: parseFloat(p.lat), lng: parseFloat(p.lng), addr: p.address || p.address_name || '' };
      delete this.form.courseHint;
      this.render();
    });
    // 붙여넣은 공지에 골프장 이름이 있었으면 검색 칸에 넣고 바로 찾아 줌 (같은 이름을 다시 칠 필요 없음)
    const hint = this.form && this.form.courseHint;
    if (hint) setTimeout(() => { const i = U.$('#addr-search-input'); if (i && !i.value) { i.value = hint; try { window._searchAddress(); } catch (e) { } } }, 80);
  },
  pickMeal(t) {
    this._readForm();
    App.openAddressSearch(t === 'before' ? '🍲 아침 식당 검색' : '🍻 뒤풀이 식당 검색', (p) => {
      const r = { name: p.name || p.place_name, lat: parseFloat(p.lat), lng: parseFloat(p.lng) };
      if (t === 'before') this.form.mealBefore = r; else this.form.mealAfter = r;
      this.render();
    }, { near: this.form && this.form.course && this.form.course.lat ? { lat: this.form.course.lat, lng: this.form.course.lng, label: '골프장' } : null });
  },
  clearMeal(t) { this._readForm(); if (t === 'before') this.form.mealBefore = null; else this.form.mealAfter = null; this.render(); },
  _names(s) { return String(s || '').split(/[\n,，、]+/).map(x => x.trim()).filter(Boolean).slice(0, 39); },

  async saveForm() {
    this._readForm();
    const f = this.form;
    if (!f.title.trim()) return U.toast('모임 이름을 적어 주세요.');
    if (this.view === 'create' && !f.course) return U.toast('골프장을 골라 주세요.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return U.toast('날짜를 골라 주세요.');
    { const t = new Date(); const p = n => String(n).padStart(2, '0'); const ymd = `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
      if (this.view === 'create' && f.date < ymd) return U.toast('이미 지난 날짜예요. 날짜를 다시 골라 주세요.'); }   // 지난 모임도 메모·조편성은 고칠 수 있게
    if (!/^\d{2}:\d{2}$/.test(f.tee)) return U.toast('티오프 시간을 골라 주세요.');
    if (this.view === 'create' && !f.me.trim()) return U.toast('내 이름을 적어 주세요.');
    const meet = /^\d{2}:\d{2}$/.test(f.meet) ? f.meet : this._minus(f.tee, 30);
    const btn = U.$('#gp-save'); if (btn) btn.disabled = true;
    try {
      if (this.view === 'create') {
        const r = await this.rpc('ge_create', { p_title: f.title, p_course: f.course, p_date: f.date, p_tee: f.tee, p_owner_name: f.me, p_names: this._names(f.names), p_meet: meet, p_memo: f.memo || null });
        if (!r || !r.ok) throw new Error(r && r.error);
        localStorage.setItem('bp_user_name', localStorage.getItem('bp_user_name') || f.me);
        U.toast('단체 일정을 만들었어요. 카톡으로 보내 보세요!');
        this.openCode(r.code);
      } else {
        const r = await this.rpc('ge_update', { p_id: this.ev.id, p_title: f.title, p_date: f.date, p_tee: f.tee, p_meet: meet, p_memo: f.memo || null, p_meal_before: f.mealBefore || null, p_meal_after: f.mealAfter || null });
        if (!r || !r.ok) throw new Error(r && r.error);
        if (f.teams) {
          await this.rpc('ge_set_teams', { p_id: this.ev.id, p_teams: f.teams.map(t => ({ tee: t.tee, course: t.course })) });
          await this.rpc('ge_set_meal_time', { p_id: this.ev.id, p_meal_time: f.mealBefore && /^\d{2}:\d{2}$/.test(f.mealTime) ? f.mealTime : null });
        }
        const add = this._names(f.names);
        if (add.length) await this.rpc('ge_add_members', { p_id: this.ev.id, p_names: add });
        U.toast('저장했어요. 바뀐 내용은 카톡으로 다시 알려 주세요.');
        this.view = 'detail'; this.load();
      }
    } catch (e) {
      U.toast('저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
      if (btn) btn.disabled = false;
    }
  },
  startEdit() {
    const e = this.ev; if (!e || !e.i_am_owner) return;
    this.form = { title: e.title, course: e.course, date: e.round_date, tee: e.tee_off, meet: e.meet_time || '', memo: e.memo || '', names: '', mealBefore: e.meal_before, mealAfter: e.meal_after,
      teams: this._hasTeamTimes() ? e.teams.map(t => ({ no: t.no, tee: t.tee || '', course: t.course || '' })) : null, mealTime: e.meal_time || '' };
    this.view = 'edit'; this.render();
  },
  addEditTeam() {
    this._readForm();
    const T = this.form.teams; if (!T || T.length >= this.MAX_TEAMS) return;
    const last = T[T.length - 1];
    T.push({ no: T.length + 1, tee: last && last.tee ? this._addMin(last.tee, this.TEAM_GAP) : '', course: '' });
    this.render();
  },
  /** 12/08 점검: 다가오는 모임은 '취소'(참석자 앱에 취소됨 · 새벽 알람 꺼짐) + 단톡에 보낼 취소 글. 지난 모임·이미 취소한 모임은 지우기 */
  async remove() {
    const e = this.ev; if (!e) return;
    const upcoming = this._isUpcoming(e.round_date);
    if (!upcoming || this.isCancelled(this.code)) return this._hardDelete();
    const ok = await App.ask('모임을 취소할까요?',
      '참석자 앱에 <b>취소됨</b>으로 보이고, 이 모임 기상·출발 알람이 꺼져요.<br>단톡에 보낼 취소 글도 바로 만들어 드려요.',
      { ok: '모임 취소하기', cancel: '닫기' });
    if (!ok) return;
    const ev = e, code = this.code;
    let cancelled = false;
    try { const r = await this.rpc('ge_cancel', { p_id: ev.id, p_note: null }); cancelled = !!(r && r.ok); } catch (err) { cancelled = false; }
    if (cancelled) {
      this._setCancelled(code, { at: new Date().toISOString(), note: '' });
      this._applyCancelToSchedules(code, true);
      U.toast('모임을 취소했어요. 참석자 앱에서도 취소됨으로 보여요.', 3000);
      this.view = 'detail'; this.render();
      this._offerGroupCancelNotice(ev, true);
      return;
    }
    // 서버에 취소 기능이 아직 없거나 실패: 예전처럼 지우고, 알릴 글만 띄움 (참석자 알람은 각자 꺼야 함)
    if (!confirm('지금은 취소 표시를 남길 수 없어요. 대신 단체 일정을 지울까요? 참석 응답과 톡방 내용도 지워져요.')) return;
    try { await this.rpc('ge_delete', { p_id: ev.id }); }
    catch (err) { U.toast('삭제하지 못했어요.'); return; }
    this._applyCancelToSchedules(code, true);
    U.toast('삭제했어요.'); this.code = null; this.ev = null; this.openList();
    this._offerGroupCancelNotice(ev, false);
  },
  async _hardDelete() {
    if (!confirm('단체 일정을 완전히 지울까요? 참석 응답과 톡방 내용도 모두 지워져요.')) return;
    try { await this.rpc('ge_delete', { p_id: this.ev.id }); U.toast('삭제했어요.'); this.code = null; this.ev = null; this.openList(); }
    catch (e) { U.toast('삭제하지 못했어요.'); }
  },
  _isUpcoming(ymd, now) {
    const t = now ? new Date(now) : new Date(); const p = n => String(n).padStart(2, '0');
    return String(ymd || '') >= `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
  },

  /** 단톡에 보낼 모임 취소 글 (auto: 참석자 앱 알람이 자동으로 꺼지는지) */
  groupCancelMsg(e, rain, now, auto) {
    const d = new Date(String(e.round_date) + 'T00:00:00');
    const t = now ? new Date(now) : new Date(); t.setHours(0, 0, 0, 0);
    const diff = Math.round((d - t) / 864e5);
    const day = diff === 0 ? '오늘' : diff === 1 ? '내일' : `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
    const course = String((e.course && e.course.name) || e.course_name || '').trim();
    const title = String(e.title || '').trim() || '모임';
    const what = `${day}${e.tee_off ? ' ' + e.tee_off : ''}${course ? ' ' + course : ''} ${title}`;
    const tail = auto ? ' 버디플래너에 받은 일정은 취소됨으로 바뀌고 기상 알람도 꺼져요.' : ' 앱에 받아 둔 일정과 알람은 각자 지워 주세요.';
    return (rain
      ? `${what}은 비 예보 때문에 취소합니다. 양해 부탁드리고, 다음 일정은 다시 공지드리겠습니다.`
      : `${what}은 사정이 생겨 취소합니다. 양해 부탁드리고, 다음 일정은 다시 공지드리겠습니다.`) + tail;
  },
  _offerGroupCancelNotice(e, auto) {
    setTimeout(() => {
      const bg = App.showModal('참석자에게 취소를 알릴까요?', `
        <div class="pay-success" style="padding-top:var(--sp-2);">
          <p>${U.esc(e.title || '모임')} 취소를 단톡에 알릴 글을 만들어 드릴게요.</p>
          <button class="btn-primary" id="gcx-rain" style="width:100%; margin-bottom:var(--sp-2);">☔ 비 때문에 취소 알리기</button>
          <button class="btn-ghost" id="gcx-other" style="width:100%; margin-bottom:var(--sp-2);">다른 이유로 취소 알리기</button>
          <button class="btn-ghost" id="gcx-no" style="width:100%;">안 알릴게요</button>
        </div>`);
      if (!bg) return;
      const open = (rain) => {
        if (typeof Timeline === 'undefined' || !Timeline.openLateShare) { App.closeModal(); return; }
        (Timeline._lateMsg || (Timeline._lateMsg = {})).gcancel = { who: '참석자', title: '취소 알리기', msg: this.groupCancelMsg(e, rain, null, auto) };
        Timeline.openLateShare('gcancel');
      };
      bg.querySelector('#gcx-rain').onclick = () => open(true);
      bg.querySelector('#gcx-other').onclick = () => open(false);
      bg.querySelector('#gcx-no').onclick = () => App.closeModal();
    }, 350);
  },

  /* ── 12/08: 취소된 모임 (참석자 기기) ── */
  _cx() { try { return JSON.parse(localStorage.getItem('bp_ge_cancelled') || '{}') || {}; } catch (e) { return {}; } },
  _setCancelled(code, info) { const m = this._cx(); m[code] = info; try { localStorage.setItem('bp_ge_cancelled', JSON.stringify(m)); } catch (e) { } },
  isCancelled(code) { return !!(code && this._cx()[code]); },
  /** 이 모임 링크로 받은 내 일정: 취소됨 표시 + 알람 끔. 새로 바뀐 일정 수 */
  _applyCancelToSchedules(code, quiet) {
    let n = 0; const names = [];
    (State.schedules || []).forEach(s => {
      if (!s || s.groupCode !== code || s.groupCancelled) return;
      try { if (typeof Timeline !== 'undefined' && Timeline.clearSchedAlarms) Timeline.clearSchedAlarms(s, true); } catch (e) { }
      s.alarmOff = true; s.groupCancelled = { at: new Date().toISOString() };
      n++; names.push(`${U.fmtDateShort ? U.fmtDateShort(new Date(s.date)) : ''} ${(s.course && s.course.name) || ''}`.trim());
    });
    if (n) {
      State.saveSchedules();
      try { if (window.NativeApp && NativeApp.resyncAlarms) NativeApp.resyncAlarms(); } catch (e) { }
      if (!quiet) U.toast(`📢 ${names[0]} 모임이 취소됐어요 · 이 모임 알람을 껐어요`, 4500);
    }
    return n;
  },
  /** 서버에 물어서 취소된 모임 반영 (내 일정의 단체 코드 + 단체 목록). 바뀐 게 있으면 true */
  async syncCancelled(extra) {
    const codes = new Set(extra || []);
    (State.schedules || []).forEach(s => { if (s && s.groupCode && !s.groupCancelled) codes.add(s.groupCode); });
    (this.cachedList() || []).forEach(x => { if (x && x.code) codes.add(x.code); });
    const list = [...codes].filter(c => /^[0-9a-f]{16}$/.test(c)).slice(0, 50);
    if (!list.length) return false;
    let r;
    try { r = await this.rpc('ge_cancelled', { p_codes: list }, true); } catch (e) { return false; }   // 서버에 아직 없으면 조용히 넘어감
    if (!Array.isArray(r)) return false;
    let changed = false;
    r.forEach(x => {
      if (!x || !x.code) return;
      if (!this.isCancelled(x.code)) { this._setCancelled(x.code, { at: x.cancelled_at || '', note: x.note || '' }); changed = true; }
      if (this._applyCancelToSchedules(x.code)) changed = true;
    });
    return changed;
  },

  /* ── 상세 (우리 조 시간표) ── */
  renderDetail(el) {
    const e = this.ev;
    if (!e) {
      el.innerHTML = `<div class="gp-wrap"><div class="gp-top"><button class="gp-back" onclick="Group.openList()">‹ 단체 일정</button><div class="gp-top-t">단체 일정</div></div>
        <div class="gp-empty">${this.loading || !this.err ? '불러오는 중…' : U.esc(this.err)}</div></div>`;
      return;
    }
    const owner = e.i_am_owner;
    // 웹(카톡 브라우저)으로 연 참석자: 앱 설치 안내만 (설치 없이 보기는 뺌 — 2026-11-20 대표 결정)
    if (!owner && !U.isNativeApp()) return this._renderWebLanding(el, e);
    const me = this.pickId ? this._member(this.pickId) : null;
    const yes = e.members.filter(m => m.status === 'yes').length;
    const meet = e.meet_time || this._minus(e.tee_off, 30);
    const teamMode = this._hasTeamTimes();

    // 조별로 묶기
    const teams = {};
    e.members.forEach(m => { const k = m.team_no || 0; (teams[k] = teams[k] || []).push(m); });
    const teamKeys = Object.keys(teams).map(Number).sort((a, b) => (a || 99) - (b || 99));
    const hasTeams = teamKeys.some(k => k > 0);
    const rows = (list) => list.map(m => `
      <div class="gp-mem ${owner ? 'tap' : ''} ${me && me.id === m.id ? 'me' : ''}" ${owner ? `onclick="Group.openAssign(${m.id})"` : ''}>
        ${this._avatar(m.name)}
        <div class="gp-mem-info"><div class="gp-mem-n">${U.esc(m.name)}${m.is_owner ? ' <span class="gp-badge">만든 사람</span>' : ''}${me && me.id === m.id ? ' <span class="gp-badge sub">나</span>' : ''}</div>
          <div class="gp-mem-r">${this._moveText(m)}</div></div>
        ${owner && m.phone && !m.is_owner ? `<button class="gp-sms" onclick="Group.smsMember(${m.id}, event)" aria-label="${U.esc(m.name)}님에게 문자">문자</button>` : ''}
        ${this._statusChip(m)}
      </div>`).join('');
    const membersHtml = teamKeys.map(k => `
      ${hasTeams ? `<div class="gp-team">${k ? this._teamLabel(k) : '조 미정'}${owner && k && teams[k].some(m => m.phone && !m.is_owner) ? `<button class="gp-sms team" onclick="Group.smsTeam(${k})">이 조에 문자</button>` : ''}</div>` : ''}
      <div class="gp-card">${rows(teams[k])}</div>`).join('');

    // 차량
    const drivers = e.members.filter(m => m.transport === 'self' && m.status !== 'no');
    const cars = drivers.map(d => {
      const riders = this._ridersOf(d.id);
      return `<div class="gp-car-row"><b>🚗 ${U.esc(d.name)} 차</b><span>${riders.length ? riders.map(r => U.esc(r.name) + (r.ride_note ? `(${U.esc(r.ride_note)})` : '')).join(', ') : '혼자'}</span></div>`;
    }).join('');
    const needRide = e.members.filter(m => m.transport === 'ride' && !m.car_driver_id && m.status !== 'no');

    // 총무가 바꾼 내용 / 내 일정과 다른 점 안내
    let notices = this._noticesHTML(e, me);
    if (this.isCancelled(this.code)) {
      notices = `<div class="gp-notice gp-cancelled"><b>🚫 취소된 모임이에요</b><div>${owner ? '참석자 앱에도 취소됨으로 보이고, 이 모임 알람은 꺼져요.' : '모임을 만든 사람이 이 모임을 취소했어요. 이 모임으로 받은 일정의 알람은 꺼 두었어요.'}</div>${owner ? `<button onclick="Group._offerGroupCancelNotice(Group.ev, true)">단톡에 취소 알리기</button>` : ''}</div>` + notices;
    }

    // 내 응답 패널 (총무가 아닐 때)
    const pending = e.members.filter(m => !m.is_owner && m.status !== 'yes' && m.status !== 'no');
    const ownerMe = owner ? e.members.find(m => m.is_owner) : null;
    let myPanel = owner ? `${teamMode && ownerMe && ownerMe.team_no ? this._myCardHTML(ownerMe) : ''}${pending.length ? `<button class="gp-btn navy" style="margin:0 0 8px" onclick="Group.share('remind')">🔔 아직 답 안 한 ${pending.length}명에게 다시 알리기</button>` : ''}
      <button class="gp-btn line" style="margin:0 0 12px" onclick="Group.addToMine()">📅 내 일정에도 등록 (출발 시간·알람 계산)</button>` : '';
    if (!owner) {
      // 12/20: 공유는 참가자에게만 가므로 '참석' 버튼 없음 — 이름을 고르면 참석, 카드 하나에서 출발 설정 → [내 일정에 등록] → 타임라인
      if (!me) {
        const choices = e.members.filter(m => !m.is_owner);
        myPanel = `
          <div class="gp-ask">
            <div class="gp-lab" style="font-size:16px;">나는 누구인가요?</div>
            <div class="gp-note" style="margin:-2px 0 10px;">이름을 누르면 내 조·티업과 출발 시간이 나와요</div>
            <div class="gp-pickrow">${choices.map(m => `<button class="${m.claimed ? 'taken' : ''}" onclick="Group.pickMe(${m.id})">${U.esc(m.name)}${m.claimed ? ' ✓' : ''}</button>`).join('')}
              <button class="add" onclick="Group.joinSelf()">＋ 명단에 없어요</button></div>
            ${choices.some(m => m.claimed) ? '<div class="gp-note">✓ 표시는 이미 다른 기기에서 고른 이름이에요.</div>' : ''}
            <div class="gp-absent-row"><span>이번엔 못 가나요?</span><button onclick="Group.openAbsent()">불참 알리기</button></div>
          </div>`;
      } else if (me.status === 'no') {
        myPanel = `
          <div class="gp-ask">
            <div class="gp-lab" style="font-size:16px;">${U.esc(me.name)}님은 불참으로 알렸어요</div>
            <div class="gp-note" style="margin:-2px 0 10px;">갈 수 있게 되면 아래를 눌러 주세요</div>
            <button class="gp-btn navy" onclick="Group.rejoin()">다시 참석할게요</button>
          </div>`;
      } else {
        myPanel = this._mergedCardHTML(me);
      }
    }

    // ── 2026.11 개편 화면 ──
    const no = e.members.filter(m => m.status === 'no').length;
    const wait = e.members.length - yes - no;
    const rd = new Date(e.round_date + 'T00:00:00'); const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const dd = Math.round((rd - t0) / 864e5);
    const nTeams = [...new Set(e.members.map(m => m.team_no).filter(Boolean))].length;
    const back = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
    const chip = (m) => `<button class="v2-gp-chip ${m.status === 'yes' ? 'yes' : m.status === 'no' ? 'no' : 'wait'}${me && me.id === m.id ? ' me' : ''}" ${owner ? `onclick="Group.openAssign(${m.id})"` : ''}>${U.esc(m.name)}${m.is_owner ? ' · 만든 사람' : ''}</button>`;
    const teamRows = teamKeys.filter(k => k > 0).map(k => {
      const t = this._teamMeta(k);
      const names = teams[k].map(m => U.esc(m.name) + (m.status === 'no' ? '(불참)' : '')).join(' · ');
      return `<div class="v2-gp-team"><b>${k}조</b><span>${names}${t && t.course ? ` <em>${U.esc(t.course)}</em>` : ''}</span><i>${U.esc((t && t.tee) || e.tee_off || '')}</i>
        ${owner && teams[k].some(m => m.phone && !m.is_owner) ? `<button class="v2-link" style="font-size:0.8125rem; padding:0 0 0 6px;" onclick="Group.smsTeam(${k})">문자</button>` : ''}</div>`;
    }).join('');
    const unassigned = (teams[0] || []).filter(m => m.status !== 'no');
    const carRows = drivers.map(d => {
      const riders = this._ridersOf(d.id);
      return `<div class="v2-gp-car"><span>${U.esc(d.name)} 차${riders.length ? ` · ${riders.map(r => U.esc(r.name)).join(', ')}` : ''}</span><b class="${riders.length ? '' : 'ok'}">${riders.length ? `${riders.length}명 탑승` : '혼자 가요'}</b></div>`;
    }).join('');

    el.innerHTML = `
      <div class="v2-pagehead">
        <button class="v2-iconbtn" style="margin-left:-10px;" onclick="Group.openList()" aria-label="뒤로가기">${back}</button>
        <h1 style="font-size:1.25rem; flex:1;">단체 일정</h1>
        ${owner ? `<button class="v2-link" style="padding:8px;" onclick="Group.startEdit()">수정</button>` : ''}
      </div>
      <div class="v2-scroll"><div class="v2-body">
        <div class="v2-gp-hero">
          <div class="tag">${owner ? '내가 만든 모임' : '참석 일정'} · ${dd > 0 ? 'D-' + dd : dd === 0 ? 'D-Day' : '지난 일정'}</div>
          <h3>${U.esc(e.title)}</h3>
          <div class="sub">${this._date(e.round_date)} · ${U.esc(e.course.name)} · ${U.esc(e.tee_off)}${nTeams ? ` · ${nTeams}팀` : ''}</div>
          <div class="stats">
            <div class="yes"><span>참석</span><b>${yes}</b></div>
            <div class="no"><span>불참</span><b>${no}</b></div>
            <div class="wait"><span>미응답</span><b>${wait}</b></div>
          </div>
          <div class="btns">
            <button class="kakao" onclick="Group.share()">${owner ? '카톡으로 링크 보내기' : '카톡으로 공유하기'}</button>
            ${owner && pending.length ? `<button class="white" onclick="Group.share('remind')">미응답 ${pending.length}명 다시 알림</button>` : `<button class="white" onclick="Group.openChat()">단체 톡방${e.chat_count ? ` (${e.chat_count})` : ''}</button>`}
          </div>
        </div>
        ${notices}
        ${!owner ? myPanel : (teamMode && ownerMe && ownerMe.team_no ? this._myCardHTML(ownerMe) : '')}
        <div class="v2-card">
          <div class="v2-gp-h"><b>참석자</b><span>받은 링크로 로그인 없이 응답해요</span></div>
          <div class="v2-gp-chips">${e.members.map(chip).join('')}</div>
          ${owner ? `<p class="v2-hint" style="margin-top:10px;">이름을 누르면 조와 차를 정할 수 있어요.</p>` : ''}
        </div>
        ${hasTeams || owner ? `<div class="v2-card">
          <div class="v2-gp-h"><b>조 편성</b>${owner ? `<button class="v2-gp-mini" onclick="Group.startEdit()">조 편성 수정</button>` : ''}</div>
          ${teamRows || '<p class="v2-hint" style="margin:0;">아직 조를 정하지 않았어요.</p>'}
          ${unassigned.length && hasTeams ? `<div class="v2-gp-team"><b style="color:#64748b;">미정</b><span>${unassigned.map(m => U.esc(m.name)).join(' · ')}</span><i></i></div>` : ''}
        </div>` : ''}
        <div class="v2-card">
          <div class="v2-gp-h"><b>차량 · 카풀</b></div>
          ${carRows || '<p class="v2-hint" style="margin:0 0 4px;">아직 직접 운전하는 사람이 없어요.</p>'}
          ${needRide.length ? `<p class="v2-hint" style="margin-top:8px;">차 없는 참석자 ${needRide.length}명 · ${needRide.map(r => U.esc(r.name) + (r.ride_note ? `(${U.esc(r.ride_note)})` : '')).join(', ')} · 카풀을 정하면 각자 출발 시간도 바뀌어요</p>` : ''}
        </div>
        <div class="v2-card" style="padding:14px 18px;">
          ${teamMode ? `<div class="v2-gp-info"><span>조별 티업</span><b>${e.teams.filter(t => t.tee && e.members.some(m => m.team_no === t.no)).map(t => `${t.no}조 ${U.esc(t.tee)}`).join(' · ')}</b></div>`
            : `<div class="v2-gp-info"><span>모이는 시간</span><b>${U.esc(meet)} 클럽하우스</b></div>`}
          ${e.meal_before ? `<div class="v2-gp-info"><span>아침</span><b>${e.meal_time ? U.esc(e.meal_time) + ' ' : ''}${U.esc(e.meal_before.name)}</b></div>` : ''}
          ${e.meal_after ? `<div class="v2-gp-info"><span>뒤풀이</span><b>${U.esc(e.meal_after.name)}</b></div>` : ''}
          ${e.memo ? `<div class="v2-gp-info"><span>공지</span><b>${U.esc(e.memo)}</b></div>` : ''}
        </div>
        ${owner ? `<button class="v2-btn-line" onclick="Group.addToMine()">내 일정에도 등록 (출발 시간·알람 계산)</button>
          <button class="v2-btn-line" onclick="Group.openChat()">단체 톡방${e.chat_count ? ` (${e.chat_count})` : ''}</button>` : ''}
        <button class="v2-link" style="display:block; margin:18px auto 8px; color:#dc2626; text-decoration:underline; font-size:1rem;" onclick="Group.removeMine()">이 단체 일정 삭제하기</button>
      </div></div>`;
  },

  /* ── 변경 안내 ── */
  /** 참석자가 마지막으로 본 내용 (기기에 저장): 날짜·티오프·집결·아침 식당·내 조·내 차 */
  _snapshot(e, me) {
    const driver = me && me.car_driver_id ? this._member(me.car_driver_id) : null;
    return {
      date: e.round_date, tee: me ? this._teeFor(me) : e.tee_off, meet: e.meet_time || this._minus(e.tee_off, 30),
      meal: e.meal_before ? e.meal_before.name : '', team: me ? (me.team_no || 0) : null,
      car: me ? (driver ? driver.name : (me.transport === 'self' ? '직접 운전' : '')) : null,
    };
  },
  _linkedSchedule() {
    return (State.schedules || []).find(s => s && s.groupCode === this.code) || null;
  },
  _noticesHTML(e, me) {
    let html = '';
    // 1) 총무가 바꾼 것 (참석자만, 처음 볼 때는 저장만)
    // 12/22: 이름을 고르기 전 모습(조·차 없음)은 저장하지 않음 — 처음 이름을 고르면 '티오프 08:10 → 08:17 바뀌었어요'가 뜨고, 나중에 차를 정해 줘도 알림이 안 뜨던 것
    if (!e.i_am_owner && me) {
      const all = this._store('bp_ge_seen');
      const now = this._snapshot(e, me);
      let was = all[this.code];
      if (was && was.team === null) was = null;   // 이름 고르기 전에 저장된 예전 기록은 새로 시작
      if (!was) { all[this.code] = now; this._save('bp_ge_seen', all); }
      else {
        const L = [];
        if (was.date !== now.date) L.push(`날짜 ${this._date(was.date)} → <b>${this._date(now.date)}</b>`);
        if (was.tee !== now.tee) L.push(`티오프 ${U.esc(was.tee)} → <b>${U.esc(now.tee)}</b>`);
        if (was.meet !== now.meet) L.push(`집결 ${U.esc(was.meet)} → <b>${U.esc(now.meet)}</b>`);
        if (was.meal !== now.meal) L.push(now.meal ? `아침 식당 <b>${U.esc(now.meal)}</b>` : '아침 식사 취소');
        if (me && was.team !== null && was.team !== now.team) L.push(now.team ? `내 조 <b>${now.team}조</b>` : '내 조 미정으로 바뀜');
        if (me && was.car !== null && was.car !== now.car && now.car) L.push(`내 차 <b>${U.esc(now.car)}${now.car === '직접 운전' ? '' : ' 차'}</b>`);
        if (L.length) html += `<div class="gp-notice"><b>📢 모임 내용이 바뀌었어요</b><div>${L.join('<br>')}</div><button onclick="Group.seenChanges()">확인했어요</button></div>`;
        else if (JSON.stringify(was) !== JSON.stringify(now)) { all[this.code] = now; this._save('bp_ge_seen', all); }
      }
    }
    // 2) 내 일정(출발 알람)이 단체 일정과 다를 때
    const mine = this._linkedSchedule();
    if (mine) {
      const d = new Date(mine.date); const p = n => String(n).padStart(2, '0');
      const ymd = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
      const myTee = this._teeFor(me || (e.i_am_owner ? e.members.find(x => x.is_owner) : null));
      if (ymd !== e.round_date || mine.teeOff !== myTee) {
        html += `<div class="gp-notice warn"><b>⏰ 내 일정은 아직 예전 시간이에요</b><div>내 일정: ${this._date(ymd)} ${U.esc(mine.teeOff)} → 단체 일정: <b>${this._date(e.round_date)} ${U.esc(myTee)}</b></div><button onclick="Group.syncMine()">내 일정 맞추기</button></div>`;
      }
    }
    return html;
  },
  seenChanges() {
    const all = this._store('bp_ge_seen');
    all[this.code] = this._snapshot(this.ev, this.pickId ? this._member(this.pickId) : null);
    this._save('bp_ge_seen', all);
    this.render();
  },
  /** 내 일정의 날짜·티오프를 단체 일정에 맞추고 출발 시간·알람을 다시 계산 */
  syncMine() {
    const e = this.ev; const mine = this._linkedSchedule(); if (!e || !mine) return;
    const idx = State.schedules.indexOf(mine);
    if (idx < 0) return;
    // 예전 시각으로 걸린 알람을 먼저 지움 → 바뀐 시각으로 한 번만 울림 (일정 수정 화면·AI 변경과 같은 순서)
    if (typeof Timeline !== 'undefined' && Timeline.clearSchedAlarms) Timeline.clearSchedAlarms(mine, true);
    const next = Object.assign({}, mine);
    next.date = new Date(e.round_date + 'T00:00:00');
    next.teeOff = this._teeFor(this._member(this.pickId) || (e.i_am_owner ? e.members.find(x => x.is_owner) : null));
    State.updateSchedule(idx, next);
    if (State.saveFailed) { State.schedules[idx] = mine; try { Timeline.autoScheduleAllAlarms(); } catch (err) {} return; }
    try { if (typeof Timeline !== 'undefined') Timeline.autoScheduleAllAlarms(); } catch (err) {}
    U.toast('내 일정을 단체 일정에 맞췄어요. 출발 시간도 다시 계산했어요.');
    this.render();
  },

  pickMe(id) {
    const m = this._member(id); if (!m) return;
    if (m.claimed && !confirm(`'${m.name}'은(는) 이미 다른 기기에서 고른 이름이에요. 본인이 맞나요?\n(본인이 아니면 저장되지 않아요. 모임을 만든 사람에게 풀어 달라고 하세요)`)) return;
    this.pickId = id; this.setMyPick(this.code, id);
    if (m.status !== 'yes' && m.status !== 'no') { m.transport = m.transport || 'self'; this._respondQuiet(m, 'yes').then(ok => { if (ok) this.render(); }).catch(() => { }); }
    this.render();
  },
  unpick() { this.pickId = null; this.setMyPick(this.code, null); this.render(); },
  async joinSelf() {
    const name = prompt('명단에 넣을 내 이름', '');
    if (!name || !name.trim()) return;
    try {
      const r = await this.rpc('ge_join', { p_code: this.code, p_name: name.trim() }, true);
      if (!r || !r.ok) throw new Error(r && r.error);
      this.pickId = r.member_id; this.setMyPick(this.code, r.member_id);
      await this.load();
    } catch (e) {
      U.toast(String(e.message).includes('name_exists') ? '같은 이름이 이미 있어요. 명단에서 골라 주세요.' : '추가하지 못했어요.');
    }
  },
  setMove(t) {
    const me = this._member(this.pickId); if (!me) return;
    const note = U.$('#gp-ridenote'); if (note) me.ride_note = note.value;
    me.transport = t; this.render();
  },
  async respond(status) {
    const me = this._member(this.pickId); if (!me) return;
    const note = U.$('#gp-ridenote');
    try {
      const r = await this.rpc('ge_respond', {
        p_code: this.code, p_member: me.id, p_token: this.token(this.code), p_status: status,
        p_transport: status === 'yes' ? (me.transport || null) : null,
        p_ride_note: me.transport === 'ride' ? ((note && note.value) || me.ride_note || null) : null
      }, true);
      if (!r || !r.ok) {
        if (r && r.error === 'taken') { U.toast('다른 기기에서 이미 고른 이름이에요. 모임을 만든 사람에게 풀어 달라고 하세요.'); this.unpick(); return; }
        throw new Error(r && r.error);
      }
      U.toast(status === 'yes' ? '참석으로 알렸어요! 모임을 만든 사람 화면에 바로 보여요.' : '불참으로 알렸어요.');
      await this.load();
    } catch (e) { U.toast('보내지 못했어요. 잠시 후 다시 시도해 주세요.'); }
  },

  /* ── 참석자: 웹으로 열었을 때 앱 설치 안내 (기본) ── */
  _gwPrep() {
    if (typeof HomeAdd === 'undefined') return false;
    const keep = `g=${this.code}${this.pickId ? `&m=${this.pickId}` : ''}`;
    HomeAdd._getApp = { keep, webUrl: `${this.BASE_URL}/?${keep}`, sched: null };
    return true;
  },
  gwStore() { if (this._gwPrep()) { HomeAdd._copy(HomeAdd._getApp.webUrl); HomeAdd.goStore(); } },
  gwOpen() { if (this._gwPrep()) HomeAdd.openInApp(); },
  _renderWebLanding(el, e) {
    el.innerHTML = `
      <div class="gw-land">
        <div class="k">⛳ BuddyPlanner 단체 일정</div>
        <div class="t">${this._date(e.round_date)} ${U.esc(e.course.name)}<br>${U.esc(e.title)}에 초대됐어요</div>
        <div class="m">앱에서 열면 <b>내 조·티오프·출발 시간</b>이 내 일정에 자동으로 들어가요.</div>
        <div class="card">✔ 로그인 없이 바로<br>✔ 집·회사에서 몇 시에 나가야 하는지 계산<br>✔ 조편성·카풀 확인</div>
        <button class="store" onclick="Group.gwStore()">앱 설치하고 열기</button>
        <button class="open" onclick="Group.gwOpen()">이미 앱이 있어요 · 앱에서 열기</button>
        <div class="m" style="font-size:12.5px;color:#94a3b8;margin-top:12px;">설치한 뒤 앱을 처음 열면 이 일정이 바로 들어가요.</div>
      </div>`;
    // 카드의 [앱에서 일정 받기]는 바로 앱으로, [앱 설치하고 받기]는 안드로이드면 바로 스토어로 (아이폰은 버튼을 눌러야 링크가 복사돼서 안내 화면에서 누르게)
    if (!this._autoGo) {
      const q = location.search;
      if (/[?&]open=app\b/.test(q)) { this._autoGo = 1; setTimeout(() => this.gwOpen(), 300); }
      else if (/[?&]get=app\b/.test(q) && typeof HomeAdd !== 'undefined' && HomeAdd.isAndroid()) { this._autoGo = 1; setTimeout(() => this.gwStore(), 300); }
    }
  },

  /* ── 참석자(앱): 출발지·준비 시간·어디로 → 내 일정에 바로 넣기 ── */
  qa: null,
  _qa() {
    if (!this.qa || this.qa.code !== this.code) {
      let prep = 45; try { const v = parseInt(localStorage.getItem('bp_last_prep'), 10); if (v > 0 && v <= 180) prep = v; } catch (e) { }
      const e = this.ev || {};
      this.qa = { code: this.code, start: '집', prep, route: e.meal_before && e.meal_before.lat ? 'meal' : 'course' };
    }
    return this.qa;
  },
  setQa(k, v) { this._qa()[k] = v; this.render(); },
  _quickAddHTML(me) {
    if (!U.isNativeApp() || !me || me.status === 'no' || this._linkedSchedule()) return '';
    const q = this._qa(); const e = this.ev;
    const P = [30, 45, 60, 90]; if (!P.includes(q.prep)) { P.push(q.prep); P.sort((a, b) => a - b); }
    const meal = e.meal_before && e.meal_before.lat;
    const seg = (k, list) => `<div class="gq-seg">${list.map(([v, label]) => `<button type="button" class="${String(q[k]) === String(v) ? 'on' : ''}" onclick="Group.setQa('${k}', ${typeof v === 'number' ? v : `'${v}'`})">${label}</button>`).join('')}</div>`;
    return `
      <div class="gq-card">
        <div class="lab">어디서 출발해요?</div>
        ${seg('start', [['집', '🏠 집'], ['회사', '🏢 회사'], ['직접 입력', '✏️ 직접 입력']])}
        <div class="lab">준비 시간</div>
        ${seg('prep', P.map(v => [v, v + '분']))}
        ${meal ? `<div class="lab">어디로 먼저 가요?</div>
        ${seg('route', [['course', '⛳ 골프장'], ['meal', '🍲 아침 식당']])}` : ''}
        <button class="gp-btn navy" onclick="Group.quickAdd()">내 일정에 넣고 타임라인 보기</button>
        ${this.signedIn() ? '' : `<div class="gq-login">🔔 <b>카카오로 로그인하면 알람까지</b> 받아요. 기상·출발 알람이 울리고, 모임 시간이 바뀌면 알려 드려요.<button onclick="App.navigate('login')">카카오로 로그인</button></div>`}
      </div>`;
  },
  async quickAdd() {
    const e = this.ev; const me = this._member(this.pickId); if (!e || !me) return;
    if (typeof Billing !== 'undefined' && !Billing.guardScheduleLimit()) return;
    const q = this._qa();
    // 일정에 넣으면 참석으로 알림 (이미 참석이면 그대로)
    if (me.status !== 'yes') {
      try { await this.rpc('ge_respond', { p_code: this.code, p_member: me.id, p_token: this.token(this.code), p_status: 'yes', p_transport: me.transport || null, p_ride_note: me.transport === 'ride' ? (me.ride_note || null) : null }, true); } catch (err) { /* 일정 넣기는 계속 */ }
    }
    try { localStorage.setItem('bp_last_prep', String(q.prep)); } catch (err) { }
    const c = e.course || {};
    const course = { id: c.id || '', name: c.name, addr: c.addr || '', region: (c.addr || '').split(' ').slice(0, 2).join(' '), lat: c.lat, lng: c.lng };
    const mb = e.meal_before && e.meal_before.lat ? { name: e.meal_before.name, lat: e.meal_before.lat, lng: e.meal_before.lng, addr: e.meal_before.addr || '' } : null;
    const route = q.route === 'meal' && mb ? 'meal' : 'course';
    const tee = this._teeFor(me);
    const [h, m] = String(tee).split(':').map(Number);
    const date = new Date(e.round_date + 'T00:00:00');
    Register.editIdx = null;
    Register._pendingShared = { course, date, teeOff: tee, meet: null, meal: mb, post: null, mealDuration: mb ? 50 : 0, route };
    App.navigate('register');
    setTimeout(() => {
      Register.prefill({ course: course.lat ? course : null, date, h, m });
      Register.groupCode = this.code;
      Register.groupLogin = true;   // 단체 링크로 받은 일정 → 로그인하면 알람
      const pill = (sel, txt) => [...document.querySelectorAll(sel)].find(b => b.textContent.trim() === txt || b.dataset.t === txt);
      const pp = pill('#r-pills .pill', String(q.prep));
      if (pp) Register.setPrepTime(q.prep, pp); else { Register.prep = q.prep; if (Register.sg) Register.sg.prep = true; }
      if (document.querySelector('#r-shared-routes')) Register.setSharedRoute(route); else if (Register.sg) Register.sg.route = true;
      const sp = pill('#r-startpoint-pills .pill', q.start);
      if (sp) Register.setStartPoint(q.start, sp);
      // 출발지 주소가 이미 있으면 바로 계산해서 저장 → 타임라인 / 없으면 주소 검색이 열림 (고르면 '스마트 플랜 만들기')
      if (Register.sg && Register.sg.start) setTimeout(() => Register.createPlan(), 150);
      else U.toast(`${q.start === '직접 입력' ? '출발지' : q.start} 주소를 한 번만 넣어 주세요. 그다음 아래 버튼을 누르면 끝나요.`, 3500);
    }, 320);
  },

  /** 참석자: 내 일정에 등록 → 등록 화면에 골프장·날짜·티오프·아침 식당을 채워서 엶 (출발 시간·알람은 기존 계산 그대로) */
  addToMine() {
    const e = this.ev; if (!e) return;
    const c = e.course || {};
    const course = { id: c.id || '', name: c.name, addr: c.addr || '', region: (c.addr || '').split(' ').slice(0, 2).join(' '), lat: c.lat, lng: c.lng };
    const meM = this._member(this.pickId) || (e.i_am_owner ? e.members.find(x => x.is_owner) : null);
    const [h, m] = String(this._teeFor(meM)).split(':').map(Number);
    const date = new Date(e.round_date + 'T00:00:00');
    Register.editIdx = null;
    App.navigate('register');
    setTimeout(() => {
      Register.prefill({ course, date, h, m });
      Register.groupCode = this.code;
      if (e.meal_before) Register.setMealFromAI('before', { name: e.meal_before.name, lat: e.meal_before.lat, lng: e.meal_before.lng });
      if (e.meal_after) Register.setMealFromAI('after', { name: e.meal_after.name, lat: e.meal_after.lat, lng: e.meal_after.lng });
      U.toast('출발지를 확인하고 저장하면 출발 시간과 알람이 계산돼요.', 3500);
    }, 300);
  },

  /* ── 총무: 조·차 배정 시트 ── */
  _assign: null,
  openAssign(id) {
    const m = this._member(id); if (!m || !this.ev.i_am_owner) return;
    this._assign = { id, team: m.team_no || null, transport: m.transport || null, driver: m.car_driver_id || null, phone: null };
    this._renderAssign();
  },
  _renderAssign() {
    const a = this._assign; const m = this._member(a.id); if (!m) return;
    const e = this.ev;
    const maxTeam = Math.max(4, Math.ceil(e.members.length / 4) + 1, ...e.members.map(x => x.team_no || 0), ((e.teams || []).length));
    const teams = [null].concat(Array.from({ length: Math.min(maxTeam, 20) }, (_, i) => i + 1));
    const others = e.members.filter(x => x.id !== m.id && x.status !== 'no');
    App.closeModal();
    const bg = U.el('div', 'modal-bg'); bg.id = 'app-modal';
    bg.innerHTML = `
      <div class="modal-panel">
        <div class="modal-handle"></div>
        <h3 class="modal-title">${U.esc(m.name)}</h3>
        <div class="gp-sheet">
          <div class="gp-meta">${this._statusChip(m)} ${m.ride_note ? `· 메모: ${U.esc(m.ride_note)}` : ''}</div>
          <div class="gp-lab">조</div>
          <div class="gp-chips">${teams.map(t => `<button class="${a.team === t ? 'on' : ''}" onclick="Group.setAssign('team', ${t === null ? 'null' : t})">${t ? t + '조' + (this._teamMeta(t) && this._teamMeta(t).tee ? ' ' + this._teamMeta(t).tee : '') : '미정'}</button>`).join('')}</div>
          <div class="gp-lab">전화번호 <span class="gp-note" style="font-weight:600">모임을 만든 나에게만 보여요 · 개인 문자 보낼 때 써요</span></div>
          <input id="gp-as-phone" class="gp-input" type="tel" inputmode="tel" maxlength="13" placeholder="010-0000-0000" value="${U.esc(a.phone != null ? a.phone : (m.phone || ''))}" oninput="Group._assign.phone=this.value">
          <div class="gp-lab">이동</div>
          <div class="gp-chips">
            <button class="${a.transport === 'self' ? 'on' : ''}" onclick="Group.setAssign('transport','self')">🚗 직접 운전</button>
            <button class="${a.transport === null ? 'on' : ''}" onclick="Group.setAssign('transport',null)">미정</button>
          </div>
          <div class="gp-lab" style="margin-top:10px">누구 차를 탈까요?</div>
          <div class="gp-chips">${others.map(o => `<button class="${a.transport === 'ride' && a.driver === o.id ? 'on' : ''}" onclick="Group.setAssign('driver', ${o.id})">${U.esc(o.name)} 차</button>`).join('') || '<span class="gp-note">다른 참석자가 없어요</span>'}</div>
          <button class="gp-btn navy" onclick="Group.saveAssign()">저장</button>
          ${!m.is_owner ? `<div class="gp-two">
            ${m.claimed ? `<button class="gp-btn line" onclick="Group.resetClaim(${m.id})">이름 풀어주기</button>` : ''}
            <button class="gp-btn del" onclick="Group.removeMember(${m.id})">명단에서 빼기</button></div>` : ''}
        </div>
      </div>`;
    document.body.appendChild(bg);
    bg.addEventListener('click', ev => { if (ev.target === bg) App.closeModal(); });
    requestAnimationFrame(() => bg.classList.add('open'));
  },
  setAssign(k, v) {
    const a = this._assign; if (!a) return;
    if (k === 'team') a.team = v;
    else if (k === 'transport') { a.transport = v; a.driver = null; }
    else if (k === 'driver') { a.transport = 'ride'; a.driver = v; }
    this._renderAssign();
  },
  async saveAssign() {
    const a = this._assign; if (!a) return;
    try {
      const r = await this.rpc('ge_assign', { p_id: this.ev.id, p_member: a.id, p_team: a.team, p_transport: a.transport, p_driver: a.driver });
      if (!r || !r.ok) throw new Error(r && r.error);
      const m = this._member(a.id);
      const ph = a.phone == null ? null : String(a.phone).replace(/[^0-9]/g, '');
      if (ph !== null && ph !== (m && m.phone || '')) {
        if (ph && !/^0\d{8,10}$/.test(ph)) { U.toast('전화번호를 다시 확인해 주세요.'); return; }
        await this.rpc('ge_set_phone', { p_id: this.ev.id, p_member: a.id, p_phone: ph || null });
      }
      App.closeModal(); this._assign = null; await this.load();
    } catch (e) { U.toast('저장하지 못했어요.'); }
  },
  async removeMember(id) {
    const m = this._member(id); if (!m || !confirm(`${m.name}님을 명단에서 뺄까요?`)) return;
    try { await this.rpc('ge_remove_member', { p_id: this.ev.id, p_member: id }); App.closeModal(); await this.load(); }
    catch (e) { U.toast('빼지 못했어요.'); }
  },
  async resetClaim(id) {
    const m = this._member(id); if (!m || !confirm(`${m.name} 이름을 풀어줄까요? 응답이 초기화되고, 본인이 다시 고를 수 있어요.`)) return;
    try { await this.rpc('ge_reset_claim', { p_id: this.ev.id, p_member: id }); App.closeModal(); await this.load(); }
    catch (e) { U.toast('바꾸지 못했어요.'); }
  },

  /* ── 카톡 공유 ── */
  shareUrl() { return `${this.BASE_URL}/?g=${this.code}`; },
  shareText() {
    const e = this.ev; const meet = e.meet_time || this._minus(e.tee_off, 30);
    if (this._hasTeamTimes()) {
      return `⛳ ${e.title}\n${this._date(e.round_date)} ${e.course.name}\n\n[조편성]\n${this.lineupText()}${e.meal_before ? `\n\n🍲 아침 ${e.meal_time ? e.meal_time + ' ' : ''}${e.meal_before.name}` : ''}${e.memo ? `\n📢 ${e.memo}` : ''}\n\n링크에서 내 이름을 누르면 내 조·티업·일어날 시간이 나와요 👇\n${this.shareUrl()}`;
    }
    return `⛳ ${e.title}\n${this._date(e.round_date)} ${e.course.name} · 티오프 ${e.tee_off}\n${meet} 클럽하우스 집결${e.meal_before ? `\n아침 ${e.meal_before.name}` : ''}\n\n아래 링크에서 내 이름을 골라 참석을 눌러 주세요 👇\n${this.shareUrl()}`;
  },
  /** 12/19: 카드 공유 (앱·웹 같음) — [앱 설치하고 받기] [앱에서 일정 받기] 두 버튼, 긴 링크 글 대신 */
  _feed(title, description) {
    const url = this.shareUrl();
    const L = (u) => ({ mobileWebUrl: u, webUrl: u });
    return {
      objectType: 'feed',
      content: { title, description: String(description).slice(0, 200), imageUrl: 'https://buddyplanner.kr/img/share.jpg', imageWidth: 1200, imageHeight: 630, link: L(url + '&get=app') },
      buttons: [{ title: '앱 설치하고 받기', link: L(url + '&get=app') }, { title: '앱에서 일정 받기', link: L(url + '&open=app') }]
    };
  },
  async _sendFeed(feed, fallbackText, title) {
    try {
      if (U.isNativeApp()) { if (await U.kakaoNativeShare(feed)) return; }
      else if (typeof Kakao !== 'undefined' && typeof Login !== 'undefined' && Login.KAKAO_JS_KEY && Login.KAKAO_JS_KEY !== 'YOUR_KAKAO_JS_KEY') {
        if (!Kakao.isInitialized()) Kakao.init(Login.KAKAO_JS_KEY);
        if (U.kakaoSend(feed)) return;
      }
    } catch (err) { console.warn('kakao share', err); }
    await U.shareOut({ title, text: fallbackText, url: this.shareUrl() });
  },
  async share(kind) {
    const e = this.ev; if (!e) return;
    if (kind === 'remind') return this.shareRemind();
    const meet = e.meet_time || this._minus(e.tee_off, 30);
    const desc = this._hasTeamTimes()
      ? `${e.course.name} · ${[...new Set(e.members.map(m => m.team_no).filter(Boolean))].length}개 조${e.meal_before ? ` · 아침 ${e.meal_time ? e.meal_time + ' ' : ''}${e.meal_before.name}` : ''}\n일정을 받고 내 이름을 누르면 내 조·티업·일어날 시간이 나와요`
      : `${e.course.name} · ${meet} 클럽하우스 집결${e.meal_before ? ` · 아침 ${e.meal_before.name}` : ''}\n일정을 받고 내 이름을 골라 참석을 눌러 주세요`;
    await this._sendFeed(this._feed(`⛳ ${e.title} · ${this._date(e.round_date)} ${e.tee_off}`, desc), this.shareText(), e.title);
  },

  /** 아직 답하지 않은 사람에게 다시 알리기 (카톡 공유 · 안 되면 복사) */
  async shareRemind() {
    const e = this.ev; if (!e) return;
    const url = this.shareUrl();
    const names = e.members.filter(m => !m.is_owner && m.status !== 'yes' && m.status !== 'no').map(m => m.name);
    if (!names.length) { U.toast('모두 답했어요 👍'); return; }
    const who = names.length > 6 ? `${names.slice(0, 6).join(', ')} 외 ${names.length - 6}명` : names.join(', ');
    const text = `🙋 ${e.title} 참석 확인 부탁드려요\n${this._date(e.round_date)} ${e.course.name} · 티오프 ${e.tee_off}\n\n아직 답하지 않으신 분: ${who}\n아래 링크에서 내 이름을 골라 참석/불참을 눌러 주세요 👇\n${url}`;
    await this._sendFeed(this._feed(`🙋 참석 확인 부탁드려요 · ${e.title}`, `${this._date(e.round_date)} ${e.tee_off} ${e.course.name}\n아직 답하지 않으신 분: ${who}`), text, e.title);
  },

  /* ── 단체 톡방 ── */
  openChat() {
    this.view = 'chat'; this.chat = []; this.chatMe = null; this.chatErr = '';
    this.render(); this.startChat();
  },
  closeChat() { this.stopChat(); this.view = 'detail'; this.render(); this.load(); },
  stopChat() { if (this.chatTimer) { clearInterval(this.chatTimer); this.chatTimer = null; } },
  startChat() {
    this.stopChat();
    if (!this.signedIn()) { this.chatErr = 'login'; this.render(); return; }
    this.pollChat(true);
    this.chatTimer = setInterval(() => {
      if (this.view !== 'chat' || !U.$('#screen-group.active')) { this.stopChat(); return; }
      this.pollChat(false);
    }, 4000);
  },
  async pollChat(first) {
    const after = this.chat.length ? this.chat[this.chat.length - 1].id : 0;
    try {
      const r = await this.rpc('ge_chat_list', { p_code: this.code, p_after: after });
      if (!r || !r.ok) { this.chatErr = (r && r.error) || 'error'; this.stopChat(); this.render(); return; }
      this.chatErr = ''; this.chatMe = r.me;
      if (r.messages.length || first) {
        const seen = new Set(this.chat.map(x => x.id));
        r.messages.forEach(x => { if (!seen.has(x.id)) this.chat.push(x); });
        this.renderChatList(true);
      }
    } catch (e) { if (first) { this.chatErr = 'error'; this.render(); } }
  },
  renderChat(el) {
    const e = this.ev;
    let body = '';
    if (this.chatErr === 'login') body = `<div class="gp-empty">단체 톡방은 로그인한 참석자만 쓸 수 있어요.<br><button class="gp-btn navy" style="margin-top:14px" onclick="App.navigate('login')">로그인하기</button></div>`;
    else if (this.chatErr === 'not_member') body = `<div class="gp-empty">로그인한 상태에서 단체 일정 화면에서<br>내 이름을 골라 참석 응답을 하면 들어올 수 있어요.<br><button class="gp-btn line" style="margin-top:14px" onclick="Group.closeChat()">단체 일정으로</button></div>`;
    else if (this.chatErr) body = `<div class="gp-empty">톡방을 불러오지 못했어요.</div>`;
    el.innerHTML = `
      <div class="gp-wrap gp-chatwrap">
        <div class="gp-top"><button class="gp-back" onclick="Group.closeChat()">‹ ${U.esc(e ? e.title : '단체 일정')}</button>
          <div class="gp-top-t">👥 단체 톡방</div><div class="gp-top-m">차 같이 탈 사람·조 편성을 얘기해요 · 만든 사람이 보고 정해요</div></div>
        ${body || `<div class="gp-chat" id="gp-chat"></div>
        <div class="gp-chat-in"><input id="gp-msg" maxlength="500" placeholder="메시지 보내기" onkeydown="if(event.key==='Enter'&&!event.isComposing)Group.send()"><button onclick="Group.send()">보내기</button></div>`}
      </div>`;
    if (!body) this.renderChatList(true);
  },
  renderChatList(scroll) {
    const box = U.$('#gp-chat'); if (!box) return;
    if (!this.chat.length) { box.innerHTML = `<div class="gp-empty" style="padding:40px 10px">첫 메시지를 남겨 보세요.<br>예) "수원역에서 같이 타실 분?"</div>`; return; }
    let last = '';
    box.innerHTML = this.chat.map(x => {
      const d = new Date(x.created_at);
      const day = `${d.getMonth() + 1}월 ${d.getDate()}일`;
      const sep = day !== last ? `<div class="gp-day">${day}</div>` : ''; last = day;
      const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      return `${sep}<div class="gp-msg ${x.mine ? 'mine' : ''}">
        ${x.mine ? '' : `<div class="gp-msg-n">${U.esc(x.author)}${x.owner ? ' <span class="gp-badge">만든 사람</span>' : ''}</div>`}
        <div class="gp-msg-row"><div class="gp-msg-b">${U.esc(x.body)}</div><span class="gp-msg-t">${time}</span></div></div>`;
    }).join('');
    if (scroll) box.scrollTop = box.scrollHeight;
  },
  async send() {
    const inp = U.$('#gp-msg'); if (!inp) return;
    const body = inp.value.trim(); if (!body) return;
    inp.value = '';
    try {
      const r = await this.rpc('ge_chat_send', { p_code: this.code, p_body: body });
      if (!r || !r.ok) { inp.value = body; U.toast(r && r.error === 'too_fast' ? '조금 천천히 보내 주세요.' : '보내지 못했어요.'); return; }
      this.pollChat(false);
    } catch (e) { inp.value = body; U.toast('보내지 못했어요.'); }
  }
};
