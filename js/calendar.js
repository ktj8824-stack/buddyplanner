/* =========================================
   BuddyPlanner — 일정 (월 달력 + 선택한 날의 라운딩)
   ========================================= */

const Calendar = {
  _sel: null,          // { y, m, d } 선택한 날
  _pendingSel: null,   // 홈 '이번 주'에서 누른 날

  init() {
    const today = new Date();
    if (State.calYear === undefined || State.calMonth === undefined) { State.calYear = today.getFullYear(); State.calMonth = today.getMonth(); }
    if (this._pendingSel) {
      this._sel = this._pendingSel; this._pendingSel = null;
      State.calYear = this._sel.y; State.calMonth = this._sel.m;
    } else {
      // 처음 열면: 가장 가까운 예정 라운딩 날 (없으면 오늘)
      const t0 = new Date(today); t0.setHours(0, 0, 0, 0);
      const next = (State.schedules || []).map(s => new Date(s.date)).filter(d => d >= t0).sort((a, b) => a - b)[0];
      const d = next || today;
      this._sel = { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
      State.calYear = d.getFullYear(); State.calMonth = d.getMonth();
    }
    this.render();
    // 단체 일정은 서버 목록 → 받아 오면 달력 점·선택한 날 다시 그림
    if (typeof Group !== 'undefined' && Group.refreshListQuiet) {
      Group.refreshListQuiet().then(() => { if (State.screen === 'calendar') { this.updateCalendar(); const a = U.$('#cal-selected-area'); if (a) a.innerHTML = this.selectedHtml(); } }).catch(() => {});
    }
  },

  _groups(y, m, d) { return (typeof Group !== 'undefined' && Group.groupsOn) ? Group.groupsOn(y, m, d).filter(x => !x.cancelled) : []; },

  render() {
    const el = U.$('#screen-calendar');
    if (!el) return;
    try {
      el.innerHTML = `
        <div class="v2-pagehead"><h1>일정</h1></div>
        <div class="v2-scroll">
          <div class="v2-body">
            <div class="v2-card" style="padding:18px 14px 14px;">
              <div class="v2-cal-nav">
                <button class="v2-iconbtn" onclick="Calendar.prevMonth()" aria-label="이전 달"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg></button>
                <b class="cal-nav-title">${State.calYear}년 ${State.calMonth + 1}월</b>
                <button class="v2-iconbtn" onclick="Calendar.nextMonth()" aria-label="다음 달"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></button>
              </div>
              <div class="v2-cal-grid" id="cal-grid">${this.renderCalDays()}</div>
              <div class="v2-cal-legend">
                <span><i style="width:16px;height:16px;border:2px solid var(--v2-blue);"></i>오늘</span>
                <span><i style="width:16px;height:16px;background:var(--v2-navy);"></i>선택한 날</span>
                <span><i style="width:7px;height:7px;background:var(--v2-green);"></i>라운딩</span>
                <span><i style="width:7px;height:7px;background:#7048e8;"></i>단체</span>
              </div>
            </div>
            <div id="cal-selected-area">${this.selectedHtml()}</div>
          </div>
        </div>`;
    } catch (e) {
      console.error('Calendar Render Error:', e);
      el.innerHTML = `<div style="padding: 30px; text-align: center; color: var(--text-200);">캘린더를 렌더링하는 중 오류가 발생했습니다.<br><br>앱을 새로고침 해주세요.</div>`;
    }
  },

  renderCalDays() {
    const y = State.calYear, m = State.calMonth;
    const firstDay = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const sel = this._sel;
    let html = ['일', '월', '화', '수', '목', '금', '토'].map((w, i) => `<div class="wd ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</div>`).join('');
    for (let i = 0; i < firstDay; i++) html += '<div></div>';
    for (let d = 1; d <= days; d++) {
      const dt = new Date(y, m, d);
      const cls = ['v2-cal-cell'];
      if (dt.getDay() === 0) cls.push('sun');
      if (dt.getDay() === 6) cls.push('sat');
      if (dt < t0) cls.push('past');
      if (dt.getTime() === t0.getTime()) cls.push('today');
      if (sel && sel.y === y && sel.m === m && sel.d === d) cls.push('sel');
      const mine = State.hasScheduleOnDate(y, m, d);
      const grp = this._groups(y, m, d).length > 0 || State.getSchedulesForDate(y, m, d).some(s => s.groupCode);
      if (mine) cls.push('has');
      if (grp) cls.push('grp');
      html += `<div class="${cls.join(' ')}" onclick="Calendar.selectDate(event, ${y}, ${m}, ${d})"><span class="n cal-day-num">${d}</span><span class="cal-dots">${mine ? '<i class="dot"></i>' : ''}${grp ? '<i class="dot g"></i>' : ''}</span></div>`;
    }
    return html;
  },

  selectedHtml() {
    const sel = this._sel;
    if (!sel) return '';
    const { y, m, d } = sel;
    const date = new Date(y, m, d);
    const scheds = State.getSchedulesForDate(y, m, d);
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const cards = scheds.map(s => {
      const idx = State.schedules.indexOf(s);
      if (!s.timeline && State.calculateTimeline) { try { State.calculateTimeline(idx); } catch (e) {} }
      const tl = s.timeline || {};
      const diff = Math.round((date - t0) / 864e5);
      const n = (s.companions || []).length;
      const on = !s.alarmOff;
      return `
        <div class="v2-card">
          <div class="v2-rcard-top" onclick="App.viewTimeline(${idx})">
            <b>${kindOf(s) !== 'round' ? `<span class="v2-kind k-${kindOf(s)}">${kindInfo(s).label}</span>` : ''}${U.esc(s.course ? s.course.name : (s.courseName || '골프장'))}</b>
            ${s.groupCode ? '<span class="v2-pill grp">단체</span>' : ''}${s.groupCancelled ? '<span class="v2-pill" style="background:#fee2e2;color:#b91c1c;">취소됨</span>' : ''}${s.repeatId ? '<span class="v2-pill grp">매주</span>' : ''}<span class="v2-pill blue">${diff === 0 ? 'D-Day' : diff > 0 ? 'D-' + diff : kindOf(s) === 'round' ? '지난 라운딩' : '지난 일정'}</span>
          </div>
          <div class="v2-rcard-times" onclick="App.viewTimeline(${idx})">
            <div><span>출발</span><b>${tl.homeDepart || '--:--'}</b></div>
            <div><span>도착</span><b>${tl.arrival || '--:--'}</b></div>
            <div class="tee"><span>${kindInfo(s).start}</span><b>${tl.teeOff || s.teeOff || '--:--'}</b></div>
          </div>
          <div class="v2-rcard-foot">
            <span class="st${on ? '' : ' off'}">${on ? '알람 켜짐' : '알람 꺼짐'}${n ? ` · 동반자 ${n}명` : ''}</span>
            <span class="v2-rcard-acts"><button class="v2-link del" onclick="Calendar.deleteSchedule(${idx})">삭제</button><button class="v2-link" onclick="App.viewTimeline(${idx})">타임라인 보기</button></span>
          </div>
        </div>`;
    }).join('');
    // 단체 일정 (이미 내 일정으로 넣은 단체는 위 카드에 '단체' 표시가 있으니 빼고)
    const linked = new Set(scheds.map(s => s.groupCode).filter(Boolean));
    const gcards = this._groups(y, m, d).filter(g => !linked.has(g.code)).map(g => `
        <div class="v2-card v2-grpcard" onclick="Group.openCode(${U.jsq(g.code)})">
          <div class="v2-rcard-top">
            <b>${U.esc(g.title || '단체 라운딩')}</b>
            <span class="v2-pill grp">단체${g.i_am_owner ? ' · 내가 만든 모임' : g.my_status === 'wait' ? ' · 대기 중' : ' · 참석'}</span>
          </div>
          <div class="v2-hint" style="margin-top:6px;">⛳ ${U.esc(g.course_name || '')}${g.tee_off ? ' · 티오프 ' + U.esc(g.tee_off) : ''}</div>
          <div class="v2-rcard-foot"><span class="st">참석 ${g.yes_count || 0}/${g.total || 0}</span><span class="v2-link">단체 일정 보기</span></div>
        </div>`).join('');
    return `
      <div class="v2-cal-day">${m + 1}월 ${d}일 (${U.DAYS[date.getDay()]})</div>
      <div style="display:flex; flex-direction:column; gap:12px; margin-top:12px;">
        ${gcards}${cards || (gcards ? '' : '<div class="v2-cal-empty">이 날은 라운딩이 없어요</div>')}
        <button class="v2-btn-navy" onclick="Calendar._addForSelected()"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg> 새 라운딩 등록</button>
      </div>`;
  },

  // 선택한 날짜로 일정 등록
  _addForSelected() {
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const sel = this._sel;
    const d = sel ? new Date(sel.y, sel.m, sel.d) : t;
    window._selectedDateForRegister = d >= t ? d : null;
    App.navigate('register');
  },

  async deleteSchedule(idx) {
    if (await this.askDelete(idx)) this.render();
  },

  /** 일정 삭제 묻고 지우기 (캘린더·타임라인 공용). 매주 반복 일정이면 '이 일정만 / 이 날부터 반복 모두' 중에서 고름
   *  지웠으면 지운 개수, 취소하면 0 */
  async askDelete(idx) {
    const s = State.schedules[idx];
    if (!s) return 0;
    const day0 = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
    const rest = s.repeatId ? State.schedules.filter(x => x && x.repeatId === s.repeatId && day0(x.date) >= day0(s.date)) : [];
    let list = null;
    if (rest.length > 1) {
      const pick = await new Promise(resolve => {
        let done = false; const fin = v => { if (done) return; done = true; resolve(v); };
        const bg = App.showModal('반복 일정 삭제', `
          <div class="pay-success" style="padding-top:var(--sp-2);">
            <p>매주 반복으로 만든 일정이에요. 어디까지 지울까요?</p>
            <button class="btn-primary btn-danger" id="cal-del-all" style="width:100%; margin-bottom:var(--sp-2);">이 날부터 반복 모두 삭제 (${rest.length}개)</button>
            <button class="btn-ghost" id="cal-del-one" style="width:100%; margin-bottom:var(--sp-2);">이 일정만 삭제</button>
            <button class="btn-ghost" id="cal-del-no" style="width:100%;">취소</button>
          </div>`);
        bg.querySelector('#cal-del-all').onclick = () => { fin('all'); App.closeModal(); };
        bg.querySelector('#cal-del-one').onclick = () => { fin('one'); App.closeModal(); };
        bg.querySelector('#cal-del-no').onclick = () => { fin(null); App.closeModal(); };
        bg.addEventListener('click', e => { if (e.target === bg) fin(null); });
        const obs = new MutationObserver(() => { if (!document.body.contains(bg)) { obs.disconnect(); fin(null); } });
        obs.observe(document.body, { childList: true, subtree: true });
      });
      if (!pick) return 0;
      list = pick === 'all' ? rest : [s];
    } else {
      if (!(await App.ask('일정을 삭제할까요?', '일정과 알람이 함께 지워져요.', { ok: '삭제' }))) return 0;
      list = [s];
    }
    list.forEach(x => { if (typeof Timeline !== 'undefined' && Timeline.clearSchedAlarms) Timeline.clearSchedAlarms(x, true); });
    State.schedules = State.schedules.filter(x => !list.includes(x));
    State.saveSchedules();
    U.toast(list.length > 1 ? `🗑️ 반복 일정 ${list.length}개를 삭제했어요.` : '🗑️ 일정이 삭제되었습니다.');
    this.offerCancelNotice(s);
    return list.length;
  },

  /** 12/04 점검 3번: 다가오는 라운딩을 지우면(비로 취소 등) 동반자에게 보낼 취소 문자 초안을 띄워 줌. 지난 일정은 묻지 않음 */
  offerCancelNotice(s, now) {
    if (!s || !s.date || !this.isUpcoming(s, now)) return false;
    // 12/24 실사용 점검: 혼자 가는 연습장(동반자 없음)을 지웠는데 '동반자에게 비 때문에 취소 알리기'가 뜨던 문제
    if (typeof kindOf === 'function' && kindOf(s) === 'practice' && !(s.companions && s.companions.length)) return false;
    setTimeout(() => {
      const bg = App.showModal('동반자에게 취소를 알릴까요?', `
        <div class="pay-success" style="padding-top:var(--sp-2);">
          <p>${U.esc((s.course && s.course.name) || '라운딩')} ${U.esc(U.fmtDateShort(new Date(s.date)))} 일정을 지웠어요. 보낼 글을 만들어 드릴게요.</p>
          <button class="btn-primary" id="cx-rain" style="width:100%; margin-bottom:var(--sp-2);">☔ 비 때문에 취소 알리기</button>
          <button class="btn-ghost" id="cx-other" style="width:100%; margin-bottom:var(--sp-2);">다른 이유로 취소 알리기</button>
          <button class="btn-ghost" id="cx-no" style="width:100%;">안 알릴게요</button>
        </div>`);
      if (!bg) return;
      const open = (rain) => {
        if (typeof Timeline === 'undefined' || !Timeline.openLateShare) { App.closeModal(); return; }
        (Timeline._lateMsg || (Timeline._lateMsg = {})).cancel = { who: '동반자', title: '취소 알리기', msg: this.cancelNoticeMsg(s, rain) };
        Timeline.openLateShare('cancel');
      };
      bg.querySelector('#cx-rain').onclick = () => open(true);
      bg.querySelector('#cx-other').onclick = () => open(false);
      bg.querySelector('#cx-no').onclick = () => App.closeModal();
    }, 350);
    return true;
  },

  /** 오늘 이후(오늘 포함)의 라운딩인지 */
  isUpcoming(s, now) {
    const d = new Date(s.date); d.setHours(0, 0, 0, 0);
    const t = now ? new Date(now) : new Date(); t.setHours(0, 0, 0, 0);
    return d.getTime() >= t.getTime();
  },

  /** 동반자에게 보낼 취소 글 (받는 사람이 누구든 쓸 수 있는 존댓말, 보내기 전에 고칠 수 있음) */
  cancelNoticeMsg(s, rain, now) {
    const d = new Date(s.date); d.setHours(0, 0, 0, 0);
    const t = now ? new Date(now) : new Date(); t.setHours(0, 0, 0, 0);
    const diff = Math.round((d - t) / 864e5);
    const day = diff === 0 ? '오늘' : diff === 1 ? '내일' : `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
    const name = String((s.course && s.course.name) || '').trim();
    const what = `${day}${s.teeOff ? ' ' + s.teeOff : ''}${name ? ' ' + name : ''} 라운딩`;
    return rain
      ? `${what}은 비 예보 때문에 취소하겠습니다. 양해 부탁드리고, 날 좋을 때 다시 잡겠습니다.`
      : `${what}은 사정이 생겨 취소하겠습니다. 양해 부탁드리고, 다시 날 잡아 연락드리겠습니다.`;
  },

  prevMonth() {
    State.calMonth--;
    if (State.calMonth < 0) { State.calMonth = 11; State.calYear--; }
    this.updateCalendar();
  },

  nextMonth() {
    State.calMonth++;
    if (State.calMonth > 11) { State.calMonth = 0; State.calYear++; }
    this.updateCalendar();
  },

  initCal() {
    const today = new Date();
    State.calYear = today.getFullYear();
    State.calMonth = today.getMonth();
    this._sel = { y: State.calYear, m: State.calMonth, d: today.getDate() };
    this.render();
  },

  updateCalendar() {
    const grid = U.$('#cal-grid');
    if (grid) grid.innerHTML = this.renderCalDays();
    const label = U.$('.cal-nav-title');
    if (label) label.textContent = `${State.calYear}년 ${State.calMonth + 1}월`;
  },

  selectDate(evt, y, m, d) {
    this._sel = { y, m, d };
    this.updateCalendar();
    const area = U.$('#cal-selected-area');
    if (area) area.innerHTML = this.selectedHtml();
  },

  // 예전 이름 호환
  getSelectAreaHtml(y, m, d) { this._sel = { y, m, d }; return this.selectedHtml(); },
  getSelectedDateLabel(y, m, d) { return this.getSelectAreaHtml(y, m, d); }
};
