/* =========================================
   BuddyPlanner — 내 모임 · 연단체 (2026-12-26)
   · 만든 사람: 모임·회원 명단 → 연단체를 한 번 등록하면 1년 라운딩이 만들어짐 → 매달 참석 확인·빈자리·조편성·골프장 명단
   · 회원: 링크를 열어 이름을 한 번만 고르면 다음 달부터는 링크만 열면 참석 (이름은 이 기기에 기억)
   · 매달 라운딩은 지금의 단체 일정(Group)을 그대로 씀 — group_events.club_id 가 있는 것
   서버: supabase/029_group_clubs.sql (gc_* 함수)
   ========================================= */

const Club = {
  tab: 'cal', flt: 0, y: 0, m: 0, sel: '', yearView: false,
  v: 'pick',              // pick | new | addm | form | dates | done | club | att | teams | roster | pub
  clubs: null, data: {},  // 내가 만든 모임 목록 · 모임별 자세한 내용
  cid: null, nf: null, f: null, draft: [], made: null, T: null, pickT: null, pub: null,
  COLORS: ['#1f5fd0', '#0f8a5f', '#b45309', '#be185d', '#0e7490', '#4d7c0f'], SOLO: '#7048e8',
  NTH: ['첫째', '둘째', '셋째', '넷째'], WD: ['일', '월', '화', '수', '목', '금', '토'],
  // 날짜가 해마다 같은 공휴일 + 음력 공휴일(2027)
  HOL: { '01-01': '새해', '03-01': '삼일절', '05-05': '어린이날', '06-06': '현충일', '08-15': '광복절', '10-03': '개천절', '10-09': '한글날', '12-25': '성탄절',
    '2027-02-06': '설 연휴', '2027-02-07': '설날', '2027-02-08': '설 연휴', '2027-05-13': '부처님오신날', '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴' },
  BACK: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  NEXT: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
  CHECK: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',

  /* ── 날짜 ── */
  p2(n) { return String(n).padStart(2, '0'); },
  ymd(d) { return `${d.getFullYear()}-${this.p2(d.getMonth() + 1)}-${this.p2(d.getDate())}`; },
  dt(s) { return new Date(String(s) + 'T00:00:00'); },
  today() { return this.ymd(new Date()); },
  before(s, n) { const d = this.dt(s); d.setDate(d.getDate() - n); return this.ymd(d); },
  holiday(s) { return this.HOL[s] || this.HOL[s.slice(5)] || ''; },
  nthDate(y, m, nth, wd) { const f = new Date(y, m, 1).getDay(); return new Date(y, m, 1 + ((wd - f + 7) % 7) + 7 * (nth - 1)); },
  D(s) { return Group._date(s); },
  timeKo(t) { return t || ''; },

  /* ── 불러오기 ── */
  /** 서버에 모임 기능이 준비됐는지 (준비 전에는 '내 모임'을 숨기고, 준비되면 저절로 켜짐) */
  on() { return localStorage.getItem('bp_gc_on') === '1'; },
  _setOn(v) { try { if (v) localStorage.setItem('bp_gc_on', '1'); else localStorage.removeItem('bp_gc_on'); } catch (e) { } },
  async load() {
    if (!Group.signedIn()) {
      this.clubs = []; this.data = {};
      if (!this.on()) try { await Group.rpc('gc_public', { p_code: 'check', p_cm: null }, true); this._setOn(true); } catch (e) { if (e && e.status === 404) this._setOn(false); }
      return;
    }
    try {
      const cs = (await Group.rpc('gc_my', {})) || [];
      this._setOn(true); this.clubs = cs;
      const vs = await Promise.all(cs.map(c => Group.rpc('gc_view', { p_club: c.id }).catch(() => null)));
      const d = {}; vs.forEach(v => { if (v && v.ok) d[v.club.id] = v.club; }); this.data = d;
    } catch (e) { if (e && e.status === 404) this._setOn(false); if (!this.clubs) this.clubs = []; }
  },
  async loadOne(id) { try { const v = await Group.rpc('gc_view', { p_club: id }); if (v && v.ok) this.data[id] = v.club; } catch (e) { } },
  async loadHome() { await this.load(); if (Group.view === 'list' || Group.view === 'club') Group.render(); },
  club() { return this.data[this.cid] || null; },
  color(id) { if (!id) return this.SOLO; const i = (this.clubs || []).findIndex(c => c.id === id); return i < 0 ? this.SOLO : this.COLORS[i % this.COLORS.length]; },
  /** 달력·목록에 보일 라운딩: 내 단체 일정 + (올해 지난) 모임 라운딩 */
  rounds() {
    const L = Group.cachedList().map(x => ({ ...x })); const seen = new Set(L.map(x => x.code));
    const hid = Group._hidden();
    Object.values(this.data).forEach(c => (c.rounds || []).forEach(r => {
      if (!seen.has(r.code) && !hid[r.code]) L.push({ code: r.code, title: c.name, course_name: r.course_name, round_date: r.round_date, tee_off: r.tee_off, i_am_owner: true, club_id: c.id, cancelled: r.cancelled, sent: r.sent, past: true });
    }));
    L.forEach(x => { if (Group.isCancelled(x.code)) x.cancelled = true; });
    return L.filter(x => !this.flt || x.club_id === this.flt).sort((a, b) => (a.round_date + a.tee_off).localeCompare(b.round_date + b.tee_off));
  },
  callDate(x) { return x.i_am_owner && x.club_id && x.call_days && !x.cancelled ? this.before(x.round_date, x.call_days) : ''; },

  /* ── 할 일 (참석 확인 3주 전 · 골프장 연락일 · 못 오는 사람) ── */
  todos() {
    const t = this.today(); const out = [];
    Group.cachedList().filter(x => x.i_am_owner && x.club_id && !x.cancelled && !Group.isCancelled(x.code) && x.round_date >= t).forEach(x => {
      (x.swaps || []).slice(-1).forEach(s => out.push({ code: x.code, d: '', text: `${s.out}님이 못 와요${s.in ? ` · ${s.in}님이 들어왔어요` : ''}`, due: this.D(x.round_date) }));
      if (!x.sent && this.before(x.round_date, 21) <= t) out.push({ code: x.code, d: x.round_date, text: `${x.title} 참석 확인 보내기`, due: this.D(x.round_date) });
      else if (x.sent && x.cap && x.yes_count < x.cap && this.before(x.round_date, 7) <= t) out.push({ code: x.code, d: x.round_date, text: `${x.title} 빈자리 ${x.cap - x.yes_count}명 채우기`, due: this.D(x.round_date) });
      const cd = this.callDate(x);
      if (cd && !x.listed && this.before(cd, 2) <= t) out.push({ code: x.code, d: cd, text: `${x.title} 골프장에 연락하기`, due: `${this.D(cd)}까지` });
    });
    return out.slice(0, 4);
  },
  todoHTML() {
    const L = this.todos(); if (!L.length) return '';
    return `<div class="gc-todo"><b>모임 할 일 ${L.length}</b>${L.map(x => `<button onclick="Group.openCode(${U.jsq(x.code)})"><span>${U.esc(x.text)}</span><em>${U.esc(x.due)}</em></button>`).join('')}</div>`;
  },
  /** 폰 알림(울리지 않는 안내): 3주 전 참석 확인 · 골프장 연락일 — 아침 9시. Timeline.scheduleReminders 가 부름 */
  reminders(now) {
    if (!Group.signedIn()) return [];
    const out = []; const at = (ymd, i) => { const d = this.dt(ymd); d.setHours(9, i, 0, 0); return d.getTime(); };
    Group.cachedList().filter(x => x.i_am_owner && x.club_id && !x.cancelled && !Group.isCancelled(x.code)).slice(0, 8).forEach((x, i) => {
      if (!x.sent) out.push({ t: at(this.before(x.round_date, 21), i), title: `${x.title} 참석 확인을 보낼 때예요`, body: `${this.D(x.round_date)} ${x.course_name} · 단톡방에 링크만 보내면 돼요` });
      const cd = this.callDate(x);
      if (cd && !x.listed) out.push({ t: at(cd, 10 + i), title: `오늘 골프장에 연락하는 날이에요`, body: `${x.title} ${this.D(x.round_date)} ${x.course_name} · 인원과 명단을 알려 주세요` });
    });
    return out.filter(x => x.t > now);
  },

  /* ── 화면 뼈대 ── */
  head(t, back, right) { return `<div class="v2-pagehead"><button class="v2-iconbtn" style="margin-left:-10px;" onclick="${back}" aria-label="뒤로가기">${this.BACK}</button><h1 style="font-size:1.25rem; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${t}</h1>${right || ''}</div>`; },
  body(h) { return `<div class="v2-scroll"><div class="v2-body">${h}</div></div>`; },
  go(v) { this.v = v; Group.view = 'club'; Group.stopChat(); if (State.screen !== 'group') App.navigate('group'); else { Group.render(); const s = U.$('#screen-group .v2-scroll'); if (s) s.scrollTop = 0; } },
  home(tab) { if (tab) this.tab = tab; Group.openList(); },
  /** 폰 뒤로 버튼 · 화면 위 ‹ */
  back() {
    const v = this.v;
    if (v === 'form') return this.go('pick');
    if (v === 'dates') return this.go('form');
    if (v === 'att' || v === 'addm') return this.go('club');
    if (v === 'club') return this.home('club');
    if (v === 'new') return this.nf && this.nf.then ? this.go('pick') : this.home();
    if (['teams', 'roster', 'pub'].includes(v)) { Group.view = 'detail'; Group.render(); Group.load(); return; }
    this.home();
  },
  render(el) {
    const fn = { pick: 'rPick', new: 'rNew', addm: 'rAddm', form: 'rForm', dates: 'rDates', done: 'rDone', club: 'rClub', att: 'rAtt', teams: 'rTeams', roster: 'rRoster', pub: 'rPub' }[this.v];
    const s = el.querySelector('.v2-scroll'); const y = s && el.dataset.cv === this.v ? s.scrollTop : 0;
    el.innerHTML = this[fn]();
    el.dataset.cv = this.v; const n = el.querySelector('.v2-scroll'); if (n) n.scrollTop = y;
  },
  err(e, dflt) {
    const m = String((e && e.message) || e || '');
    const T = { name_exists: '같은 이름이 이미 있어요. ‘김프로2’처럼 구분해 주세요.', too_many: '더 만들 수 없어요. 안 쓰는 모임을 먼저 지워 주세요.', invalid_dates: '지난 날짜가 있어요. 날짜를 다시 확인해 주세요.', login_required: '로그인이 풀렸어요. 다시 로그인해 주세요.' };
    const k = Object.keys(T).find(x => m.includes(x));
    U.toast(k ? T[k] : (dflt || '저장하지 못했어요. 인터넷 연결을 확인해 주세요.'), 3200);
  },
  /** 저장 버튼 두 번 눌림 막기 */
  async run(fn, dflt) {
    if (this._busy) return null; this._busy = true;
    try { const r = await fn(); if (r && r.ok === false) throw new Error(r.error); return r || { ok: true }; }
    catch (e) { console.warn('club', e); this.err(e, dflt); return null; }
    finally { this._busy = false; }
  },

  /* ── 단체 일정 첫 화면: 달력 · 목록 · 내 모임 ── */
  renderHome(el) {
    const s = el.querySelector('.v2-scroll'); const y = s && el.dataset.cv === 'home-' + this.tab ? s.scrollTop : 0;
    const signed = Group.signedIn(); const on = this.on(); if (!on && this.tab === 'club') this.tab = 'cal';
    const tabs = `<div class="gc-tabs"${on ? '' : ' style="grid-template-columns:1fr 1fr"'}>${[['cal', '달력'], ['list', '목록'], ...(on ? [['club', '내 모임']] : [])].map(([k, t]) => `<button class="${this.tab === k ? 'on' : ''}" onclick="Club.setTab('${k}')">${t}</button>`).join('')}</div>`;
    const flt = (this.clubs || []).length > 1 && this.tab !== 'club' ? `<div class="gc-flt"><button class="${!this.flt ? 'on' : ''}" onclick="Club.setFlt(0)">전체</button>${this.clubs.map(c => `<button class="${this.flt === c.id ? 'on' : ''}" onclick="Club.setFlt(${c.id})"><i style="background:${this.color(c.id)}"></i>${U.esc(c.name)}</button>`).join('')}</div>` : '';
    el.innerHTML = this.head('단체 일정', "App.navigate('home')", `<button class="v2-link" style="padding:8px;" onclick="Club.start()">＋ 만들기</button>`)
      + this.body(tabs + (this.tab === 'club' ? '' : this.todoHTML()) + flt + (this.tab === 'cal' ? this.calHTML() : this.tab === 'list' ? this.listHTML() : this.clubsHTML())
        + (!signed ? `<p class="v2-hint" style="margin:0 4px;">단체 일정을 만들려면 로그인이 필요해요. 받은 링크로 참석하는 건 로그인 없이도 돼요.</p>` : ''));
    el.dataset.cv = 'home-' + this.tab; const n = el.querySelector('.v2-scroll'); if (n) n.scrollTop = y;
  },
  setTab(t) { this.tab = t; Group.render(); },
  setFlt(id) { this.flt = id; Group.render(); },
  start(ymd) {
    if (!Group.signedIn()) { U.toast('단체 일정을 만들려면 로그인해 주세요.'); App.navigate('login'); return; }
    this.startDate = ymd || ''; if (!this.on()) return this.once(); this.go('pick');
  },
  _badge(x) {
    if (x.cancelled) return '<span class="v2-pill red">취소됨</span>';
    if (!x.i_am_owner) return x.my_status === 'no' ? '<span class="v2-pill gray">불참</span>' : x.my_status === 'wait' ? '<span class="v2-pill amber">대기 중</span>' : '<span class="v2-pill green">참석</span>';
    if (x.round_date < this.today()) return '<span class="v2-pill gray">끝</span>';
    if (!x.club_id) return `<span class="v2-pill blue">참석 ${x.yes_count || 0}/${x.total || 0}</span>`;
    if (!x.sent) return '<span class="v2-pill gray">예정</span>';
    if (x.cap && x.yes_count < x.cap) return `<span class="v2-pill amber">${x.cap - x.yes_count}자리 부족</span>`;
    return `<span class="v2-pill green">${x.listed ? '준비 끝' : '다 찼어요'}</span>`;
  },
  card(x) {
    return `<button class="v2-card gc-card" onclick="Group.openCode(${U.jsq(x.code)})"><span class="gc-sp"><span style="min-width:0"><span class="gc-t">${this.D(x.round_date)} ${U.esc(x.tee_off)}</span><span class="gc-s">${U.esc(x.title)} · ${U.esc(x.course_name)}</span></span>${this._badge(x)}</span></button>`;
  },
  _ym() { if (!this.y) { const n = this.rounds().find(x => x.round_date >= this.today() && !x.cancelled); const d = n ? this.dt(n.round_date) : new Date(); this.y = d.getFullYear(); this.m = d.getMonth(); this.sel = n ? n.round_date : this.today(); } },
  move(n) { const d = new Date(this.y, this.m + n, 1); this.y = d.getFullYear(); this.m = d.getMonth(); this.sel = ''; Group.render(); },
  moveY(n) { this.y += n; Group.render(); },
  pickDay(s) { this.sel = s; Group.render(); },
  setYear(on) { this.yearView = on; Group.render(); },
  openMonth(m) { this.m = m; this.yearView = false; this.sel = ''; Group.render(); },
  calHTML() {
    this._ym(); const R = this.rounds(); const y = this.y, m = this.m;
    const seg = `<div class="v2-seg" style="width:112px;"><button class="${this.yearView ? '' : 'on'}" style="height:34px;font-size:0.875rem;" onclick="Club.setYear(false)">월</button><button class="${this.yearView ? 'on' : ''}" style="height:34px;font-size:0.875rem;" onclick="Club.setYear(true)">1년</button></div>`;
    const nav = (t, a, b, l1, l2) => `<div class="gc-sp" style="margin-bottom:8px;"><div style="display:flex;align-items:center;"><button class="v2-iconbtn" onclick="${a}" aria-label="${l1}">${this.BACK}</button><b class="gc-t" style="font-size:1.125rem;white-space:nowrap;">${t}</b><button class="v2-iconbtn" onclick="${b}" aria-label="${l2}">${this.NEXT}</button></div>${seg}</div>`;
    if (this.yearView) {
      return `<div class="v2-card" style="padding:12px;">${nav(`${y}년`, 'Club.moveY(-1)', 'Club.moveY(1)', '지난해', '다음 해')}
        <div class="gc-year">${Array.from({ length: 12 }, (_, k) => { const L = R.filter(x => x.round_date.startsWith(`${y}-${this.p2(k + 1)}`));
          return `<button onclick="Club.openMonth(${k})">${k + 1}월${L.slice(0, 3).map(x => `<b class="${x.cancelled ? 'off' : ''}"><i style="background:${this.color(x.club_id)}"></i>${this.dt(x.round_date).getDate()}일</b>`).join('')}${L.length > 3 ? `<span>외 ${L.length - 3}번</span>` : ''}</button>`; }).join('')}</div></div>`;
    }
    const first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate(), t = this.today();
    const calls = {}; R.forEach(x => { const c = this.callDate(x); if (c) (calls[c] = calls[c] || []).push(x); });
    let cells = this.WD.map((w, i) => `<div class="wd ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</div>`).join('') + '<div></div>'.repeat(first);
    for (let d = 1; d <= n; d++) {
      const s = `${y}-${this.p2(m + 1)}-${this.p2(d)}`, w = (first + d - 1) % 7, L = R.filter(x => x.round_date === s);
      const tag = L.length ? `<u class="${L[0].cancelled ? 'off' : ''}" style="background:${this.color(L[0].club_id)}">${L.length > 1 ? `${L.length}개` : U.esc(String(L[0].title).slice(0, 4))}</u>` : calls[s] ? '<u class="call">연락</u>' : '';
      cells += `<button class="${w === 0 || this.holiday(s) ? 'sun' : w === 6 ? 'sat' : ''}${s === t ? ' today' : ''}${s === this.sel ? ' sel' : ''}" onclick="Club.pickDay('${s}')" aria-label="${m + 1}월 ${d}일${L.length ? ' ' + U.esc(L[0].title) : ''}"><span>${d}</span>${tag}</button>`;
    }
    const hasCall = R.some(x => this.callDate(x));
    let area = '';
    if (this.sel) {
      const L = R.filter(x => x.round_date === this.sel), C = calls[this.sel] || [];
      area = L.map(x => this.card(x)).join('') + C.map(x => `<button class="v2-card gc-card" onclick="Group.openCode(${U.jsq(x.code)})"><span class="gc-t">${this.D(this.sel)} 골프장에 연락하는 날</span><span class="gc-s">${U.esc(x.title)} ${this.D(x.round_date)} 라운딩 인원과 명단을 알려요</span></button>`).join('');
      if (!area) area = `<div class="v2-card"><div class="gc-sp"><div><span class="gc-t">${this.D(this.sel)}</span><span class="gc-s">${this.holiday(this.sel) ? this.holiday(this.sel) + ' · ' : ''}단체 일정이 없는 날이에요</span></div>${this.sel >= t ? `<button class="gc-mini" onclick="Club.start('${this.sel}')">이 날로 만들기</button>` : ''}</div></div>`;
    }
    const invite = this.clubs && !this.clubs.length && Group.signedIn() ? this._inviteHTML() : '';
    return `${R.length ? '' : invite}<div class="v2-card" style="padding:12px 10px 14px;">${nav(`${y}년 ${m + 1}월`, 'Club.move(-1)', 'Club.move(1)', '이전 달', '다음 달')}<div class="gc-cal">${cells}</div>
      ${hasCall ? '<div class="gc-leg"><span><i style="background:#1f5fd0"></i>라운딩</span><span><i style="box-shadow:inset 0 0 0 1.5px #f59e0b"></i>골프장에 연락하는 날</span></div>' : ''}</div>${area}${R.length ? invite : ''}`;
  },
  _inviteHTML() {
    if (!this.on()) return '';
    return `<div class="v2-card"><span class="gc-t">운영하는 모임이 있나요?</span><span class="gc-s" style="margin-bottom:14px;">모임을 만들면 매달 하는 연단체 일정을 1년 치 한 번에 넣고, 참석 확인과 조편성까지 한곳에서 해요</span><button class="v2-btn-navy" onclick="Club.startNew()">모임 만들기</button></div>`;
  },
  listHTML() {
    const t = this.today(); const R = this.rounds(), up = R.filter(x => x.round_date >= t), old = R.filter(x => x.round_date < t).reverse();
    const del = x => x.i_am_owner && x.club_id ? '' : `<button class="v2-link" style="color:#dc2626;padding:4px 6px 0;font-size:0.875rem;" onclick="Group.removeMine(${U.jsq(x.code)})">내 목록에서 빼기</button>`;
    if (!R.length) return `<div class="v2-card"><div class="v2-h2" style="margin-bottom:8px;">아직 단체 일정이 없어요</div><p class="v2-hint" style="margin:0;">단톡방에서 받은 링크를 열거나, 위의 [＋ 만들기]로 만들면 여기에 나와요</p></div>${Group.signedIn() && this.clubs && !this.clubs.length ? this._inviteHTML() : ''}`;
    return up.map(x => `<div>${this.card(x)}${del(x)}</div>`).join('') + (old.length ? `<div class="v2-sec-title">지난 일정</div>${old.slice(0, 20).map(x => this.card(x)).join('')}` : '');
  },
  clubsHTML() {
    if (!Group.signedIn()) return `<div class="v2-card"><span class="gc-t">내가 운영하는 모임</span><span class="gc-s" style="margin-bottom:14px;">로그인하면 모임을 만들고 연단체를 관리할 수 있어요</span><button class="v2-btn-navy" onclick="App.navigate('login')">로그인하기</button></div>`;
    if (!this.clubs) return '<p class="v2-hint" style="text-align:center;padding:30px 0;">불러오는 중…</p>';
    if (!this.clubs.length) return this._inviteHTML();
    const t = this.today();
    return this.clubs.map(c => { const d = this.data[c.id]; const nx = Group.cachedList().find(x => x.club_id === c.id && x.round_date >= t && !x.cancelled);
      return `<button class="v2-card gc-card" onclick="Club.open(${c.id})"><span class="gc-sp"><span><span class="gc-t" style="font-size:1.1875rem;"><i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${this.color(c.id)};margin-right:8px;"></i>${U.esc(c.name)}</span><span class="gc-s">회원 ${d ? d.members.length : c.members}명 · 연단체 ${d ? d.series.length : c.series}개</span></span><span class="v2-link">열기</span></span>${nx ? `<span class="gc-s" style="margin-top:12px;padding-top:12px;border-top:1px solid #eef2f6;display:flex;justify-content:space-between;align-items:center;gap:8px;"><span><b style="color:var(--v2-ink)">${this.D(nx.round_date)}</b> ${U.esc(nx.course_name)}</span>${this._badge(nx)}</span>` : ''}</button>`; }).join('')
      + '<button class="v2-btn-line" onclick="Club.startNew()">＋ 새 모임 만들기</button>';
  },

  /* ── 만들기: 한 번만 / 매달 ── */
  rPick() {
    const note = typeof Billing !== 'undefined' && Billing.promoActive && Billing.promoActive() && !State.isPro ? `<p class="v2-hint" style="margin:0 4px;">출시 기념으로 ${Billing.promoDated() ? Billing.promoLabel() + '까지' : '지금은'} 모두 무료예요. 링크를 받은 참석자도 무료예요.</p>` : '';
    return this.head('단체 일정 만들기', 'Club.back()') + this.body(`
      <button class="v2-card gc-card" onclick="Club.once()"><span class="gc-sp"><span><span class="gc-t">한 번만 하는 라운딩</span><span class="gc-s">${this.startDate ? this.D(this.startDate) + ' 하루만 만들어요' : '날짜 하루만 정해요'}</span></span>${this.NEXT}</span></button>
      <button class="v2-card gc-card" style="border:2px solid var(--v2-navy);" onclick="Club.startSeries()"><span class="gc-sp"><span><span class="gc-t">매달 하는 연단체</span><span class="gc-s">한 번만 넣으면 1년 일정이 모두 만들어져요</span></span>${this.NEXT}</span></button>${note}`);
  },
  once() { const d = this.startDate; Group.startCreate(); if (Group.view === 'create' && d && Group.form) { Group.form.date = d; Group.render(); } },
  startNew(then) {
    if (!Group.signedIn()) { U.toast('모임을 만들려면 로그인해 주세요.'); App.navigate('login'); return; }
    this.nf = { name: '', me: localStorage.getItem('bp_user_name') || '', list: [], then: then || '' }; this.go('new');
  },

  /* ── 모임 만들기 · 회원 명단 ── */
  _adder() {
    const L = this.nf.list; const un = L.filter(m => m.unsure).length;
    return `<div class="v2-card"><div class="gc-sp"><span class="gc-t">회원 명단${L.length ? ` ${L.length}명` : ''}</span>${L.length ? '<button class="v2-link" onclick="Club.clearList()">모두 지우기</button>' : ''}</div>
      <span class="gc-s" style="margin-bottom:12px;">한 번만 넣으면 매달 그대로 써요. 전화번호는 나에게만 보여요</span>
      <div class="gc-f2"><button class="v2-btn-line" onclick="Club.photo('list')">사진으로 넣기</button><button class="v2-btn-line" onclick="Club.paste('list')">붙여넣기</button></div>
      <input type="file" id="gc-file" accept="image/*" hidden onchange="Club.onPhoto(this)">
      ${this.nf.loading ? '<p class="v2-hint" style="text-align:center;padding:14px 0;">사진을 읽고 있어요… (10초쯤)</p>' : ''}
      ${un ? `<p class="v2-hint warn">노란 칸 ${un}명은 글씨가 확실하지 않아요. 맞는지 봐 주세요</p>` : ''}
      <div style="margin-top:10px;">${L.map((m, i) => `<div class="gc-row"><input id="gc-n${i}" class="${m.unsure ? 'unsure' : ''}" maxlength="20" value="${U.esc(m.name)}" placeholder="이름" aria-label="${i + 1}번 이름"><input id="gc-p${i}" type="tel" inputmode="tel" maxlength="13" value="${U.esc(m.phone || '')}" placeholder="전화번호 (선택)" aria-label="${i + 1}번 전화번호"><button onclick="Club.delRow(${i})" aria-label="${U.esc(m.name || i + 1)} 빼기">✕</button></div>`).join('')}</div>
      <button class="gt-add" style="width:100%;margin-top:8px;" onclick="Club.addRow()">＋ 한 명씩 넣기</button></div>`;
  },
  _read() {
    const v = id => { const x = U.$('#' + id); return x ? x.value : null; }; const n = this.nf; if (!n) return;
    if (v('gc-name') !== null) n.name = v('gc-name'); if (v('gc-me') !== null) n.me = v('gc-me');
    n.list.forEach((m, i) => { const a = v('gc-n' + i); if (a !== null) { if (a !== m.name) m.unsure = false; m.name = a; } const p = v('gc-p' + i); if (p !== null) m.phone = p; });
  },
  addRow() { this._read(); this.nf.list.push({ name: '', phone: '' }); Group.render(); const x = U.$('#gc-n' + (this.nf.list.length - 1)); if (x) x.focus(); },
  delRow(i) { this._read(); this.nf.list.splice(i, 1); Group.render(); },
  async clearList() { if (!(await App.ask('명단을 모두 지울까요?', '', { ok: '모두 지우기' }))) return; this.nf.list = []; Group.render(); },
  _merge(list) {
    this._read(); const L = this.nf.list.filter(m => m.name.trim()); const seen = new Set(L.map(m => m.name.trim())); let n = 0;
    const own = (this.v === 'addm' && this.club() ? this.club().members.map(m => m.name) : [this.nf.me.trim()]);
    own.forEach(x => seen.add(x));
    list.forEach(m => { const nm = String(m.name || '').trim(); if (!nm || seen.has(nm) || L.length >= 99) return; seen.add(nm); L.push({ name: nm, phone: m.phone || '', unsure: !!m.unsure }); n++; });
    this.nf.list = L; Group.render();
    U.toast(n ? `${n}명을 찾았어요. 이름을 확인해 주세요` : '새로 넣을 이름을 찾지 못했어요');
  },
  rNew() {
    return this.head('모임 만들기', 'Club.back()') + this.body(`
      <div class="v2-card" style="display:grid;gap:8px;"><label class="gc-fd">모임 이름<input id="gc-name" maxlength="20" placeholder="예) 토요회" value="${U.esc(this.nf.name)}"></label><label class="gc-fd">내 이름<input id="gc-me" maxlength="20" placeholder="회원들이 알아볼 이름" value="${U.esc(this.nf.me)}"></label></div>
      ${this._adder()}<div class="gc-foot"><button class="v2-btn-navy" onclick="Club.saveNew()">모임 만들기</button></div>`);
  },
  _checked() {
    this._read(); const L = this.nf.list.map(m => ({ name: m.name.replace(/\s+/g, ' ').trim(), phone: String(m.phone || '').replace(/[^0-9]/g, '') })).filter(m => m.name);
    const bad = L.find(m => m.phone && !/^0\d{8,10}$/.test(m.phone)); if (bad) { U.toast(`${bad.name}님 전화번호를 다시 확인해 주세요`); return null; }
    const nm = L.map(m => m.name), dup = nm.find((x, i) => nm.indexOf(x) !== i); if (dup) { U.toast(`'${dup}' 이름이 두 번 있어요. '${dup}2'처럼 구분해 주세요`, 3200); return null; }
    return L;
  },
  async saveNew() {
    const L = this._checked(); if (!L) return; const n = this.nf; n.name = n.name.trim(); n.me = n.me.trim();
    if (!n.name) { U.toast('모임 이름을 적어 주세요'); const x = U.$('#gc-name'); if (x) x.focus(); return; }
    if (!n.me) { U.toast('내 이름을 적어 주세요'); const x = U.$('#gc-me'); if (x) x.focus(); return; }
    if ((this.clubs || []).some(c => c.name === n.name)) { U.toast('같은 이름의 모임이 이미 있어요'); return; }
    if (!L.length && !(await App.ask('회원 없이 만들까요?', '회원은 나중에 모임 화면에서 넣을 수 있어요.', { ok: '이대로 만들기' }))) return;
    const r = await this.run(() => Group.rpc('gc_create', { p_name: n.name, p_owner_name: n.me, p_members: L.filter(m => m.name !== n.me) }), '모임을 만들지 못했어요. 잠시 후 다시 해 주세요.');
    if (!r || !r.id) return;
    localStorage.setItem('bp_user_name', localStorage.getItem('bp_user_name') || n.me);
    await this.load(); this.cid = r.id; const nm = n.name; this.nf = null;
    this.startSeries(r.id); U.toast(`‘${nm}’을(를) 만들었어요. 이제 연단체를 등록해요`, 3000);
  },
  addMembers() { this.nf = { list: [] }; this.go('addm'); },
  rAddm() { return this.head('회원 추가', 'Club.back()') + this.body(this._adder() + '<div class="gc-foot"><button class="v2-btn-navy" onclick="Club.saveAdd()">추가하기</button></div>'); },
  async saveAdd() {
    const L = this._checked(); if (!L) return; if (!L.length) { U.toast('추가할 이름을 적어 주세요'); return; }
    const r = await this.run(() => Group.rpc('gc_add_members', { p_club: this.cid, p_members: L })); if (!r) return;
    await this.loadOne(this.cid); this.nf = null; this.go('club'); U.toast(r.added ? `${r.added}명을 추가했어요` : '이미 있는 회원이에요');
  },

  /* ── 사진 · 붙여넣기 (명단 / 골프장 안내문) ── */
  paste(kind) {
    if (kind === 'list') this._read(); else this._readF();
    App.showModal(kind === 'list' ? '회원 명단 붙여넣기' : '골프장 안내문 붙여넣기', `<div class="gc-sheet"><p class="v2-hint">${kind === 'list' ? '카톡·메모·엑셀에 있는 이름을 그대로 붙여 주세요' : '골프장에서 받은 글을 그대로 붙이면 골프장·날짜·팀 수를 찾아 채워요'}</p>
      <textarea id="gc-text" class="gp-input" rows="7" style="height:auto;" placeholder="${kind === 'list' ? '예)&#10;이버디 010-1234-5678&#10;박이글, 최파, 정보기' : '예)&#10;2027년 연단체 안내&#10;버디힐스CC 매월 둘째 토요일&#10;3월~11월 / 07:00 / 4팀'}"></textarea>
      <button class="v2-btn-navy" onclick="Club.applyPaste('${kind}')">읽어서 채우기</button></div>`);
    setTimeout(() => { const x = U.$('#gc-text'); if (x) x.focus(); }, 200);
  },
  applyPaste(kind) {
    const x = U.$('#gc-text'); const text = x ? x.value : ''; if (!text.trim()) { U.toast('글을 붙여 주세요'); return; }
    App.closeModal();
    if (kind === 'list') { const T = Group.parseLineup.call(Object.assign(Object.create(Group), { MAX_TEAMS: 30 }), text); this._merge(T.flatMap(t => t.members)); return; }
    this._fill(this.parseNotice(text));
  },
  /** 골프장 안내문 글 → { course, nth, wd, from, to, tee, teams } (못 찾은 칸은 비움) */
  parseNotice(text) {
    const s = String(text || '').replace(/[~∼〜–—]/g, '~'); const o = {}; let m;
    try { o.course = Group.parseLineup(s).courseHint || ''; } catch (e) { o.course = ''; }
    if (!o.course) { m = /([가-힣A-Za-z0-9]{2,}\s?(?:CC|GC|cc|gc|컨트리클럽|골프클럽))/.exec(s); if (m) o.course = m[1].trim(); }
    m = /(첫|둘|셋|넷|1|2|3|4)\s*(?:번)?\s*(?:째|주|주차|째주|번째)\s*(?:주)?\s*([일월화수목금토])(?:요일|\b|[^가-힣]|$)/.exec(s);
    if (m) { o.nth = { 첫: 1, 둘: 2, 셋: 3, 넷: 4 }[m[1]] || +m[1]; o.wd = this.WD.indexOf(m[2]); }
    else { m = /([일월화수목금토])요일/.exec(s); if (m) o.wd = this.WD.indexOf(m[1]); }
    m = /(1[0-2]|0?[1-9])\s*월?\s*(?:~|부터)\s*(1[0-2]|0?[1-9])\s*월/.exec(s); if (m) { o.from = +m[1]; o.to = +m[2]; }
    m = /(오전|오후)?\s*([01]?\d|2[0-3])\s*(?::\s*([0-5]\d)|시(?:\s*([0-5]\d)\s*분|\s*(반))?)/.exec(s.replace(/\d+\s*시간/g, ' '));
    if (m) { let h = +m[2]; if (m[1] === '오후' && h < 12) h += 12; o.tee = `${this.p2(h)}:${m[3] || m[4] || (m[5] ? '30' : '00')}`; }
    m = /(\d{1,2})\s*(?:개\s*)?(?:팀|조)/.exec(s); if (m && +m[1] >= 1 && +m[1] <= 10) o.teams = +m[1];
    return o;
  },
  _fill(o) {
    const f = this.f; const done = [];
    if (o.course) { f.hint = String(o.course).slice(0, 40); f.course = null; done.push('골프장'); }
    if (o.nth >= 1 && o.nth <= 4) f.nth = o.nth; if (o.wd >= 0 && o.wd <= 6) { f.wd = o.wd; done.push('요일'); }
    if (o.from && o.to) { const M = this.months(); const a = M.find(x => +x.slice(5) === o.from); if (a) { f.from = a; const b = M.find(x => x >= a && +x.slice(5) === o.to); if (b) f.to = b; done.push('기간'); } }
    if (/^\d{2}:\d{2}$/.test(o.tee || '')) { f.tee = o.tee; done.push('첫 티업'); } if (o.teams >= 1 && o.teams <= 10) { f.teams = o.teams; done.push('팀 수'); }
    Group.render(); U.toast(done.length ? `${done.join(' · ')}을(를) 채웠어요. 맞는지 확인해 주세요` : '채울 내용을 찾지 못했어요. 아래 칸에 직접 넣어 주세요', 3400);
  },
  photo(kind) { if (kind === 'list') this._read(); else this._readF(); this._pk = kind; const x = U.$('#gc-file'); if (x) { x.value = ''; x.click(); } },
  async onPhoto(input) {
    const file = input && input.files && input.files[0]; if (!file) return; const kind = this._pk, v = this.v;
    let img; try { img = await Group._shrinkImage(file, 1600); } catch (e) { U.toast('사진을 열지 못했어요. 다른 사진으로 해 주세요.'); return; }
    const box = kind === 'list' ? this.nf : this.f; if (kind === 'list') this._read(); else this._readF();
    box.loading = true; Group.render();
    try {
      const { url, key } = Cloud.cfg(); const token = await Cloud._freshToken();
      const r = await fetch(`${url}/functions/v1/group-import`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ image: img.split(',')[1], mime: 'image/jpeg', kind: kind === 'list' ? 'lineup' : 'notice' }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.message || '');
      box.loading = false; if (this.v !== v || Group.view !== 'club') return;
      if (kind === 'list') this._merge((d.teams || []).flatMap(t => t.members || [])); else { this._readF(); this._fill(d.notice || {}); }
    } catch (e) { box.loading = false; if (Group.view === 'club') { if (kind === 'list') this._read(); else this._readF(); Group.render(); } U.toast(/[가-힣]/.test(e.message || '') ? e.message : '사진을 읽지 못했어요. 붙여넣기나 직접 입력을 써 주세요.', 3200); }
  },

  /* ── 연단체 등록 ── */
  months() { const d = new Date(); return Array.from({ length: 17 }, (_, i) => { const x = new Date(d.getFullYear(), d.getMonth() + i, 1); return `${x.getFullYear()}-${this.p2(x.getMonth() + 1)}`; }); },
  startSeries(id) {
    if (!(this.clubs || []).length) return this.startNew('form');
    this.cid = id || (this.clubs.some(c => c.id === this.cid) ? this.cid : this.clubs[0].id);
    const M = this.months(); const now = new Date(); let y = now.getFullYear(); if (now.getMonth() >= 9) y++;   // 10월부터는 내년 시즌이 기본
    let from = `${y}-03`, to = `${y}-11`; if (!M.includes(from)) from = M[0]; if (!M.includes(to) || to < from) to = M[Math.min(M.length - 1, 8)];
    const sd = this.startDate ? this.dt(this.startDate) : null; const n = sd ? Math.ceil(sd.getDate() / 7) : 0;
    this.f = { course: null, hint: '', nth: n >= 1 && n <= 4 ? n : 2, wd: sd ? sd.getDay() : 6, from, to, tee: '07:00', teams: 4, call: 5 };
    this.go('form');
  },
  _readF() { const f = this.f; if (!f) return; const v = id => { const x = U.$('#gc-f-' + id); return x ? x.value : null; }; if (v('club')) this.cid = +v('club'); ['nth', 'wd', 'teams', 'call'].forEach(k => { if (v(k) !== null) f[k] = +v(k); }); ['from', 'to', 'tee'].forEach(k => { if (v(k) !== null) f[k] = v(k); }); },
  onF() { this._readF(); if (this.f.to < this.f.from) this.f.to = this.f.from; Group.render(); },
  rForm() {
    const f = this.f, c = this.club(), M = this.months(); const mt = x => `${x.slice(0, 4)}년 ${+x.slice(5)}월`;
    const sel = (l, k, L, v) => `<label class="gc-fd">${l}<select id="gc-f-${k}" onchange="Club.onF()">${L.map(([a, t]) => `<option value="${a}"${String(a) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
    return this.head('연단체 등록', 'Club.back()') + this.body(`
      <div class="v2-card" style="background:var(--v2-blue-bg);border-color:#c5dcfb;"><span class="gc-t" style="margin-bottom:10px;">골프장 안내문이 있나요?</span><div class="gc-f2"><button class="v2-btn-line" onclick="Club.photo('notice')">사진으로 채우기</button><button class="v2-btn-line" onclick="Club.paste('notice')">글 붙여넣기</button></div><input type="file" id="gc-file" accept="image/*" hidden onchange="Club.onPhoto(this)">${f.loading ? '<p class="v2-hint" style="text-align:center;">사진을 읽고 있어요… (10초쯤)</p>' : ''}</div>
      <div class="v2-card" style="display:grid;gap:8px;"><span class="gc-t">어느 모임, 어느 골프장인가요?</span>${sel('모임', 'club', this.clubs.map(x => [x.id, U.esc(x.name)]), this.cid)}
        <button class="gc-fd" onclick="Club.pickCourse()">골프장<b class="${f.course ? '' : 'ph'}">${f.course ? U.esc(f.course.name) : f.hint ? `${U.esc(f.hint)} · 눌러서 찾기` : '골프장 검색하기'}</b></button></div>
      <div class="v2-card" style="display:grid;gap:8px;"><span class="gc-t">언제, 몇 팀인가요?</span><div class="gc-f2">${sel('매달', 'nth', this.NTH.map((t, i) => [i + 1, t + ' 주']), f.nth)}${sel('요일', 'wd', this.WD.map((t, i) => [i, t + '요일']), f.wd)}${sel('시작', 'from', M.map(x => [x, mt(x)]), f.from)}${sel('끝', 'to', M.filter(x => x >= f.from).map(x => [x, mt(x)]), f.to)}<label class="gc-fd">첫 티업<input id="gc-f-tee" type="time" value="${U.esc(f.tee)}"></label>${sel('팀 수', 'teams', Array.from({ length: 10 }, (_, i) => [i + 1, `${i + 1}팀 (${(i + 1) * 4}명)`]), f.teams)}</div></div>
      <div class="v2-card">${sel('골프장에 연락할 날 알림', 'call', [[0, '알림 안 받기'], ...[3, 5, 7, 10, 14].map(x => [x, `라운딩 ${x}일 전`])], f.call)}</div>
      ${c ? `<div class="v2-card"><div class="gc-sp"><span class="gc-t">함께할 회원</span><span class="gc-s" style="margin:0;">${U.esc(c.name)} ${c.members.length}명</span></div></div>` : ''}
      <div class="gc-foot"><button class="v2-btn-navy" onclick="Club.toDates()">날짜 확인하기</button></div>`);
  },
  pickCourse() {
    this._readF(); const h = this.f.hint;
    App.openAddressSearch('골프장 검색', p => { this.f.course = { name: p.name || p.place_name, lat: parseFloat(p.lat), lng: parseFloat(p.lng), addr: p.address || p.address_name || '' }; this.f.hint = ''; Group.render(); });
    if (h) setTimeout(() => { const i = U.$('#addr-search-input'); if (i && !i.value) { i.value = h; try { window._searchAddress(); } catch (e) { } } }, 80);
  },
  toDates() {
    this._readF(); const f = this.f;
    if (!f.course) { U.toast('골프장을 골라 주세요'); return this.pickCourse(); }
    if (!/^\d{2}:\d{2}$/.test(f.tee || '')) { U.toast('첫 티업 시간을 넣어 주세요'); return; }
    const t = this.today(), out = []; let [y, m] = f.from.split('-').map(Number);
    while (`${y}-${this.p2(m)}` <= f.to) { const s = this.ymd(this.nthDate(y, m - 1, f.nth, f.wd)); if (s >= t) out.push({ date: s, on: true }); if (++m > 12) { m = 1; y++; } }
    if (!out.length) { U.toast('이 기간에는 남은 날짜가 없어요. 기간을 바꿔 주세요'); return; }
    this.draft = out; this.go('dates');
  },
  rDates() {
    const n = this.draft.filter(d => d.on).length; const busy = new Map(Group.cachedList().filter(x => !x.cancelled).map(x => [x.round_date, x.title]));
    return this.head('날짜 확인', 'Club.back()') + this.body(`<p class="v2-hint" style="margin:0 4px;">쉬는 달은 체크를 빼고, 다른 날에 하는 달은 날짜를 바꿔 주세요</p>
      <div class="v2-card" style="padding:6px 14px;">${this.draft.map((d, i) => { const w = this.holiday(d.date) || (busy.has(d.date) ? `${busy.get(d.date)}와 겹쳐요` : ''); return `<div class="gc-ck${d.on ? '' : ' off'}"><button class="${d.on ? 'on' : ''}" onclick="Club.chk(${i})" aria-label="${this.D(d.date)} 넣기" aria-pressed="${d.on}">${this.CHECK}</button><span><b>${this.D(d.date)}</b>${w ? `<em>${U.esc(w)}</em>` : ''}</span><button class="gc-mini" onclick="Club.openDay(${i})">날짜 바꾸기</button></div>`; }).join('')}</div>
      <div class="gc-foot"><button class="v2-btn-navy" ${n ? '' : 'disabled style="opacity:.45"'} onclick="Club.saveSeries()">${n}번 모두 등록하기</button></div>`);
  },
  chk(i) { this.draft[i].on = !this.draft[i].on; Group.render(); },
  /** 그 달의 달력에서 하루 고르기 (연단체 날짜 확인 · 이번 달만 바꾸기에서 같이 씀) */
  dayGrid(ymd, fn) {
    const d = this.dt(ymd), y = d.getFullYear(), m = d.getMonth(), f = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate(), t = this.today();
    return `<div class="gc-mcal">${this.WD.map((w, i) => `<span class="wd ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</span>`).join('')}${'<span></span>'.repeat(f)}${Array.from({ length: n }, (_, k) => { const s = `${y}-${this.p2(m + 1)}-${this.p2(k + 1)}`, w = (f + k) % 7; return `<button class="${w === 0 || this.holiday(s) ? 'sun' : w === 6 ? 'sat' : ''}${s === ymd ? ' on' : ''}" ${s < t ? 'disabled' : ''} onclick="${fn}('${s}')">${k + 1}</button>`; }).join('')}</div>`;
  },
  openDay(i) { this._di = i; App.showModal(`${this.dt(this.draft[i].date).getMonth() + 1}월은 며칠에 하나요?`, this.dayGrid(this.draft[i].date, 'Club.setDay')); },
  setDay(s) { this.draft[this._di] = { date: s, on: true }; App.closeModal(); Group.render(); },
  async saveSeries() {
    const f = this.f, L = this.draft.filter(d => d.on).map(d => d.date).sort(); if (!L.length) return;
    const r = await this.run(() => Group.rpc('gc_add_series', { p_club: this.cid, p_course: f.course, p_dates: L, p_tee: f.tee, p_teams: f.teams, p_call_days: f.call, p_nth: f.nth, p_wd: f.wd }), '등록하지 못했어요. 잠시 후 다시 해 주세요.');
    if (!r || !r.code) return;
    this.made = { n: r.rounds, code: r.code, date: L[0], course: f.course.name, call: f.call, name: (this.club() || {}).name || '' };
    const d = this.dt(L[0]); this.y = d.getFullYear(); this.m = d.getMonth(); this.sel = L[0]; this.yearView = false; this.tab = 'cal'; this.flt = 0; this.startDate = '';
    this.go('done'); this.refresh();
  },
  async refresh() { await Promise.all([Group.refreshListQuiet(), this.load()]); this.syncNotices(); },
  /** 폰 알림 다시 맞추기 */
  syncNotices() { try { if (window.NativeApp && typeof Timeline !== 'undefined') Timeline.scheduleReminders(); } catch (e) { } },
  rDone() {
    const d = this.made || {};
    const st = (t, p) => `<div class="gc-st"><i></i><div><b>${t}</b><p>${p}</p></div></div>`;
    return this.head('등록 완료', 'Club.home()') + this.body(`<div class="gc-ok"><i><svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></i><h2>1년 일정을 만들었어요</h2><p class="v2-hint" style="margin:0;">${U.esc(d.name)} · ${U.esc(d.course)} · ${d.n}번</p></div>
      <div class="v2-card"><span class="gc-t" style="margin-bottom:4px;">매달 할 일은 이것뿐이에요</span>${st('3주 전', '참석 확인을 단톡방에 보내요')}${st(d.call ? d.call + '일 전' : '라운딩 전', '조편성하고 골프장에 명단을 보내요')}</div>
      <button class="v2-btn-navy" onclick="Group.openCode(${U.jsq(d.code)})">${this.D(d.date)} 라운딩 준비하기</button><button class="v2-btn-line" onclick="Club.home('cal')">단체 달력 보기</button>`);
  },

  /* ── 모임 화면 (만든 사람) ── */
  open(id) { this.cid = id; this.go('club'); this.loadOne(id).then(() => { if (Group.view === 'club' && this.v === 'club') Group.render(); }); },
  rClub() {
    const c = this.club(); if (!c) return this.head('내 모임', 'Club.back()') + this.body('<p class="v2-hint" style="text-align:center;padding:30px 0;">불러오는 중…</p>');
    const t = this.today(), nx = Group.cachedList().find(x => x.club_id === c.id && x.round_date >= t && !x.cancelled);
    return this.head(U.esc(c.name), 'Club.back()', '<button class="v2-link" style="padding:8px;" onclick="Club.openRename()">이름 바꾸기</button>') + this.body(`
      ${nx ? `<div class="v2-sec-title" style="margin-top:0;">다음 라운딩</div>${this.card(nx)}` : ''}
      <div class="v2-sec-title">연단체</div>${c.series.map(s => `<div class="v2-card"><div class="gc-sp"><div><span class="gc-t">${U.esc(s.course.name)}</span><span class="gc-s">${s.nth ? `매달 ${this.NTH[s.nth - 1]} 주 ${this.WD[s.wd]}요일 · ` : ''}${U.esc(s.tee)} · ${s.teams}팀 · ${s.rounds}번</span></div><button class="v2-link" style="color:#dc2626;" onclick="Club.delSeries(${s.id})">지우기</button></div></div>`).join('')}
      <button class="v2-btn-line" onclick="Club.startSeries(${c.id})">＋ 연단체 등록</button>
      <button class="v2-btn-line" onclick="Club.go('att')">출석 · 연회비 보기</button>
      <div class="v2-card"><div class="gc-sp" style="margin-bottom:12px;"><span class="gc-t">회원 ${c.members.length}명</span><button class="v2-link" onclick="Club.addMembers()">＋ 회원 추가</button></div><div class="gc-chips">${c.members.map(m => `<button class="gc-chip" onclick="Club.openMember(${m.id})">${U.esc(m.name)}${m.is_owner ? ' · 나' : ''}</button>`).join('')}</div><p class="v2-hint">이름을 누르면 이름과 전화번호를 고칠 수 있어요</p></div>
      <button class="gc-del" onclick="Club.del()">이 모임 지우기</button>`);
  },
  openRename() { App.showModal('모임 이름 바꾸기', `<div class="gc-sheet"><label class="gc-fd">모임 이름<input id="gc-rn" maxlength="20" value="${U.esc((this.club() || {}).name || '')}"></label><button class="v2-btn-navy" onclick="Club.rename()">저장</button></div>`); },
  async rename() { const v = (U.$('#gc-rn') || {}).value || ''; if (!v.trim()) return; const r = await this.run(() => Group.rpc('gc_rename', { p_club: this.cid, p_name: v })); if (!r) return; App.closeModal(); await this.refresh(); Group.render(); },
  async del() {
    const c = this.club(); if (!c) return;
    if (!(await App.ask(`${c.name} 모임을 지울까요?`, '회원 명단과 연단체가 지워져요. 이미 보낸 라운딩은 회원 앱에 <b>취소됨</b>으로 보여요. 되돌릴 수 없어요.', { ok: '모임 지우기' }))) return;
    if (!(await this.run(() => Group.rpc('gc_delete', { p_club: c.id }), '지우지 못했어요. 잠시 후 다시 해 주세요.'))) return;
    this.cid = null; this.flt = 0; this.sel = ''; await this.refresh(); this.home('club'); U.toast('모임을 지웠어요');
  },
  async delSeries(id) {
    const c = this.club(), s = c && c.series.find(x => x.id === id); if (!s) return;
    if (!(await App.ask(`${s.course.name} 연단체를 지울까요?`, '앞으로 남은 라운딩이 모두 지워져요. 이미 보낸 라운딩은 회원 앱에 <b>취소됨</b>으로 보여요.', { ok: '연단체 지우기' }))) return;
    if (!(await this.run(() => Group.rpc('gc_delete_series', { p_club: c.id, p_series: id }), '지우지 못했어요. 잠시 후 다시 해 주세요.'))) return;
    await this.refresh(); Group.render(); U.toast('연단체를 지웠어요');
  },
  openMember(id) {
    const m = (this.club() || { members: [] }).members.find(x => x.id === id); if (!m) return;
    App.showModal(U.esc(m.name), `<div class="gc-sheet"><label class="gc-fd">이름<input id="gc-mn" maxlength="20" value="${U.esc(m.name)}"></label><label class="gc-fd">전화번호<input id="gc-mp" type="tel" inputmode="tel" maxlength="13" placeholder="010-0000-0000" value="${U.esc(m.phone || '')}"></label><button class="v2-btn-navy" onclick="Club.saveMember(${m.id})">저장</button>${m.is_owner ? '' : `<button class="gc-del" style="margin:4px auto 0;" onclick="Club.delMember(${m.id})">모임에서 빼기</button>`}</div>`);
  },
  async saveMember(id) {
    const n = (U.$('#gc-mn') || {}).value || '', p = ((U.$('#gc-mp') || {}).value || '').replace(/[^0-9]/g, '');
    if (!n.trim()) { U.toast('이름을 적어 주세요'); return; } if (p && !/^0\d{8,10}$/.test(p)) { U.toast('전화번호를 다시 확인해 주세요'); return; }
    if (!(await this.run(() => Group.rpc('gc_set_member', { p_club: this.cid, p_member: id, p_name: n, p_phone: p || null })))) return;
    App.closeModal(); await this.loadOne(this.cid); Group.render(); U.toast('저장했어요');
  },
  async delMember(id) {
    const m = this.club().members.find(x => x.id === id);
    if (!(await App.ask(`${m.name}님을 모임에서 뺄까요?`, '앞으로의 라운딩 명단에서도 빠져요.', { ok: '모임에서 빼기', danger: true }))) return;
    if (!(await this.run(() => Group.rpc('gc_remove_member', { p_club: this.cid, p_member: id })))) return;
    await this.refresh(); Group.render(); U.toast(`${m.name}님을 뺐어요`);
  },
  rAtt() {
    const c = this.club(); if (!c) return this.head('출석 · 연회비', 'Club.back()') + this.body('');
    const L = c.rounds.filter(r => r.sent && !r.cancelled); const K = { yes: '참석', no: '불참', wait: '대기' };
    return this.head('출석 · 연회비', 'Club.back()') + this.body(`<p class="v2-hint" style="margin:0 4px;">나에게만 보여요. 연회비 칸을 누르면 바뀌어요</p>
      <div class="v2-card gc-tbl" style="padding:8px 12px;"><table><thead><tr><th>회원</th><th>연회비</th>${L.map(r => `<th>${+r.round_date.slice(5, 7)}/${+r.round_date.slice(8)}</th>`).join('')}</tr></thead><tbody>${c.members.map(m => `<tr><td>${U.esc(m.name)}</td><td><button class="gc-pill v2-pill ${m.paid ? 'green' : 'red'}" onclick="Club.fee(${m.id})">${m.paid ? '냈음' : '아직'}</button></td>${L.map(r => { const s = r.st && r.st[m.id]; return `<td class="${s === 'yes' ? '' : 'no'}">${K[s] || '–'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="v2-hint" style="margin:0 4px;">${c.year}년 연회비 낸 사람 ${c.members.filter(m => m.paid).length}/${c.members.length}명 · 앱에서 돈을 받지는 않아요</p>`);
  },
  async fee(id) { const m = this.club().members.find(x => x.id === id); m.paid = !m.paid; Group.render(); try { const r = await Group.rpc('gc_set_fee', { p_club: this.cid, p_member: id, p_paid: m.paid }); if (!r || !r.ok) throw 0; } catch (e) { m.paid = !m.paid; Group.render(); this.err(''); } },

  /* ── 매달 라운딩 준비 (만든 사람이 보는 단체 일정 상세) ── */
  ev() { return Group.ev; },
  yes() { return this.ev().members.filter(m => m.status === 'yes'); },
  relist(e) { return !!(e.listed_at && e.roster_at && e.roster_at > e.listed_at); },
  renderRound(el, e) {
    const s0 = el.querySelector('.v2-scroll'); const key = 'round-' + e.code; const y = s0 && el.dataset.cv === key ? s0.scrollTop : 0;
    const t = this.today(), yes = this.yes().length, no = e.members.filter(m => m.status === 'no').length, wait = e.members.filter(m => m.status === 'wait').sort((a, b) => a.wait_no - b.wait_no), ask = e.members.filter(m => m.status === 'pending');
    const left = Math.max(0, e.cap - yes), full = !!e.sent_at && !left, past = e.round_date < t, listed = e.listed_at && !this.relist(e), hasT = e.members.some(m => m.team_no);
    const st = (k, title, due, p, bt) => `<div class="gc-st ${k}${k !== 'ok' && due && due <= t && !past ? ' late' : ''}"><i>${k === 'ok' ? this.CHECK : ''}</i><div>${due ? `<em>${this.D(due)}</em>` : ''}<b>${title}</b>${p ? `<p>${p}</p>` : ''}${bt ? `<div class="gc-bt">${bt}</div>` : ''}</div></div>`;
    const B = (fn, tx, l) => `<button class="${l ? 'l' : ''}" onclick="${fn}">${tx}</button>`;
    const call = e.call_days ? this.before(e.round_date, e.call_days) : '';
    const chip = m => `<button class="v2-gp-chip ${{ yes: 'yes', no: 'no', wait: 'queue' }[m.status] || 'wait'}" onclick="Club.openPerson(${m.id})">${U.esc(m.name)}${m.is_owner ? ' · 나' : ''}${m.status === 'wait' ? ` · 대기 ${m.wait_no}` : ''}</button>`;
    const swaps = (e.swaps || []);
    el.innerHTML = this.head(this.D(e.round_date), 'Group.openList()', past ? '' : '<button class="v2-link" style="padding:8px;" onclick="Club.openEdit()">이번 달 바꾸기</button>') + this.body(`
      ${swaps.length ? `<div class="gc-al">${swaps.map(s => `<b>${U.esc(s.out)}님이 못 와요</b>${s.in ? `대기하던 ${U.esc(s.in)}님이 그 자리에 들어왔어요` : '한 자리가 비었어요'}`).join('<br>')}<br><button onclick="Club.tellSwap()">단톡방에 알리기</button></div>` : ''}
      <div class="v2-gp-hero"><div class="tag">${U.esc(e.title)}</div><h3>${this.D(e.round_date)} ${U.esc(e.tee_off)}</h3><div class="sub">${U.esc(e.course.name)} · ${e.cap / 4}팀 ${e.cap}명</div>
        ${e.sent_at ? `<div class="stats"><div class="yes"><span>참석</span><b>${yes}</b></div><div class="no"><span>불참</span><b>${no}</b></div><div class="wait"><span>답 없음</span><b>${ask.length}</b></div></div>` : ''}</div>
      <div class="v2-card"><span class="gc-t" style="margin-bottom:2px;">준비 순서</span>
        ${st(e.sent_at ? 'ok' : 'cur', '참석 확인 보내기', this.before(e.round_date, 21), e.sent_at ? '단톡방에 보냈어요' : '링크 하나로 회원 모두에게 물어요', e.sent_at ? B("Club.share('ask')", '다시 보내기', 1) : B('Club.openSend()', '보내기'))}
        ${st(full ? 'ok' : e.sent_at ? 'cur' : '', '빈자리 채우기', this.before(e.round_date, 7), !e.sent_at ? '' : full ? `${e.cap}자리가 다 찼어요${wait.length ? ` · 대기 ${wait.length}명` : ''}` : `${left}자리가 비었어요`, e.sent_at && !past ? (!full && ask.length ? B('Club.remind()', `답 없는 ${ask.length}명 다시 묻기`) : '') + B('Club.openGuest()', '손님 넣기', 1) : '')}
        ${st(e.teams_sent_at ? 'ok' : e.sent_at && (full || hasT) ? 'cur' : '', '조편성', call, e.teams_sent_at ? '단톡방에 보냈어요' : hasT ? '저장만 했어요. 아직 회원에게는 안 보여요' : '', e.sent_at && yes > 1 ? B('Club.openTeams()', hasT ? '조편성 보기' : '자동으로 나누기', e.teams_sent_at || !full) : '')}
        ${st(listed ? 'ok' : hasT ? 'cur' : '', '골프장에 명단 보내기', call, this.relist(e) ? '사람이나 시간이 바뀌었어요. 새 명단을 다시 보내 주세요' : listed ? '명단을 보냈어요' : '', hasT ? B("Club.go('roster')", '명단 보기', listed) : '')}</div>
      ${e.sent_at ? `<div class="v2-card"><span class="gc-t" style="margin-bottom:10px;">참석자</span><div class="v2-gp-chips">${[...this.yes(), ...wait, ...ask, ...e.members.filter(m => m.status === 'no')].map(chip).join('')}</div><p class="v2-hint">이름을 누르면 참석·불참을 대신 표시할 수 있어요</p></div>` : ''}
      <button class="v2-btn-line" onclick="Group.addToMine()">내 일정에도 등록 (출발 시간·알람 계산)</button>
      <div class="gc-f2"><button class="v2-btn-line" onclick="Group.openChat()">단체 톡방${e.chat_count ? ` (${e.chat_count})` : ''}</button><button class="v2-btn-line" onclick="Group.startEdit()">식사·공지 넣기</button></div>`);
    el.dataset.cv = key; const n = el.querySelector('.v2-scroll'); if (n) n.scrollTop = y;
  },
  openSend() {
    const e = this.ev();
    App.showModal('단톡방에 보내기', `<div class="gc-sheet"><div class="gc-pre">${U.esc(this.msg('ask').text)}</div><p class="v2-hint">회원은 링크를 열고 이름만 누르면 돼요. 다음 달부터는 이름도 다시 안 눌러요.</p><button class="gc-kakao" onclick="Club.doSend()">카톡으로 보내기</button></div>`);
  },
  async doSend() {
    const e = this.ev(); if (!(await this.run(() => Group.rpc('gc_open', { p_id: e.id }), '보내지 못했어요. 잠시 후 다시 해 주세요.'))) return;
    App.closeModal(); this.share('ask'); await Group.load(); this.refresh();
  },
  /** 단톡방에 보낼 글 */
  msg(kind) {
    const e = this.ev(), when = `${this.D(e.round_date)} ${e.course.name}`; const L = {
      ask: [`${e.title} ${this.D(e.round_date)} 라운딩`, `${e.course.name} · 첫 티업 ${e.tee_off}\n링크를 열고 내 이름을 누르면 바로 참석돼요. 못 오시면 '불참 알리기'를 눌러 주세요`],
      again: [`${e.title} 참석 확인 부탁드려요`, `${when} · 첫 티업 ${e.tee_off}\n아직 답이 없는 분은 링크를 열고 내 이름만 눌러 주세요`],
      teams: [`${e.title} 조편성이 나왔어요`, `${when}\n${Group.lineupText ? Group.lineupText() : ''}`],
      swap: [`${e.title} 조편성이 바뀌었어요`, `${when}\n${(e.swaps || []).map(s => `${s.out}님 대신 ${s.in || '빈자리'}`).join('\n')}`],
      time: [`${e.title} 일정이 바뀌었어요`, `${when} · 첫 티업 ${e.tee_off}\n링크를 열어 내 티업과 출발 시간을 확인해 주세요`] }[kind];
    return { title: L[0], desc: L[1], text: `${L[0]}\n${L[1]}\n\n${Group.shareUrl()}` };
  },
  async share(kind, m) { m = m || this.msg(kind); try { await Group._sendFeed(Group._feed(m.title, m.desc), m.text, this.ev().title); } catch (e) { U.toast('공유 창을 열지 못했어요. 다시 눌러 주세요.'); } },
  async mark(k) { try { await Group.rpc('gc_mark', { p_id: this.ev().id, p_key: k }); } catch (e) { } },
  async remind() { await this.mark('asked'); this.share('again'); },
  async tellSwap() { const m = this.msg('swap'); await this.mark('swap'); this.share('swap', m); await Group.load(); this.refresh(); },
  openGuest() { App.showModal('손님 넣기', `<div class="gc-sheet"><label class="gc-fd">이름<input id="gc-gn" maxlength="20" placeholder="회원이 아닌 분도 돼요"></label><label class="gc-fd">전화번호 (선택)<input id="gc-gp" type="tel" inputmode="tel" maxlength="13" placeholder="010-0000-0000"></label><button class="v2-btn-navy" onclick="Club.saveGuest()">넣기</button></div>`); setTimeout(() => { const x = U.$('#gc-gn'); if (x) x.focus(); }, 200); },
  async saveGuest() {
    const n = ((U.$('#gc-gn') || {}).value || '').trim(), p = ((U.$('#gc-gp') || {}).value || '').replace(/[^0-9]/g, '');
    if (!n) { U.toast('이름을 적어 주세요'); return; } if (p && !/^0\d{8,10}$/.test(p)) { U.toast('전화번호를 다시 확인해 주세요'); return; }
    const r = await this.run(() => Group.rpc('gc_guest', { p_id: this.ev().id, p_name: n, p_phone: p || null })); if (!r) return;
    App.closeModal(); U.toast(r.status === 'wait' ? `자리가 다 차서 ${n}님은 대기로 넣었어요` : `${n}님을 넣었어요`, 3000); await Group.load(); this.refresh();
  },
  openPerson(id) {
    const m = Group._member(id); if (!m) return; const K = { yes: '참석', no: '불참', wait: `대기 ${m.wait_no}번`, pending: '아직 답이 없어요' }[m.status];
    App.showModal(U.esc(m.name), `<div class="gc-sheet"><p class="v2-hint">${K}${m.phone ? ` · ${U.esc(m.phone)}` : ''}</p><div class="gc-f2"><button class="v2-btn-line" onclick="Club.setStatus(${id},'yes')">참석으로</button><button class="v2-btn-line" onclick="Club.setStatus(${id},'no')">불참으로</button></div>${m.phone && !m.is_owner ? `<button class="v2-btn-line" onclick="Group.smsMember(${id})">문자 보내기</button>` : ''}<button class="v2-btn-line" onclick="App.closeModal(); Group.openAssign(${id})">조·차·전화번호 정하기</button></div>`);
  },
  async setStatus(id, s) {
    const n = (Group._member(id) || {}).name; const r = await this.run(() => Group.rpc('gc_set_status', { p_id: this.ev().id, p_member: id, p_status: s })); if (!r) return;
    App.closeModal(); U.toast(r.status === 'wait' ? `자리가 다 차서 ${n}님은 대기예요` : `${n}님을 ${s === 'yes' ? '참석' : '불참'}으로 바꿨어요`); await Group.load(); this.refresh();
  },

  /* ── 이번 달만 바꾸기 ── */
  openEdit() {
    const e = this.ev(); this.ed = { date: e.round_date, tee: e.tee_off }; const m = this.dt(e.round_date).getMonth() + 1;
    App.showModal(`${m}월만 바꾸기`, `<div class="gc-sheet"><div id="gc-edcal">${this.dayGrid(e.round_date, 'Club.edDay')}</div><label class="gc-fd">첫 티업<input id="gc-edt" type="time" value="${U.esc(e.tee_off)}"></label><button class="v2-btn-navy" onclick="Club.saveEdit()">이렇게 바꾸기</button><button class="v2-btn-line" onclick="Club.rest()">이번 달은 쉬기</button><p class="v2-hint">다른 달은 그대로예요</p></div>`);
  },
  /** 이번 달만 쉬기: 그 라운딩만 취소 표시 (이미 보냈으면 단톡방에 알릴 글도) */
  async rest() {
    const e = this.ev(), m = this.dt(e.round_date).getMonth() + 1;
    if (!(await App.ask(`${m}월은 쉴까요?`, `${this.D(e.round_date)} 라운딩만 취소돼요. 다른 달은 그대로예요.${e.sent_at ? '<br>회원 앱에도 취소됨으로 보이고 알람이 꺼져요.' : ''}`, { ok: `${m}월은 쉬기`, cancel: '닫기' }))) return;
    if (!(await this.run(() => Group.rpc('ge_cancel', { p_id: e.id, p_note: null })))) return;
    Group._setCancelled(e.code, { at: new Date().toISOString(), note: '' }); Group._applyCancelToSchedules(e.code, true);
    this.sel = e.round_date; const d = this.dt(e.round_date); this.y = d.getFullYear(); this.m = d.getMonth(); this.yearView = false; this.home('cal'); this.refresh().then(() => { if (Group.view === 'list') Group.render(); });
    U.toast(`${m}월은 쉬기로 했어요`); if (e.sent_at) Group._offerGroupCancelNotice(e, true);
  },
  edDay(s) { this.ed.date = s; const b = U.$('#gc-edcal'); if (b) b.innerHTML = this.dayGrid(s, 'Club.edDay'); },
  async saveEdit() {
    const e = this.ev(), t = (U.$('#gc-edt') || {}).value || ''; if (!/^\d{2}:\d{2}$/.test(t)) { U.toast('첫 티업 시간을 넣어 주세요'); return; }
    if (t === e.tee_off && this.ed.date === e.round_date) { App.closeModal(); return; }
    if (!(await this.run(() => Group.rpc('gc_move', { p_id: e.id, p_date: this.ed.date, p_tee: t })))) return;
    App.closeModal(); await Group.load(); this.refresh();
    if (e.sent_at && await App.ask('바꿨어요. 단톡방에도 알릴까요?', '이미 보낸 라운딩이라 회원에게 알려 주는 게 좋아요.', { ok: '카톡으로 알리기', cancel: '나중에' })) this.share('time'); else if (!e.sent_at) U.toast('이번 달만 바꿨어요');
  },

  /* ── 조편성 ── */
  openTeams() {
    const e = this.ev(), Y = this.yes(); const has = Y.some(m => m.team_no);
    if (has) {
      const k = Math.max(...Y.map(m => m.team_no || 0), Math.ceil(Y.length / 4)); const base = e.tee_off;
      this.T = Array.from({ length: k }, (_, i) => { const t = Group._teamMeta(i + 1); return { tee: (t && t.tee) || Group._addMin(base, 7 * i), course: (t && t.course) || '', ids: Y.filter(m => m.team_no === i + 1).map(m => m.id) }; });
      Y.filter(m => !m.team_no).forEach(m => { const t = this.T.find(x => x.ids.length < 4); if (t) t.ids.push(m.id); else this.T.push({ tee: Group._addMin(this.T[this.T.length - 1].tee, 7), course: '', ids: [m.id] }); });
    } else this.mix(true);
    this.pickT = null; this.go('teams');
  },
  mix(quiet) {
    const e = this.ev(), a = this.yes().map(m => m.id); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    const k = Math.max(1, Math.ceil(a.length / 4)), old = this.T || []; const T = Array.from({ length: k }, (_, i) => ({ tee: (!quiet && old[i] && old[i].tee) || Group._addMin(e.tee_off, 7 * i), course: '', ids: [] })); a.forEach((id, i) => T[i % k].ids.push(id));
    this.T = T; this.pickT = null; if (!quiet) Group.render();
  },
  _readT() { (this.T || []).forEach((t, i) => { const x = U.$('#gc-t' + i); if (x && /^\d{2}:\d{2}$/.test(x.value)) t.tee = x.value; }); },
  tapT(i, id) {
    this._readT(); const p = this.pickT;
    if (!p) { if (id) this.pickT = { i, id }; Group.render(); return; }
    const A = this.T[p.i].ids, B = this.T[i].ids, a = A.indexOf(p.id);
    if (id && id !== p.id) { const b = B.indexOf(id); A[a] = id; B[b] = p.id; }        // 두 사람 자리 바꾸기
    else if (!id && p.i !== i) { A.splice(a, 1); B.push(p.id); }                       // 빈자리로 옮기기
    this.pickT = null; Group.render();
  },
  rTeams() {
    const nm = id => { const m = Group._member(id); return m ? m.name : ''; }; const e = this.ev();
    return this.head('조편성', 'Club.back()', '<button class="v2-link" style="padding:8px;" onclick="Club._readT(); Club.mix()">다시 섞기</button>') + this.body(`<p class="v2-hint" style="margin:0 4px;">${this.pickT ? `<b style="color:var(--v2-ink)">${U.esc(nm(this.pickT.id))}</b>님과 바꿀 사람이나 빈자리를 누르세요` : '이름 두 개를 차례로 누르면 자리가 바뀌어요'}</p>
      ${this.T.map((t, i) => `<div class="v2-card"><div class="gc-sp" style="margin-bottom:11px;"><span class="gc-t">${i + 1}조</span><input id="gc-t${i}" class="gc-tee" type="time" value="${U.esc(t.tee)}" aria-label="${i + 1}조 티업"></div><div class="gc-chips">${t.ids.map(id => `<button class="gc-chip${this.pickT && this.pickT.id === id ? ' sel' : ''}" onclick="Club.tapT(${i},${id})">${U.esc(nm(id))}</button>`).join('')}${t.ids.length < 4 ? `<button class="gc-chip empty" onclick="Club.tapT(${i},0)">빈자리</button>` : ''}</div></div>`).join('')}
      <div class="gc-foot"><button class="gc-kakao" onclick="Club.saveTeams(true)">${e.teams_sent_at ? '바뀐 조편성 보내기' : '단톡방에 조편성 보내기'}</button><button class="v2-btn-line" onclick="Club.saveTeams(false)">저장만 하기</button></div>`);
  },
  async saveTeams(send) {
    this._readT(); const e = this.ev(); const T = this.T.filter(t => t.ids.length);
    const ts = T.map(t => t.tee); if (ts.some((x, i) => i && x <= ts[i - 1])) { U.toast('뒤 조의 티업이 앞 조보다 빨라요. 시간을 확인해 주세요'); return; }
    if (!(await this.run(() => Group.rpc('gc_teams', { p_id: e.id, p_teams: T.map(t => ({ tee: t.tee, course: t.course, members: t.ids })) })))) return;
    if (send) await this.mark('teams');
    Group.view = 'detail'; await Group.load(); if (send) this.share('teams'); else U.toast('저장했어요. 단톡방에 보내면 회원에게 보여요', 3000); this.refresh();
  },

  /* ── 골프장에 보낼 명단 ── */
  rosterText() {
    const e = this.ev(), ph = p => p ? p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3') : ''; const Y = this.yes(), nos = [...new Set(Y.map(m => m.team_no).filter(Boolean))].sort((a, b) => a - b); const own = e.members.find(m => m.is_owner);
    const un = Y.filter(m => !m.team_no); const row = m => `${m.name}${m.phone ? ' ' + ph(m.phone) : ''}`;
    return `${e.title} 단체 명단\n${this.D(e.round_date)} ${e.course.name}\n${nos.length}팀 ${Y.length}명\n\n${nos.map(n => { const t = Group._teamMeta(n); return `${n}조 ${(t && t.tee) || ''}${t && t.course ? ' ' + t.course : ''}\n${Y.filter(m => m.team_no === n).map(row).join('\n')}`; }).join('\n\n')}${un.length ? `\n\n조 미정\n${un.map(row).join('\n')}` : ''}\n\n담당: ${own ? row(own) : ''}`;
  },
  rRoster() {
    const Y = this.yes(), no = Y.filter(m => !m.phone).length, un = Y.filter(m => !m.team_no).length;
    return this.head('골프장에 보낼 명단', 'Club.back()') + this.body(`${un ? `<div class="gc-al"><b>조가 없는 사람이 ${un}명 있어요</b><button onclick="Club.openTeams()">조편성 고치기</button></div>` : ''}<div class="gc-pre">${U.esc(this.rosterText())}</div>
      <p class="v2-hint" style="margin:0 4px;">${no ? `전화번호가 없는 사람이 ${no}명 있어요. ` : ''}전화번호는 나에게만 보여요. 보내기 전에 골프장에 내도 되는지 회원에게 꼭 확인해 주세요.</p>
      <div class="gc-foot"><button class="v2-btn-navy" onclick="Club.sendRoster('copy')">명단 복사하기</button><button class="v2-btn-line" onclick="Club.sendRoster('sms')">문자로 보내기</button></div>`);
  },
  async sendRoster(how) {
    const t = this.rosterText();
    if (how === 'sms') location.href = Group._smsHref([], t);
    else { let ok = false; try { if (navigator.clipboard) { await navigator.clipboard.writeText(t); ok = true; } } catch (e) { } if (!ok) { try { const x = document.createElement('textarea'); x.value = t; document.body.appendChild(x); x.select(); ok = document.execCommand('copy'); x.remove(); } catch (e) { } } if (!ok) { U.toast('복사하지 못했어요. 글을 길게 눌러 복사해 주세요', 3000); return; } U.toast('명단을 복사했어요. 골프장에 붙여넣어 보내세요', 3000); }
    await this.mark('listed'); Group.view = 'detail'; await Group.load(); this.refresh();
  },

  /* ── 회원 쪽 ── */
  /** 이 기기에서 고른 회원 (모임별로 기억) */
  mine(clubId) { return Group._store('bp_gc_me')[clubId] || null; },
  remember(e, m) { if (!e || !e.club_id || !m || !m.cm) return; const a = Group._store('bp_gc_me'); a[e.club_id] = m.cm; Group._save('bp_gc_me', a); },
  /** 지난달에 고른 이름이 있으면 링크를 열자마자 참석으로 */
  async autoPick() {
    const e = Group.ev; if (!e || !e.club_id || e.i_am_owner || e.cancelled || Group.isCancelled(e.code) || !U.isNativeApp()) return false;
    let m = Group.pickId ? Group._member(Group.pickId) : null;
    if (!m) { const cm = this.mine(e.club_id); m = cm && e.members.find(x => x.cm === cm); if (!m || m.claimed) return false; Group.pickId = m.id; Group.setMyPick(e.code, m.id); }
    if (m.status !== 'pending' || e.round_date < this.today() || this._auto === e.code) return false;
    this._auto = e.code;
    try { if (!(await Group._respondQuiet(m, 'yes'))) return false; } catch (err) { return false; }
    U.toast(m.status === 'wait' ? `${m.name}님, 자리가 다 차서 대기로 넣었어요` : `${m.name}님, 참석으로 알렸어요. 못 오시면 불참으로 바꿔 주세요`, 4000);
    return true;
  },
  waitHTML(me) { return `<div class="gc-al"><b>${U.esc(me.name)}님은 대기 ${me.wait_no || ''}번이에요</b>자리가 다 찼어요. 누가 못 오면 순서대로 바로 들어가요<br><button onclick="Group.becomeAbsent()">대기 그만하기</button></div>`; },
  async openPublic() { const e = this.ev(); if (!e) return; this.pub = null; this.go('pub'); const me = Group._member(Group.pickId); try { this.pub = await Group.rpc('gc_public', { p_code: e.code, p_cm: (me && me.cm) || this.mine(e.club_id) }, true); } catch (er) { this.pub = { ok: false }; } if (Group.view === 'club' && this.v === 'pub') Group.render(); },
  rPub() {
    const p = this.pub; if (!p || !p.ok) return this.head('모임', 'Club.back()') + this.body(`<p class="v2-hint" style="text-align:center;padding:30px 0;">${p ? '불러오지 못했어요. 인터넷 연결을 확인해 주세요' : '불러오는 중…'}</p>`);
    const t = this.today(), K = { yes: ['green', '참석'], no: ['gray', '불참'], wait: ['amber', '대기'], pending: ['amber', '답하기'] };
    return this.head(U.esc(p.name), 'Club.back()') + this.body(`<div class="v2-card"><span class="gc-t" style="margin-bottom:4px;">라운딩 날짜</span>${p.rounds.map(r => `<div class="gc-line"><span><span${r.cancelled || r.round_date < t ? ' style="color:#94a3b8"' : ''}>${this.D(r.round_date)}</span><span class="gc-s">${U.esc(r.course_name)} · ${U.esc(r.tee_off)}</span></span>${r.cancelled ? '<span class="v2-pill red">쉬어요</span>' : r.code && r.my ? (r.round_date < t ? `<span class="v2-pill gray">${r.my === 'yes' ? '참석' : r.my === 'pending' ? '지났어요' : K[r.my][1]}</span>` : `<button class="gc-pill v2-pill ${K[r.my][0]}" onclick="Group.openCode(${U.jsq(r.code)})">${K[r.my][1]}</button>`) : r.code ? `<button class="gc-pill v2-pill amber" onclick="Group.openCode(${U.jsq(r.code)})">보기</button>` : '<span class="v2-pill gray">예정</span>'}</div>`).join('')}</div><p class="v2-hint" style="margin:0 4px;">참석 확인은 라운딩마다 단톡방으로 와요</p>`);
  }
};
