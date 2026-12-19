/* =========================================
   BuddyPlanner — 공유받은 일정: 앱으로 받기 / 홈 화면에 추가
   - 카톡 '앱 설치하고 받기' 버튼(?get=app) → 앱 열기 · 스토어로 안내
   - 웹에서 공유받은 일정을 저장한 뒤 → 앱 설치 / 홈 화면 추가 안내
   - 홈 화면 아이콘 주소(?r=)에 일정을 통째로 담아, 눌렀을 때 저장된 게 없어도 바로 그 일정이 열림
     (아이폰은 홈 화면 아이콘이 사파리와 저장 공간을 따로 씀. 서버에는 아무것도 저장하지 않음)
   ========================================= */

const HomeAdd = {
  PLAY_ID: 'com.myB',
  IOS_STORE: 'https://apps.apple.com/kr/app/id6802747027',
  // 앱 화면과 같은 선 아이콘 (이모지 대신)
  _svg: {
    phone: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M12 7v7M9 11l3 3 3-3"/><path d="M10.5 18.5h3"/></svg>',
    home: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/></svg>',
    globe: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
  },                       // 앱스토어 출시 후 주소를 넣으면 아이폰도 스토어로 바로 연결
  ANDROID_SCHEME: 'com.myB',
  IOS_SCHEME: 'buddyplanner',

  isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); },
  isAndroid() { return /android/i.test(navigator.userAgent); },
  inKakao() { return /kakaotalk/i.test(navigator.userAgent); },
  /** iOS 26 이후 사파리: 아래 □↑ 공유 버튼이 없어지고 주소창 옆 ≡(···) 메뉴 안으로 들어감 */
  isNewSafari() { const m = /Version\/(\d+)/.exec(navigator.userAgent); return !!m && +m[1] >= 26; },

  /* ── 1. 카톡 '앱 설치하고 받기' ─────────────────────── */
  /** ?get=app 으로 들어왔을 때 (웹) */
  openGetApp(rawUrl, sched, pick) {
    const q = rawUrl.indexOf('?') >= 0 ? rawUrl.slice(rawUrl.indexOf('?') + 1) : '';
    const keep = q.split('&').filter(p => p && !/^(get|pick)=/.test(p)).join('&');
    const webUrl = 'https://buddyplanner.kr/?' + keep;
    this._getApp = { keep, webUrl, sched };
    const c = (sched && sched.course) || {};
    const when = sched && sched.date ? `${U.fmtDateShort(sched.date)} ${sched.teeOff || ''}` : '';
    const ios = this.isIOS();
    const iosReady = !!this.IOS_STORE;
    this._sheet('ha-getapp', `
      <div class="ha-top"><img src="icon-192.png" alt=""><div><b>${U.esc(c.name || '라운딩 일정')}</b><small>${U.esc(when)}</small></div></div>
      <h3>${pick ? '일정 받기' : '앱으로 받기'}</h3>
      <p class="ha-sub">앱으로 받으면 출발 시간에 알람이 울리고, 차에 타면 길안내가 켜져요.</p>
      ${ios && !iosReady ? `<p class="ha-note">아이폰 앱은 앱스토어 출시를 준비하고 있어요. 지금은 아래 '로그인 없이 받기'로 받아 주세요.</p>` : `
      <button class="ha-btn navy" onclick="HomeAdd.goStore()">${this._svg.down} 앱 설치하고 받기</button>
      ${ios ? `<p class="ha-hint">설치하고 앱을 처음 열면 <b>붙여넣기</b> 버튼 한 번으로 이 일정을 불러와요.</p>` : ''}
      <button class="ha-btn ghost" onclick="HomeAdd.openInApp()">이미 앱이 있어요 · 앱에서 열기</button>`}
      <button class="ha-btn soft" onclick="HomeAdd.closeSheet(); App.handleIncomingUrl(HomeAdd._getApp.webUrl)">${this._svg.globe} 로그인 없이 받기</button>
    `);
    // 카톡 버튼을 누른 그대로 스토어로 바로 (안드로이드: 앱 있으면 앱, 없으면 플레이스토어 / 아이폰: 앱스토어 주소가 생기면)
    // 12/19: 아이폰은 링크 복사가 버튼을 직접 눌러야만 돼서 자동으로 넘기지 않음 (안드로이드는 스토어 주소에 일정을 실어 보냄)
    if (!pick && this.isAndroid()) setTimeout(() => this.goStore(), 250);
  },

  _storeUrl() {
    if (this.isIOS()) return this.IOS_STORE;
    // 안드로이드: 설치 후 처음 열 때 이 일정을 이어받도록 정보를 실어 보냄 (앱이 Install Referrer로 읽음)
    return `https://play.google.com/store/apps/details?id=${this.PLAY_ID}&referrer=${encodeURIComponent(this._getApp.keep)}`;
  },

  async goStore() {
    const g = this._getApp; if (!g) return;
    if (this.isIOS() && !this.IOS_STORE) { U.toast('아이폰 앱은 앱스토어 출시를 준비하고 있어요', 3000); return; }
    // 아이폰: 앱스토어는 정보를 못 실어 보내서 링크를 복사해 둠 → 앱 첫 화면의 '붙여넣기'로 불러옴
    this._copy(g.webUrl);
    if (this.isAndroid()) {
      // 앱이 있으면 바로 앱으로, 없으면 플레이스토어로
      const fb = encodeURIComponent(this._storeUrl());
      location.href = `intent://share?${g.keep}#Intent;scheme=${this.ANDROID_SCHEME};package=${this.PLAY_ID};S.browser_fallback_url=${fb};end`;
      return;
    }
    location.href = this._storeUrl();
  },

  /** 버튼을 누른 그 순간에 바로 복사 (카톡 안 브라우저에서도 되게 옛 방식 먼저) */
  _copy(text) {
    let ok = false;
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;';
      document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, text.length);
      ok = document.execCommand('copy'); ta.remove();
    } catch (e) { }
    try { if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {}); } catch (e) { }
    return ok;
  },

  /* ── 앱: 설치 후 처음 열 때 공유받은 일정 이어받기 (12/19) ──
     안드로이드: 플레이스토어 주소에 실어 보낸 일정(referrer)을 읽음
     아이폰: 웹에서 복사해 둔 링크를 '붙여넣기'로 불러옴 */
  _shareUrlOf(text) {
    const m = /(https?:\/\/[^\s]*buddyplanner\.kr[^\s]*|(?:com\.myB|buddyplanner):\/\/share\?[^\s]+)/i.exec(String(text || ''));
    if (!m) return null;
    const u = m[1];
    return /[?&](b|s|g)=/.test(u) && App.sanitizeShared(App.parseSharedPayload(u)) || /[?&]g=[0-9a-fA-F]{16}/.test(u) ? u : null;
  },
  nativeFirstOpen(hasShared) {
    if (!U.isNativeApp()) return;
    let seen = false; try { seen = localStorage.getItem('bp_first_share_chk') === '1'; localStorage.setItem('bp_first_share_chk', '1'); } catch (e) { }
    if (seen || hasShared) return;
    // 업데이트로 처음 열린 기존 사용자는 건너뜀
    try { if (localStorage.getItem('bp_logged_in') === 'true' || (State.schedules || []).length) return; } catch (e) { }
    const P = window.Capacitor && Capacitor.Plugins;
    if (this.isAndroid()) {
      const R = P && P.InstallReferrer;
      if (!R || !R.get) return;
      R.get().then(r => {
        const ref = r && r.referrer ? String(r.referrer) : '';
        if (!/(^|&)(b|s|g)=/.test(ref)) return;
        const url = 'https://buddyplanner.kr/?' + ref.replace(/^\?/, '');
        setTimeout(() => App.handleIncomingUrl(url), 600);
      }).catch(() => {});
      return;
    }
    if (this.isIOS()) setTimeout(() => this.pasteSheet(), 1500);
  },
  pasteSheet() {
    if (App._lastNatUrl || document.getElementById('shared-schedule-confirm-modal')) return;   // 이미 링크로 일정이 열렸으면 안 띄움
    this._sheet('ha-paste', `
      <div class="ha-top"><img src="icon-192.png" alt=""><div><b>카톡으로 받은 일정이 있나요?</b><small>설치 전에 누른 일정을 불러올 수 있어요</small></div></div>
      <button class="ha-btn navy" onclick="HomeAdd.pasteFromClipboard()">${this._svg.down} 받은 일정 불러오기</button>
      <p class="ha-hint">'붙여넣기' 확인 창이 뜨면 <b>붙여넣기</b>를 눌러 주세요</p>
      <input id="ha-paste-in" class="ha-paste-in" placeholder="안 되면 여기를 길게 눌러 붙여넣기" oninput="HomeAdd.pasteText(this.value)" onpaste="setTimeout(()=>HomeAdd.pasteText(this.value),0)">
      <button class="ha-btn soft" onclick="HomeAdd.closeSheet()">아니요, 그냥 시작할게요</button>
    `);
  },
  async pasteFromClipboard() {
    let t = '';
    try { t = await navigator.clipboard.readText(); } catch (e) { t = ''; }
    if (!this.pasteText(t, true)) {
      U.toast('복사된 일정이 없어요. 카톡에서 일정을 다시 열고 "앱 설치하고 받기"를 눌러 주세요', 4000);
      const i = document.getElementById('ha-paste-in'); if (i) i.focus();
    }
  },
  pasteText(t, quiet) {
    const u = this._shareUrlOf(t);
    if (!u) { if (!quiet && t && t.length > 8) U.toast('버디플래너 일정 링크가 아니에요'); return false; }
    this.closeSheet();
    App.handleIncomingUrl(u);
    return true;
  },

  openInApp() {
    const g = this._getApp; if (!g) return;
    if (this.isAndroid()) { location.href = `intent://share?${g.keep}#Intent;scheme=${this.ANDROID_SCHEME};package=${this.PLAY_ID};end`; return; }
    location.href = `${this.IOS_SCHEME}://share?${g.keep}`;
  },

  /* ── 안드로이드 크롬: '홈 화면에 추가' 시스템 창 (한 번 누르면 아이콘이 생김) ── */
  _bip: null,
  initInstall() {
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); this._bip = e; });
    window.addEventListener('appinstalled', () => { this._bip = null; U.toast('홈 화면에 아이콘이 생겼어요'); this.closeSheet(); });
  },
  isStandalone() { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } },

  /** '홈 화면에 추가' 버튼 */
  async addHome() {
    if (this.isAndroid()) {
      // 카톡 안 브라우저에서는 설치 창이 안 뜸 → 크롬으로 열고, 거기서 한 번 더 누르게
      if (this.inKakao()) {
        const u = location.href.replace(/^https?:\/\//, '').replace(/([?&])add=1&?/, '$1');
        location.href = `intent://${u}${u.indexOf('?') >= 0 ? '&' : '?'}add=1#Intent;scheme=https;package=com.android.chrome;end`;
        return;
      }
      if (false && this._bip) {   // '설치'는 일정 대신 첫 화면(로그인)으로 열려서 쓰지 않음 → 바로가기 그림 안내
        const e = this._bip; this._bip = null;
        try { e.prompt(); const r = await e.userChoice; if (r && r.outcome === 'accepted') { this.closeSheet(); return; } } catch (err) { }
        return;
      }
    }
    // 아이폰: 그림 안내 창 (안내 창을 띄운 채로 사파리 아래 버튼을 누를 수 있음)
    this.showHow();
  },

  /** 아이폰 사파리: 아래 공유 버튼에 화살표를 띄워 따라 하게 */
  arrowGuide() {
    const s = State.schedules[this._idx]; if (!s) return;
    this.prepare(this._idx);
    this.closeSheet();
    const bg = document.createElement('div');
    bg.className = 'ha-arrow'; bg.id = 'ha-sheet-bg';
    document.body.classList.add('ha-guide');
    bg.innerHTML = `
      <div class="ha-tip">
        ${this.isNewSafari() ? `
        <div class="st"><span class="n on">1</span><div>주소창 옆 <b>≡ (또는 ···) 버튼</b>을 누르세요</div></div>
        <div class="st"><span class="n">2</span><div><b>공유</b> 누르기</div></div>
        <div class="st"><span class="n">3</span><div>목록을 올려 <b>홈 화면에 추가</b> → <b>추가</b> → 끝!</div></div>` : `
        <div class="st"><span class="n on">1</span><div><b>아래 공유 버튼</b>을 누르세요 <span class="sh">□↑</span></div></div>
        <div class="st"><span class="n">2</span><div>목록을 올려 <b>홈 화면에 추가</b></div></div>
        <div class="st"><span class="n">3</span><div>오른쪽 위 <b>추가</b> → 끝!</div></div>`}
        <div class="mini"><img src="${this.iconURL(s)}" alt="">이 아이콘이 생겨요 · <b>${U.esc(this.label(s))}</b></div>
        <button class="ha-later" onclick="HomeAdd.closeSheet()">닫기</button>
      </div>
      <div class="ha-down${this.isNewSafari() ? ' left' : ''}">⬇</div>`;
    bg.addEventListener('click', e => { if (e.target === bg) this.closeSheet(); });
    document.body.appendChild(bg);
  },

  /* ── 2. 웹에서 저장한 뒤 안내 ───────────────────────── */
  /** 공유받은 일정을 웹에서 저장한 직후 */
  offer(idx, updated) {
    if (U.isNativeApp()) return;
    const s = State.schedules[idx]; if (!s) return;
    this._idx = idx;
    this.prepare(idx);
    const c = s.course || {};
    this._sheet('ha-offer', `
      <div class="ha-ok">✓</div>
      <h3 style="text-align:center">${updated ? '바뀐 내용으로 고쳤어요' : '일정을 저장했어요'}</h3>
      <p class="ha-sub" style="text-align:center">${U.esc(U.fmtDateShort(new Date(s.date)))} ${U.esc(s.teeOff || '')} · ${U.esc(c.name || '')}</p>
      ${updated ? `<div class="ha-warn"><b>홈 화면 아이콘이 있다면</b><span>예전 아이콘 지우기 → 아래 「홈 화면에 추가」</span></div>` : ''}
      <button class="ha-opt on ha-app" onclick="HomeAdd.installFromOffer()"><span class="i">${this._svg.phone}</span><div><b>앱 설치하고 받기 <em>추천</em></b><small>출발 알람 · 자동 길안내</small></div><span class="go">›</span></button>
      <button class="ha-opt" onclick="HomeAdd.addHome()"><span class="i">${this._svg.home}</span><div><b>홈 화면에 추가</b><small>아이콘 누르면 바로 열려요</small></div><span class="go">›</span></button>
      <button class="ha-later" onclick="HomeAdd.closeSheet()">나중에 할게요</button>
    `);
  },

  /** 카톡 '나와의 채팅'에 이 일정을 보내 두기 (카톡 공유 창에서 '나와의 채팅'을 고름 · 로그인 없음) */
  sendToMe() {
    const s = State.schedules[this._idx]; if (!s) return;
    const url = 'https://buddyplanner.kr/?r=' + this.pack(s);
    const c = s.course || {};
    const d = new Date(s.date);
    const tl = s.timeline || {};
    const dep = tl.homeDepart || "";
    const route = [s.hasMeetingPoint && s.meetingPointObj ? s.meetingPointObj.name : null, s.hasMeal && s.mealRestaurant ? s.mealRestaurant.name : null, '골프장'].filter(Boolean).join(' → ');
    const title = `⛳ ${d.getMonth() + 1}/${d.getDate()} ${c.name || '라운딩'} · 내 일정`;
    const desc = `${s.teeOff || ''} 티오프 · ${s.startAddress || s.startPoint || ''}에서 출발${dep ? ' ' + dep : ''}\n${route}`;
    try {
      if (U.kakaoSend({
        objectType: 'feed',
        content: { title, description: desc, imageUrl: 'https://buddyplanner.kr/img/share.jpg', link: { mobileWebUrl: url, webUrl: url } },
        buttons: [
          { title: '내 일정 열기', link: { mobileWebUrl: url, webUrl: url } },
          { title: '앱 설치하기', link: { mobileWebUrl: url + '&get=app', webUrl: url + '&get=app' } }
        ]
      })) { U.toast("카톡에서 '나와의 채팅'을 골라 보내 주세요", 3000); return; }
    } catch (e) { console.warn('[나에게 보내기]', e); }
    U.shareOut({ title, text: `${title}\n${desc}\n\n👇 내 일정 열기\n${url}` });
  },

  installFromOffer() {
    const s = State.schedules[this._idx]; if (!s) return;
    const keep = 'r=' + this.pack(s);
    this._getApp = { keep, webUrl: 'https://buddyplanner.kr/?' + keep, sched: s };
    this.goStore();
  },

  showHow() {
    const s = State.schedules[this._idx]; if (!s) return;
    this.prepare(this._idx);
    const ios = !this.isAndroid();
    const kakao = this.inKakao();
    const label = this.label(s);
    const steps = (isIOS) => isIOS ? [
      kakao ? '아래 <b>사파리로 열기</b> 버튼 누르기 (카톡 안에서는 홈 화면 추가가 안 돼요)' : null,
      '주소창 옆 <b>≡ (또는 ···) 버튼</b> 누르기 · 아래에 <b>□↑</b> 버튼이 보이면 그걸 눌러도 돼요',
      '<b>공유</b> → 목록을 올려 <b>홈 화면에 추가</b> 누르기 (안 보이면 <b>더 보기</b> 안에 있어요)',
      `이름이 <b>${U.esc(label)}</b>로 들어가 있어요. <b>추가</b>를 누르면 끝!`
    ] : [
      kakao ? '카톡 안에서 열렸다면 오른쪽 위 <b>⋮ → 다른 브라우저로 열기</b> (크롬)' : null,
      '오른쪽 위 <b>⋮ 메뉴</b> 누르기',
      '<b>홈 화면에 추가</b> 누르기',
      `이름이 <b>${U.esc(label)}</b>로 들어가 있어요. <b>추가</b>를 누르면 끝!`
    ];
    const list = (isIOS) => {
      // 아이폰: 글 대신 화면 그림 + 빨간 표시 (카톡 안이면 먼저 사파리로 옮기는 단계만 글로)
      if (!isIOS && typeof HomeAddGuide !== 'undefined') {
        return (kakao ? `<p class="hg-kakao">먼저 맨 아래 <b>크롬으로 열기</b></p>` : '') + HomeAddGuide.htmlAndroid(s, label, this.iconURL(s));
      }
      if (isIOS && typeof HomeAddGuide !== 'undefined') {
        return (kakao ? `<p class="hg-kakao">먼저 맨 아래 <b>사파리로 열기</b></p>` : '')
          + HomeAddGuide.html(s, label, this.iconURL(s));
      }
      return steps(isIOS).filter(Boolean).map((t, i) => `<div class="ha-step"><span class="n">${i + 1}</span><p>${t}</p></div>`).join('');
    };
    this._sheet('ha-how', `
      <h3>홈 화면에 추가하기</h3>
      <div class="ha-tab"><button class="${ios ? 'on' : ''}" onclick="HomeAdd._tab(this,'i')">아이폰 (사파리)</button><button class="${ios ? '' : 'on'}" onclick="HomeAdd._tab(this,'a')">안드로이드 (크롬)</button></div>
      <div class="ha-steps" data-k="i" style="${ios ? '' : 'display:none'}">${list(true)}</div>
      <div class="ha-steps" data-k="a" style="${ios ? 'display:none' : ''}">${list(false)}</div>
      <div class="ha-prev" data-k="x" style="display:none"><img src="${this.iconURL(s)}" alt=""><div><b>${U.esc(label)}</b><small>이렇게 생긴 아이콘이 생겨요</small></div></div>
      ${kakao ? `<button class="ha-btn navy" onclick="HomeAdd.openExternal()">${ios ? '사파리로 열기' : '크롬으로 열기'}</button>` : ''}
      <button class="ha-later" onclick="HomeAdd.closeSheet()">닫기</button>
    `);
  },
  _tab(btn, k) {
    btn.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
    document.querySelectorAll('#ha-how .ha-steps, #ha-how .ha-prev').forEach(d => { d.style.display = d.dataset.k === k ? '' : 'none'; });
  },
  /** 카톡 안 브라우저 → 기본 브라우저로 (홈 화면 추가는 사파리·크롬에서만 됨) */
  openExternal() {
    let u = location.href;
    if (!/[?&]add=1\b/.test(u)) u += (u.indexOf('?') >= 0 ? '&' : '?') + 'add=1';
    // 안드로이드: 기본 브라우저(삼성 인터넷 등)가 아니라 크롬으로 (안내 그림이 크롬 기준)
    if (this.isAndroid()) { location.href = `intent://${u.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end`; return; }
    location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(u);
  },

  /* ── 3. 홈 화면 아이콘 준비: 이름 · 날짜 아이콘 · 열면 이 일정 ─────────── */
  label(s) {
    const d = new Date(s.date);
    // '오렌지듄스 영종' → '오렌지듄스', '스카이72 하늘코스' → '스카이72' (홈 화면 이름은 10~12자만 보임)
    const strip = (t) => t.replace(/(CC|C\.C\.?|컨트리클럽|골프클럽|골프장|GC|골프앤리조트|리조트)$/i, '');
    const words = String((s.course && s.course.name) || '라운딩').trim().split(/\s+/);
    let name = strip(words[0]);
    if (name.length < 2 && words[1]) name = strip(words[0] + words[1]);
    return `${d.getMonth() + 1}/${d.getDate()} ${name.slice(0, 7)}`;
  },

  iconURL(s) {
    if (this._icon && this._icon.k === s.date + s.teeOff) return this._icon.url;
    const d = new Date(s.date);
    const txt = `${d.getMonth() + 1}/${d.getDate()}`;
    const cv = document.createElement('canvas'); cv.width = cv.height = 512;
    const g = cv.getContext('2d');
    const img = document.getElementById('ha-icon-src');
    if (img && img.complete && img.naturalWidth) g.drawImage(img, 0, 0, 512, 512);
    else { g.fillStyle = '#16140f'; g.fillRect(0, 0, 512, 512); }
    g.fillStyle = '#10b981';
    const r = 40, x = 70, y = 360, w = 372, h = 110;
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill();
    g.fillStyle = '#fff'; g.font = '800 92px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 256, 418);
    let url = '';
    try { url = cv.toDataURL('image/png'); } catch (e) { url = 'icon-512.png'; }
    this._icon = { k: s.date + s.teeOff, url };
    return url;
  },

  /** 아이폰 홈 화면용: 날짜별로 미리 만들어 둔 진짜 PNG 파일 (tools/make-home-icons.py) */
  iconFile(s) {
    const d = new Date(s.date);
    return `https://buddyplanner.kr/img/homeicons/${d.getMonth() + 1}-${d.getDate()}.png`;
  },

  /** 일정을 주소에 담기 (서버 저장 없음) */
  pack(s) {
    const o = {
      v: 1, c: s.course && { n: s.course.name, a: s.course.addr || '', y: s.course.lat, x: s.course.lng, g: s.course.region || '' },
      d: new Date(s.date).toISOString(), t: s.teeOff, p: s.prepTime, tt: s.travelTime,
      sp: s.startPoint, sa: s.startAddress, sy: s.startLat, sx: s.startLng,
      m: s.hasMeal ? 1 : 0, md: s.mealDuration, mr: s.mealRestaurant && { n: s.mealRestaurant.name, y: s.mealRestaurant.lat, x: s.mealRestaurant.lng, dm: s.mealRestaurant.distMin || 0 },
      tr: s.travelToRestaurant || 0,
      mp: s.hasMeetingPoint && s.meetingPointObj ? { n: s.meetingPointObj.name, y: s.meetingPointObj.lat, x: s.meetingPointObj.lng } : null, tm: s.travelToMeeting || 0,
      pm: s.hasPostMeal && s.postMealRestaurant ? { n: s.postMealRestaurant.name, y: s.postMealRestaurant.lat, x: s.postMealRestaurant.lng } : null,
      rl: s.roundLength || '18', sm: s.showerMin, pd: s.hasPostMeal ? postMealMinOf(s) : undefined, am: s.afterMeet && s.afterMeet.mode !== 'asap' ? s.afterMeet : null
    };
    const b = btoa(unescape(encodeURIComponent(JSON.stringify(o))));
    return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },

  unpack(str) {
    try {
      let b = String(str).replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      const o = JSON.parse(decodeURIComponent(escape(atob(b))));
      if (!o || !o.c || !o.d) return null;
      const pt = (p) => p && p.n ? { name: p.n, lat: +p.y || 0, lng: +p.x || 0 } : null;
      const s = {
        course: { name: o.c.n, addr: o.c.a || '', lat: +o.c.y || 0, lng: +o.c.x || 0, region: o.c.g || '' },
        date: new Date(o.d), teeOff: o.t, prepTime: +o.p || 30, companions: [], travelTime: +o.tt || 60,
        hasMeal: !!o.m && !!o.mr, mealDuration: +o.md || 0, mealRestaurant: o.mr ? Object.assign(pt(o.mr), { distMin: +o.mr.dm || 0 }) : null,
        hasPostMeal: !!o.pm, postMealRestaurant: pt(o.pm), travelToRestaurant: +o.tr || 0,
        startPoint: o.sp || '집', startAddress: o.sa || '', startLat: +o.sy || 0, startLng: +o.sx || 0,
        hasMeetingPoint: !!o.mp, meetingPointObj: pt(o.mp), travelToMeeting: +o.tm || 0,
        groupCode: null, roundLength: o.rl || '18', showerMin: o.sm != null ? +o.sm : 30, postMealMin: postMealMinOf({ postMealMin: o.pd }), afterMeet: o.am && o.am.mode ? { mode: String(o.am.mode), time: String(o.am.time || '') } : { mode: 'asap', time: '' }
      };
      return App.sanitizeShared(s);
    } catch (e) { console.warn('[홈 화면 링크] 풀기 실패', e); return null; }
  },

  /** 홈 화면 아이콘으로 열었을 때: 저장된 같은 일정이 있으면 그걸, 없으면 다시 만들어서 타임라인 열기 */
  restore(str) {
    const s = this.unpack(str); if (!s) return false;
    // 이 기기에 같은 라운딩(같은 골프장·같은 날)이 이미 있으면 그걸 엶 — 아이콘 주소엔 '처음 저장할 때' 내용이 들어 있어서,
    // 그 뒤에 출발지·티오프를 바꾼 일정을 예전 내용으로 되돌리거나 하나 더 만들면 안 됨
    const key = (x) => `${String((x.course && x.course.name) || '').replace(/\s+/g, '')}|${new Date(x.date).toDateString()}`;
    let idx = -1;
    State.schedules.forEach((x, i) => { if (x && key(x) === key(s)) idx = i; });   // 여러 개면 가장 나중 것
    if (idx < 0) { State.addSchedule(s); idx = State.schedules.length - 1; }
    try { if (typeof Splash !== 'undefined') { clearTimeout(Splash.timeoutId); Splash.done = true; } } catch (e) { }
    App.viewTimeline(idx);
    this._idx = idx;
    // 사파리·크롬에서 연 경우: 사용자가 안내 없이 바로 '홈 화면에 추가'해도 이 일정 이름·아이콘으로 들어가게
    if (!U.isNativeApp() && !this.isStandalone()) { try { this.prepare(idx); } catch (e) { } }
    if (/[?&]get=app\b/.test(location.search) && !U.isNativeApp()) { setTimeout(() => this.installFromOffer(), 600); return true; }
    if (/[?&]add=1\b/.test(location.search) && !this.isStandalone()) setTimeout(() => this.offer(idx), 900);
    return true;
  },

  /** 홈 화면에 추가될 이름 · 아이콘 · 주소를 이 일정으로 바꿔 둠 */
  prepare(idx) {
    const s = State.schedules[idx]; if (!s) return;
    const label = this.label(s);
    const url = 'https://buddyplanner.kr/?r=' + this.pack(s);
    const icon = this.iconURL(s);
    try { history.replaceState(null, '', '/?r=' + this.pack(s)); } catch (e) { }
    document.title = label;
    const meta = (name, val) => { let m = document.querySelector(`meta[name="${name}"]`); if (!m) { m = document.createElement('meta'); m.name = name; document.head.appendChild(m); } m.content = val; };
    meta('apple-mobile-web-app-title', label);
    meta('application-name', label);
    document.querySelectorAll('link[rel="apple-touch-icon"]').forEach(l => l.remove());
    const file = this.iconFile(s);
    const l = document.createElement('link'); l.rel = 'apple-touch-icon'; l.href = file; document.head.appendChild(l);
    const li = document.createElement('link'); li.rel = 'icon'; li.sizes = '180x180'; li.type = 'image/png'; li.href = file; document.head.appendChild(li);
    // 아이폰·안드로이드 모두: 매니페스트가 있으면 그 이름(BuddyPlanner)·시작 주소(첫 화면=로그인)를 써 버림 → 떼어 냄
    if (this.isIOS() || this.isAndroid()) { document.querySelectorAll('link[rel="manifest"]').forEach(m => m.remove()); return; }
    try {
      const man = { name: label, short_name: label, start_url: url, scope: 'https://buddyplanner.kr/', display: 'standalone', background_color: '#ffffff', theme_color: '#ffffff',
        icons: [{ src: icon, sizes: '512x512', type: 'image/png' }] };
      const ml = this.isAndroid() ? null : document.querySelector('link[rel="manifest"]');
      if (ml) ml.href = 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify(man));
    } catch (e) { }
  },

  /* ── 공통: 아래에서 올라오는 창 ─────────────────── */
  _sheet(id, inner) {
    this.closeSheet();
    const bg = document.createElement('div');
    bg.className = 'ha-bg'; bg.id = 'ha-sheet-bg';
    bg.innerHTML = `<div class="ha-sheet" id="${id}">${inner}</div>`;
    bg.addEventListener('click', e => { if (e.target === bg) this.closeSheet(); });
    document.body.appendChild(bg);
    requestAnimationFrame(() => bg.classList.add('open'));
  },
  closeSheet() { const b = document.getElementById('ha-sheet-bg'); if (b) b.remove(); document.body.classList.remove('ha-guide'); }
};

try { HomeAdd.initInstall(); } catch (e) { }
