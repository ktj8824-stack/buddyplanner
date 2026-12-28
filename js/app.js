/* =========================================
   BuddyPlanner v2 — App Router
   ========================================= */

const App = {
  screens: ['home','calendar','register','timeline','restaurant','splash','onboarding','profile','upgrade','record','community','login','market','admin','raffle','ai','group'],

  /**
   * 아이폰 키보드: 키보드가 올라오면 보이는 영역이 줄어드는데, 가운데 뜨는 창은 그대로라
   * 입력칸이 화면 위로 밀려 사라짐 → 창을 '보이는 영역'에 맞춤
   */
  _fitKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const kb = (window.innerHeight - vv.height) > 120;   // 키보드가 올라온 상태
    document.querySelectorAll('.modal-bg').forEach(bg => {
      if (kb) {
        bg.classList.add('kb');
        bg.style.top = vv.offsetTop + 'px';
        bg.style.height = vv.height + 'px';
        bg.style.bottom = 'auto';
      } else if (bg.classList.contains('kb')) {
        bg.classList.remove('kb');
        bg.style.top = ''; bg.style.height = ''; bg.style.bottom = '';
      }
    });
  },

  init() {
    if (window.visualViewport) {
      const fit = () => this._fitKeyboard();
      window.visualViewport.addEventListener('resize', fit);
      window.visualViewport.addEventListener('scroll', fit);
    }
    // 아이폰: 키보드가 내려간 뒤 문서가 밀린 채 남으면 하단 메뉴가 떠 보임 → 제자리로
    document.addEventListener('focusout', () => {
      setTimeout(() => {
        const a = document.activeElement;
        if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
        if (window.scrollY || document.documentElement.scrollTop) window.scrollTo(0, 0);
      }, 120);
    });
    // 클라우드 동기화 준비 (설정이 없으면 아무 동작 안 함). 웹 카카오 로그인에서 돌아온 경우 그 정보를 받음
    const cloudRedirect = (typeof Cloud !== 'undefined') ? Cloud.init() : null;

    // 처음 설치 시에는 빈 일정으로 시작 (예전에는 지난 날짜의 예시 일정 2개가 들어갔음)
    if (!State.loadSchedules()) State.schedules = [];
    this.loadPreferences();
    // PRO 여부를 먼저 복원해야 PRO 회원에게 광고가 뜨지 않음
    Billing.loadCachedStatus();
    document.body.classList.toggle('is-pro', !!State.isPro);
    document.body.classList.toggle('is-promo', !State.isPro && typeof Billing !== 'undefined' && Billing.promoActive());   // 무료 기간: PRO 표시를 '무료'로
    this.renderNav();
    this.renderAdBanner();
    this.initRewardedAd();
    this.prepareInterstitialAd();
    
    const hasOnboarded = localStorage.getItem('bp_onboarded') === 'true';
    // 구글 플레이 결제(RevenueCat)로 실제 구독 상태 확인 (비동기)
    Billing.init();
    if (typeof Upgrade !== 'undefined' && !Billing.isNative()) setTimeout(() => Upgrade.handleReturn(), 600);   // 웹 결제(토스)에서 돌아온 경우

    // Automatically schedule alarms for today's events in the background
    Timeline.autoScheduleAllAlarms();
    
    // Capacitor Native DeepLink Event Listener
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
      try {
        // 12/24 실사용 점검: 안드로이드 '뒤로' 버튼(제스처)을 누르면 어느 화면에서든 앱이 바로 꺼지던 문제 → 창 닫기·이전 화면으로
        window.Capacitor.Plugins.App.addListener('backButton', () => App.handleBack());
        window.Capacitor.Plugins.App.addListener('appUrlOpen', (data) => {
          if (data && data.url) {
            console.log('🔗 DeepLink appUrlOpen triggered:', data.url);
            App._nativeUrl(data.url);
          }
        });
      } catch (e) {
        console.warn('Capacitor App listener setup warning:', e);
      }
    }

    // Check for shared schedule link on direct startup (웹 & 앱 구동 시)
    let hasShared = false;
    const initialSched = this.handleIncomingUrl(window.location.href);
    if (initialSched === 'group') {
      window.history.replaceState('', document.title, window.location.pathname);
      hasShared = true;
    } else if (initialSched) {
      window.history.replaceState('', document.title, window.location.pathname);
      hasShared = true;
    }

    // 12/19: 앱이 공유 링크(com.myB://share?… · buddyplanner://share?…)로 처음 켜진 경우 + 설치 후 첫 실행 이어받기
    if (U.isNativeApp()) {
      try {
        const A = window.Capacitor.Plugins.App;
        if (A && A.getLaunchUrl) A.getLaunchUrl().then(r => { if (r && r.url && /[?&](b|s|g)=/.test(r.url)) this._nativeUrl(r.url); }).catch(() => {});
      } catch (e) { }
      try { if (typeof HomeAdd !== 'undefined') HomeAdd.nativeFirstOpen(hasShared); } catch (e) { }
    }

    // 업데이트 전부터 로그인해 쓰던 사용자는 클라우드 세션이 없으므로 연결 안내 (하루 1회)
    if (!cloudRedirect && typeof Cloud !== 'undefined' && Cloud.isConfigured() && !Cloud.isSignedIn()
        && localStorage.getItem('bp_logged_in') === 'true') {
      setTimeout(() => this.offerCloudConnect(), 5000);
    }

    if (cloudRedirect) {
      // 웹 카카오 로그인 후 돌아옴 → 서버 데이터를 받아 로그인 완료
      Login.completeRedirectLogin(cloudRedirect);
    } else if (!hasShared) {
      // Start with splash screen
      this.navigate('splash');
    }

    // Register Service Worker for PWA (웹 환경 전용)
    if ('serviceWorker' in navigator && (!window.Capacitor || !window.Capacitor.isNativePlatform())) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
          .then(reg => console.log('Service Worker Registered!', reg.scope))
          .catch(err => console.log('Service Worker registration failed:', err));
      });
    }
  },

  /** 명조·둥근고딕 글꼴 파일 받아오기 (한 번만) */
  loadExtraFonts() {
    if (document.getElementById('bp-extra-fonts')) return;
    const link = document.createElement('link');
    link.id = 'bp-extra-fonts';
    link.href = 'https://fonts.googleapis.com/css2?family=Gowun+Dodum&family=Nanum+Myeongjo:wght@400;700&display=swap';
    link.rel = 'stylesheet';
    document.head.appendChild(link);
  },

  loadPreferences() {
    const font = localStorage.getItem('bp_font');
    if (font) {
      const fontStr = font === 'Pretendard' ? "'Pretendard Variable', 'Pretendard', sans-serif" : `'${font}', sans-serif`;
      document.documentElement.style.setProperty('--font-sans', fontStr);
      if (font !== 'Pretendard') this.loadExtraFonts();
    }
    const size = localStorage.getItem('bp_size');
    if (size) {
      let basePx = 16;
      if (size === 'small') basePx = 14;
      if (size === 'large') basePx = 18;
      document.documentElement.style.fontSize = basePx + 'px';
      document.documentElement.dataset.size = basePx >= 18 ? 'large' : basePx <= 14 ? 'small' : 'medium';   // 큰 글씨일 때 홈 카드 잘림 방지용
    }
    const home = localStorage.getItem('bp_home');
    const office = localStorage.getItem('bp_office');
    if (!State.userAddresses) State.userAddresses = { home: null, office: null };
    
    try {
      if (home) State.userAddresses.home = home.startsWith('{') ? JSON.parse(home) : { name: home, lat: 0, lng: 0 };
    } catch(e) { State.userAddresses.home = { name: home, lat: 0, lng: 0 }; }
    
    try {
      if (office) State.userAddresses.office = office.startsWith('{') ? JSON.parse(office) : { name: office, lat: 0, lng: 0 };
    } catch(e) { State.userAddresses.office = { name: office, lat: 0, lng: 0 }; }
  },

  /** 안드로이드 뒤로 버튼: ① 떠 있는 창 닫기 ② 이전 화면 ③ 홈이면 앱을 뒤로 보냄(끄지 않음) */
  handleBack() {
    const P = (window.Capacitor && window.Capacitor.Plugins) || {};
    const q = s => document.querySelector(s);
    try {
      if (q('#an-guide') && typeof AutoNav !== 'undefined') { AutoNav.closeGuide(); return; }
      if (q('#an-bg') && typeof AutoNav !== 'undefined') { AutoNav.cancel(); return; }
      if (q('#ha-sheet-bg') && typeof HomeAdd !== 'undefined') { HomeAdd.closeSheet(); return; }
      if (q('.v2-sc-overlay') && typeof Record !== 'undefined') { Record.closeRecordForm(); return; }
      if (q('#app-modal.open')) { this.closeModal(); return; }
      const ov = [...document.querySelectorAll('.modal-overlay, .modal-bg')].filter(e => !e.dataset.closing && (e.offsetParent || getComputedStyle(e).position === 'fixed')).pop();   // 닫히는 중인 창은 건너뜀
      if (ov) { ov.remove(); return; }
    } catch (e) { }
    const s = State.screen;
    if (['home', 'login', 'onboarding', 'splash'].includes(s)) { if (P.App && P.App.minimizeApp) P.App.minimizeApp().catch(() => { }); return; }
    if (s === 'register' && typeof Register !== 'undefined') { Register.leave(); return; }
    if (s === 'group' && typeof Club !== 'undefined' && Group.view === 'club') { Club.back(); return; }
    if (s === 'group' && typeof Group !== 'undefined' && Group.view !== 'list') { Group.openList(); return; }
    if (s === 'timeline') {
      const p = this.prevScreen;
      // 단체 일정에서 '내 일정에 등록'으로 만든 일정이면 그 단체 화면으로 (12/26 단체 점검)
      const cur = State.schedules && State.schedules[State.currentScheduleIdx];
      if (p === 'register' && cur && cur.groupCode && typeof Group !== 'undefined' && Group.openCode(cur.groupCode)) return;
      this.navigate(p && !['register', 'timeline', 'splash', 'login', 'onboarding'].includes(p) ? p : 'calendar'); return;
    }
    if (s === 'upgrade' || s === 'restaurant') { const p = this.prevScreen; this.navigate(p && p !== s && !['register', 'splash', 'login', 'onboarding'].includes(p) ? p : 'home'); return; }
    this.navigate('home');
  },

  navigate(name) {
    if (!this.screens.includes(name)) return;
    if (typeof AutoNav !== 'undefined' && AutoNav.closeGuide) AutoNav.closeGuide(true);   // 자동 길안내 가이드가 떠 있으면 닫고 이동
    if (State.screen && State.screen !== name) this.prevScreen = State.screen;
    if (name === 'community' && !this.COMMUNITY_OPEN) { U.toast('커뮤니티는 곧 오픈해요!'); return; }
    // 일정 수정 중 다른 화면으로 나가면 수정 상태를 끝냄 (다음 '일정등록'이 새 일정으로 열리게)
    if (name !== 'register' && typeof Register !== 'undefined') Register.editIdx = null;
    this.screens.forEach(s => { const el=U.$(`#screen-${s}`); if(el)el.classList.remove('active'); });
    let target = U.$(`#screen-${name}`);
    if (!target) {
      target = U.el('div', 'screen');
      target.id = `screen-${name}`;
      const appContainer = U.$('#app');
      if (appContainer) appContainer.appendChild(target);
    }
    if (target) {
      target.classList.add('active');
      switch(name) {
        case 'home': Home.init(); break;
        case 'calendar': Calendar.init(); break;
        case 'register': Register.init(); break;
        case 'timeline': Timeline.init(); break;
        case 'restaurant': Restaurant.init(); break;
        case 'splash': Splash.init(); break;
        case 'onboarding': Onboarding.init(); break;
        case 'profile': Profile.render(); break;
        case 'upgrade': Upgrade.init(); break;
        case 'record': Record.init(); break;
        case 'community': Community.init(); break;
        case 'login': Login.init(); break;
        case 'market': Market.init(); break;
        case 'admin': Admin.init(); break;
        case 'raffle': Raffle.init(); break;
        case 'ai': AI.init(); break;
        case 'group': Group.init(); break;
      }
    }
    this.updateNav(['timeline', 'register'].includes(name) ? 'calendar' : name);
    
    const hideHeaderScreens = ['calendar', 'market', 'community', 'record', 'profile', 'splash', 'onboarding', 'login', 'timeline', 'register', 'restaurant', 'raffle', 'upgrade', 'admin', 'group'];
    const nav = U.$('#top-header');
    if (nav) {
      if (hideHeaderScreens.includes(name)) {
        nav.style.display = 'none';
      } else {
        nav.style.display = 'flex';
      }
    }

    const bottomNav = U.$('#gnb');
    if (bottomNav) {
      if (name === 'splash' || name === 'onboarding' || name === 'login' || name === 'register') {
        bottomNav.style.display = 'none';
      } else {
        bottomNav.style.display = 'flex';
      }
    }
    
    const adBanner = U.$('#adfit-banner-wrap');
    // PRO 회원은 광고 제거
    const shouldHideBanner = this.bannerHiddenOn(name);

    // 광고 배너가 보이는 화면은 하단 여백을 늘려 마지막 내용이 가려지지 않게
    document.body.classList.toggle('ad-visible', !shouldHideBanner);

    // 웹 환경 (AdFit) 배너 토글
    if (adBanner) {
      if (shouldHideBanner) {
        adBanner.style.display = 'none';
      } else {
        adBanner.style.display = 'flex';
      }
    }

    // 모바일 네이티브 (AdMob) 배너 토글
    if (window.Capacitor && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins.AdMob) {
      if (shouldHideBanner) {
        window.Capacitor.Plugins.AdMob.hideBanner().catch(e=>console.error('AdMob hide Error',e));
      } else {
        // 이미 렌더링 된 상태라면 다시 show 호출
        window.Capacitor.Plugins.AdMob.resumeBanner().catch(e=>console.error('AdMob resume Error',e));
      }
    }
    
    State.screen = name;
    // 시작 화면에서 미뤄 둔 배너는 광고 보이는 화면에 처음 왔을 때 띄움
    if (!shouldHideBanner && this._bannerPending && !this.adMobActive) this.renderAdBanner();
    window.scrollTo(0,0);
    // 화면 안에서 스크롤하므로 화면을 바꿀 때 맨 위로
    const act = U.$(`#screen-${name}`);
    if (act) { act.scrollTop = 0; act.querySelectorAll('.v2-scroll, .screen-scroll').forEach(x => { x.scrollTop = 0; }); }
  },

  viewTimeline(idx) {
    State.currentScheduleIdx = idx;
    this.navigate('timeline');
  },

  renderNav() {
    if (U.$('#top-header')) return; // Prevent duplicate injection
    
    const nav = U.el('header','top-header');
    nav.id = 'top-header';
    nav.innerHTML = `
      <div class="top-nav-left" style="display:flex; align-items:center; cursor:pointer;" onclick="App.navigate('home')">
        <div class="glounge-brand-logo">
          <img src="img/buddybirdie_app_icon.png" class="brand-logo-icon" alt="" />
          BuddyPlanner
          <span class="glounge-brand-badge" id="nav-pro-badge" style="${State.isPro ? '' : 'display:none'}">PRO</span>
        </div>
      </div>
      <div class="top-nav-right glounge-nav-actions" style="display:flex; align-items:center; gap:16px; margin-left:auto;">
        <!-- 전체 메뉴: 하단 탭에 없는 화면(커뮤니티, 마켓, 맛집, PRO) -->
        <button class="glounge-icon-btn" onclick="App.openMenu()" aria-label="전체 메뉴">
          <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" stroke-width="2.2" fill="none">
            <line x1="3" y1="7" x2="21" y2="7"></line>
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="17" x2="21" y2="17"></line>
          </svg>
        </button>
      </div>
    `;
    U.$('#app').prepend(nav);

    const bottomNav = U.el('nav','bottom-nav');
    bottomNav.id = 'gnb';
    bottomNav.innerHTML = `
      <button class="gnb-item" data-s="home" onclick="App.navigate('home')">
        <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="1.8" fill="none"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>
        <span class="nav-label">홈</span>
      </button>
      <button class="gnb-item" data-s="calendar" onclick="App.navigate('calendar')">
        <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
        <span class="nav-label">일정</span>
      </button>
      <button class="gnb-item gnb-item-ai" data-s="ai" onclick="App.navigate('ai')">
        <div class="gnb-ai-btn-bubble"><b class="pro-tag">PRO</b>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
          </svg>
        </div>
        <span class="nav-label ai-label">버디 AI</span>
      </button>
      <button class="gnb-item" data-s="record" onclick="App.navigate('record')">
        <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="1.8" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
        <span class="nav-label">기록</span>
      </button>
      <button class="gnb-item" data-s="profile" onclick="App.navigate('profile')">
        <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="1.8" fill="none"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
        <span class="nav-label">마이</span>
      </button>
    `;
    U.$('#app').appendChild(bottomNav);
  },

  // 카카오 AdFit 광고 단위 ID (발급 후 교체)
  ADFIT_UNIT_ID: 'DAN-XXXXXXXXXXXXXXXX',

  // 구글 애드몹 광고 단위 (실제). 애드몹 번호는 앱마다 따로라 안드로이드·아이폰을 나눔
  //  안드로이드 앱 ~8134724002 / 아이폰 앱 ~9216384071 (2026-11-15 추가)
  ADMOB_IDS: {
    android: { banner: 'ca-app-pub-6195996093323539/4522782054', interstitial: 'ca-app-pub-6195996093323539/7047651850', reward: 'ca-app-pub-6195996093323539/4620360062' },
    ios:     { banner: 'ca-app-pub-6195996093323539/3385472892', interstitial: 'ca-app-pub-6195996093323539/6231303094', reward: 'ca-app-pub-6195996093323539/2072391229' },
  },
  _admobIds() {
    let p = 'android';
    try { p = window.Capacitor && window.Capacitor.getPlatform ? window.Capacitor.getPlatform() : 'android'; } catch (e) { }
    return this.ADMOB_IDS[p === 'ios' ? 'ios' : 'android'];
  },
  get ADMOB_BANNER_ID() { return this._admobIds().banner; },
  get ADMOB_INTERSTITIAL_ID() { return this._admobIds().interstitial; },
  get ADMOB_REWARD_ID() { return this._admobIds().reward; },

  /** 아이폰: 광고를 처음 띄우기 전에 '추적 허용'을 한 번 물음 (허용 안 해도 광고는 나옴, 맞춤 광고만 꺼짐) */
  async _askTrackingOnce(AdMob) {
    try {
      if (this._attAsked) return; this._attAsked = true;
      if (!(window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'ios')) return;
      if (!AdMob.trackingAuthorizationStatus || !AdMob.requestTrackingAuthorization) return;
      const st = await AdMob.trackingAuthorizationStatus();
      if (st && st.status === 'notDetermined') await AdMob.requestTrackingAuthorization();
    } catch (e) { /* 물어보지 못해도 광고는 그대로 */ }
  },

  // 커뮤니티 공개 여부 (false면 메뉴·홈 바로가기에서 숨기고 이동도 막음)
  COMMUNITY_OPEN: true,

  /** 상단 ≡ 전체 메뉴: 하단 탭에 없는 화면으로 이동 */
  openMenu() {
    const items = [
      ...(this.COMMUNITY_OPEN ? [{ s: 'community', img: 'community', bg: '#faf5ff', name: '버디 커뮤니티', desc: '조인 모집 · 라운딩 후기' }] : []),
      { s: 'market', img: 'market', bg: '#ecfeff', name: '버디 마켓', desc: '골프용품 · 차량용품' },
      { s: 'raffle', img: 'raffle', bg: '#fdf2f8', name: '럭키드로우', desc: '무료 포인트로 경품 응모' },
      { s: 'restaurant', img: 'restaurant', bg: '#fff7ed', name: '추천 맛집', desc: '골프장 근처 식당' },
      { s: 'upgrade', icon: '👑', bg: '#fef9c3', name: 'BuddyPlanner PRO', desc: State.isPro ? 'PRO 이용 중' : (Billing.promoActive() ? `출시 기념 · ${Billing.promoText()}` : 'AI 비서 · 단체 등록 · 광고 제거') }
    ];
    this.showModal('전체 메뉴', `
      <div class="menu-sheet">
        ${items.map(i => `
          <button class="menu-sheet-item" onclick="App.closeModal(); App.navigate('${i.s}')">
            <span class="menu-sheet-icon" style="background:${i.bg}">${i.img ? `<img src="img/icons/${i.img}.png?v=1" alt="">` : i.icon}</span>
            <span class="menu-sheet-text"><b>${i.name}</b><small>${i.desc}</small></span>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg>
          </button>`).join('')}
      </div>`);
  },

  /** 기존 사용자: 데이터를 지우지 않고 다시 로그인해 클라우드 백업을 켜도록 안내 */
  offerCloudConnect() {
    const today = new Date().toDateString();
    if (localStorage.getItem('bp_cloud_offer_day') === today) return;
    if (['splash', 'login', 'onboarding'].indexOf(State.screen) >= 0) return;
    localStorage.setItem('bp_cloud_offer_day', today);
    this.showModal('다시 로그인해 주세요', `
      <div class="pay-success" style="padding-top:var(--sp-2);">
        <p>이제 일정과 라운딩 기록을 클라우드에 안전하게 보관할 수 있어요.<br>
        폰을 바꿔도 같은 계정으로 로그인하면 그대로 불러와요.<br><br>
        한 번만 다시 로그인하면 이 기기의 데이터가 그대로 올라가요.</p>
        <button class="btn-primary" style="width:100%; margin-bottom:var(--sp-2);" onclick="App.closeModal(); App.navigate('login');">다시 로그인하고 백업 켜기</button>
        <button class="btn-ghost" style="width:100%;" onclick="App.closeModal();">나중에</button>
      </div>`);
  },

  /**
   * 테스트 광고 여부. 개발 중 실제 광고를 노출·클릭하면 애드몹 정책 위반이므로
   * 설정이 없으면 테스트 모드로 동작합니다. 출시 빌드는 config.js에서 ADS_TEST_MODE: false.
   */
  adsTestMode() {
    return (window.APP_CONFIG || {}).ADS_TEST_MODE !== false;
  },

  /** 구독 상태가 바뀌었을 때 광고 표시를 맞춤 (Billing에서 호출) */
  applyProStatus() {
    document.body.classList.toggle('is-pro', !!State.isPro);
    document.body.classList.toggle('is-promo', !State.isPro && typeof Billing !== 'undefined' && Billing.promoActive());   // 무료 기간: PRO 표시를 '무료'로
    const badge = U.$('#nav-pro-badge');
    if (badge) badge.style.display = State.isPro ? '' : 'none';
    const adfit = U.$('#adfit-banner-wrap');
    const AdMob = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AdMob;
    if (State.isPro) {
      document.body.classList.remove('ad-visible');
      if (adfit) adfit.style.display = 'none';
      if (AdMob && this.adMobActive) {
        AdMob.removeBanner().catch(e => console.warn('AdMob remove Error', e));
        this.adMobActive = false; document.body.classList.remove('has-admob');
      }
    } else {
      this.renderAdBanner();
      this.prepareInterstitialAd();
    }
  },

  async prepareInterstitialAd() {
    if (State.isPro) return;
    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
      if (!window.Capacitor.Plugins.AdMob) {
        window.Capacitor.Plugins.AdMob = window.Capacitor.registerPlugin('AdMob');
      }
      const AdMob = window.Capacitor.Plugins.AdMob;
      if (AdMob) {
        try {
          await this._askTrackingOnce(AdMob);
          await AdMob.prepareInterstitial({
            adId: this.ADMOB_INTERSTITIAL_ID,
            isTesting: App.adsTestMode()
          });
        } catch (e) {
          console.warn('AdMob Prepare Interstitial Warn:', e);
        }
      }
    }
  },

  /** 새 일정을 만들 때마다 전면 광고 (12/04 대표 결정: 첫 일정·하루 한 번 제한 없앰, 일정을 고칠 때는 안 나옴)
   *  알람 켜기 안내가 먼저 뜨므로 잠깐 뒤에 보여 줌 */
  maybeInterstitialAfterCreate() {
    setTimeout(() => this.showInterstitialAd(), 900);
  },

  async showInterstitialAd() {
    if (State.isPro) return; // PRO 회원은 전면 광고 없음
    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
      if (!window.Capacitor.Plugins.AdMob) {
        window.Capacitor.Plugins.AdMob = window.Capacitor.registerPlugin('AdMob');
      }
      const AdMob = window.Capacitor.Plugins.AdMob;
      if (AdMob) {
        try {
          await AdMob.showInterstitial();
          // 표시 후 다음 전환을 위해 백그라운드에서 재준비
          this.prepareInterstitialAd();
        } catch (e) {
          console.warn('AdMob Show Interstitial Warn:', e);
          this.prepareInterstitialAd();
        }
      }
    }
  },

  async initRewardedAd() {
    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
      if (!window.Capacitor.Plugins.AdMob) {
        window.Capacitor.Plugins.AdMob = window.Capacitor.registerPlugin('AdMob');
      }
      const AdMob = window.Capacitor.Plugins.AdMob;
      if (AdMob) {
        try {
          // 리워드 지급 이벤트 리스너 등록
          // 광고를 끝까지 보면 서버에 적립 요청 (포인트는 서버 장부가 기준)
          AdMob.addListener('onRewardedVideoAdReward', () => {
            if (typeof Points !== 'undefined') Points.onAdRewarded();
          });
        } catch (e) {
          console.error('AdMob Rewarded Listener Error:', e);
        }
      }
    }
  },

  /** 배너 광고를 숨기는 화면 (시작·로그인·설정 화면 등) 또는 PRO */
  // 일정 등록 화면: 입력칸·'스마트 플랜 만들기' 버튼 바로 아래라 잘못 누르기 쉬움 → 숨김
  BANNER_HIDDEN_SCREENS: ['splash', 'onboarding', 'profile', 'login', 'admin', 'ai', 'upgrade', 'register'],   // 11/30: 커뮤니티·기록에도 광고
  /** 앱 광고(네이티브 배너)는 화면 위에 따로 그려져서 아래에서 올라오는 창(스코어 입력·확인 창 등)을 가림
   *  → 창이 열려 있는 동안 광고를 숨기고, 닫히면 다시 보임 */
  _watchOverlays() {
    if (this._ovWatch || !window.MutationObserver) return;
    const AdMob = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AdMob;
    if (!AdMob) return;
    let hidden = false, t = null;
    const check = () => {
      // 12/20: 길안내 창(an-bg)·설치 안내(ha-bg) 등 body에 바로 붙는 전체 화면 창도 모두 (광고 아래로 버튼이 가려지던 문제)
      const big = () => [...document.body.children].some(el => {
        if (el.id === 'app' || /^(SCRIPT|STYLE|LINK)$/.test(el.tagName) || el.classList.contains('toast')) return false;
        const cs = getComputedStyle(el);
        return cs.position === 'fixed' && cs.display !== 'none' && cs.visibility !== 'hidden' && el.offsetHeight >= window.innerHeight * 0.6;
      });
      const open = !!document.querySelector('.modal-bg, .modal-overlay, .v2-alarm, #an-bg, .ha-bg, #an-guide') || big();
      const want = open || this.bannerHiddenOn(State.screen);
      if (open && !hidden) { hidden = true; AdMob.hideBanner().catch(() => { }); }
      else if (!open && hidden) { hidden = false; if (!want) AdMob.resumeBanner().catch(() => { }); }
    };
    this._ovWatch = new MutationObserver(() => { clearTimeout(t); t = setTimeout(check, 60); });
    this._ovWatch.observe(document.body, { childList: true });
  },

  bannerHiddenOn(name) {
    return State.isPro || !name || this.BANNER_HIDDEN_SCREENS.includes(name);
  },

  async renderAdBanner() {
    if (State.isPro) return; // PRO 회원은 배너 광고 없음
    // 모바일(Capacitor) 네이티브 환경인 경우 구글 애드몹 사용
    if (window.Capacitor && window.Capacitor.isNativePlatform()) {
      if (!window.Capacitor.Plugins.AdMob) {
        window.Capacitor.Plugins.AdMob = window.Capacitor.registerPlugin('AdMob');
      }
      const AdMob = window.Capacitor.Plugins.AdMob;
      if (AdMob) {
        try {
          if (!this._admobInit) { await this._askTrackingOnce(AdMob); await AdMob.initialize({}); this._admobInit = true; }
          // 시작 화면·로그인 등 광고를 숨기는 화면에서는 띄우지 않고, 광고 보이는 화면으로 처음 갈 때 띄움
          if (this.bannerHiddenOn(State.screen)) { this._bannerPending = true; return; }
          this._bannerPending = false;
          
          // 하단 네비게이션 바 높이만큼 margin-bottom 설정 (네비바 바로 위에 표시)
          // CSS variables(--nav-h)나 안전 영역 등을 고려해 대략 60px ~ 70px 정도 띄웁니다.
          // 메뉴를 내린 만큼(아이폰 홈 표시줄 여백 - 20px) 배너도 같이 내림
          let lowered = 0;
          try {
            const probe = document.createElement('div');
            probe.style.cssText = 'position:fixed;visibility:hidden;height:env(safe-area-inset-bottom,0px)';
            document.body.appendChild(probe);
            lowered = Math.min(20, probe.getBoundingClientRect().height || 0); probe.remove();
          } catch (e) {}
          // 11/30: 가운데 '버디 AI' 버튼이 메뉴 위로 22px 솟아 있어 광고가 버튼을 덮었음 → 그만큼(+여유 6px) 더 띄움
          const bottomMargin = Math.round(65 - lowered + 28); 
          
          const options = {
            adId: this.ADMOB_BANNER_ID,
            adSize: 'ADAPTIVE_BANNER', // 11/30: 화면 가로를 꽉 채우는 적응형 배너 (높이는 기기마다 약 50~60)
            position: 'BOTTOM_CENTER', // BannerAdPosition.BOTTOM_CENTER
            margin: bottomMargin,
            isTesting: App.adsTestMode()
          };
          // 적응형 배너는 높이가 기기마다 달라서, 실제 높이를 받아 아래 버튼·여백을 맞춤
          if (!this._bannerSizeL && AdMob.addListener) {
            this._bannerSizeL = true;
            try { AdMob.addListener('bannerAdSizeChanged', (info) => { const h = Number(info && info.height) || 50; document.documentElement.style.setProperty('--admob-h', (bottomMargin + h) + 'px'); }); } catch (e) { }
          }
          await AdMob.showBanner(options);
          this._watchOverlays();
          // 광고 준비가 끝나는 사이 시작 화면 등 광고를 숨기는 화면으로 와 있으면 바로 숨김
          // (예전엔 준비가 늦게 끝나 시작 화면에 광고가 떠 있었음)
          if (this.bannerHiddenOn(State.screen)) AdMob.hideBanner().catch(() => { });
          
          // 전역 광고 상태 저장 (앱 전환 시 숨김/보임 처리용)
          this.adMobActive = true;
          // 아래 고정 버튼(새 라운딩 등록의 '스마트 플랜 만들기' 등)이 광고에 가리지 않게 광고 높이만큼 올림
          document.documentElement.style.setProperty('--admob-h', (bottomMargin + 50) + 'px');
          document.body.classList.add('has-admob');
          return;
        } catch (e) {
          console.error('AdMob Init/Show Error:', e);
        }
      }
    }

    // 네이티브가 아닌 경우(웹)이거나 애드몹 초기화 실패 시 기존 카카오 AdFit 실행 (옵션)
    // AdFit 광고 단위를 아직 발급받지 않았으면(예시 ID) 빈 검은 띠가 화면을 가리므로 표시하지 않음
    if (!this.ADFIT_UNIT_ID || /X{4}/.test(this.ADFIT_UNIT_ID)) return;
    // 이미 광고 있으면 중복 생성 방지
    if (U.$('#adfit-banner-wrap')) return;

    const wrap = U.el('div', '');
    wrap.id = 'adfit-banner-wrap';
    wrap.style.cssText = `
      position: fixed;
      bottom: calc(var(--nav-h) + env(safe-area-inset-bottom, 0px));
      left: 50%;
      transform: translateX(-50%);
      width: 100%;
      max-width: var(--app-w);
      z-index: 999;
      display: flex;
      justify-content: center;
      align-items: center;
      background: rgba(10,10,15,0.95);
      backdrop-filter: blur(10px);
      border-top: 1px solid rgba(255,255,255,0.08);
      padding: 6px 0;
      min-height: 62px;
    `;

    // AdFit 스크립트 삽입
    const ins = document.createElement('ins');
    ins.className = 'kakao_ad_area';
    ins.style.cssText = 'display:none;';
    ins.setAttribute('data-ad-unit', this.ADFIT_UNIT_ID);
    ins.setAttribute('data-ad-width', '320');
    ins.setAttribute('data-ad-height', '50');

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = '//t1.daumcdn.net/kas/static/ba.min.js';
    script.async = true;

    wrap.appendChild(ins);
    wrap.appendChild(script);
    document.body.appendChild(wrap);


    // 광고 영역만큼 하단 여백 추가
    document.documentElement.style.setProperty('--ad-banner-height', '62px');
  },


  updateNav(name) {
    U.$$('.gnb-item').forEach(i => i.classList.toggle('active', i.dataset.s === name));
  },

  /** @param {number} [schedIdx] 특정 일정의 골프장 날씨 (없으면 가장 가까운 예정 라운딩) */
  async showWeather(schedIdx) {
    let targetName = '서울특별시 강남구';
    let targetLat = 37.4979;
    let targetLng = 127.0276;
    let roundSched = null;
    const picked = (typeof schedIdx === 'number') ? State.schedules[schedIdx] : null;

    if (picked && picked.course && picked.course.lat && picked.course.lng) {
      targetName = picked.course.name;
      targetLat = picked.course.lat;
      targetLng = picked.course.lng;
      const now = new Date();
      // 지난 일정이면 당일 예보는 표시하지 않음
      if (new Date(picked.date) >= new Date(now.getFullYear(), now.getMonth(), now.getDate())) roundSched = picked;
    } else if (State.schedules && State.schedules.length > 0) {
      const now = new Date();
      const futureScheds = State.schedules
        .filter(s => s && s.date && new Date(s.date) >= new Date(now.getFullYear(), now.getMonth(), now.getDate()))
        .sort((a,b) => new Date(a.date) - new Date(b.date));
      roundSched = futureScheds[0] || null;
      const targetSched = roundSched || State.schedules[State.currentScheduleIdx] || State.schedules[0];
      if (targetSched && targetSched.course && targetSched.course.lat && targetSched.course.lng) {
        targetName = targetSched.course.name;
        targetLat = targetSched.course.lat;
        targetLng = targetSched.course.lng;
      }
    }
    const safeName = U.esc(targetName);

    const wxBg = this.showModal('골프장 날씨', `
      <div style="padding: 32px 16px; text-align: center; color: var(--text-300); font-weight:600;">
        <div class="u-ico-big" style="background:none;">${U.ico('signal', 30)}</div>
        <div style="font-size:15px; color:var(--text-100); margin-bottom:4px;">${safeName}</div>
        <div style="font-size:13px; color:var(--text-400);">기상 데이터를 불러오는 중입니다...</div>
      </div>
    `);

    // 2. 현재 날씨 + (PRO) 라운딩 당일 예보를 함께 조회
    const [weather, forecast] = await Promise.all([
      WeatherAPI.fetchWeather(targetLat, targetLng),
      (roundSched && Billing.hasPro())
        ? WeatherAPI.fetchRoundForecast(targetLat, targetLng, roundSched.date, roundSched.teeOff)
        : Promise.resolve(null)
    ]);

    // 12/26: 방금 띄운 창에 채움 (닫히는 중인 이전 창을 잡아 새 창이 '불러오는 중'에 멈추던 문제 — '다시 시도'·빨리 다시 열기)
    const bg = wxBg;
    if (!bg || !bg.isConnected) return;
    const list = bg.querySelector('.modal-list');
    if (!list) return;

    // 조회 실패 시 가짜 날씨 대신 안내 표시
    const currentHTML = weather ? `
          <div style="display:flex; align-items:center; gap:20px; margin-top:4px;">
            <div style="font-size:60px; filter:drop-shadow(0 4px 10px rgba(0,0,0,0.15));">${weather.weatherIcon}</div>
            <div style="display:flex; flex-direction:column; align-items:flex-start;">
              <div style="font-size:12px; font-weight:700; color:var(--text-400);">지금 날씨</div>
              <div style="font-size:38px; font-weight:900; color:var(--text-900); font-family:'Montserrat', sans-serif; line-height:1;">
                ${weather.temp}<span style="font-size:22px; color:var(--text-300); font-weight:600;">°C</span>
              </div>
              <div style="font-size:16px; font-weight:700; color:var(--text-100); margin-top:4px;">${weather.weatherText}</div>
            </div>
          </div>

          <div style="width:100%; display:flex; justify-content:space-around; background:var(--bg-sub, #f9fafb); border:1px solid var(--border-default); border-radius:16px; padding:16px 8px; margin-top:4px;">
            <div style="display:flex; flex-direction:column; align-items:center; gap:4px; flex:1;">
              <span style="font-size:12px; color:var(--text-400); font-weight:600;">체감 온도</span>
              <span style="font-size:15px; color:var(--text-100); font-weight:800;">${weather.feelsLike}°C</span>
            </div>
            <div style="width:1px; background:var(--border-default);"></div>
            <div style="display:flex; flex-direction:column; align-items:center; gap:4px; flex:1;">
              <span style="font-size:12px; color:var(--text-400); font-weight:600;">바람 (풍속)</span>
              <span style="font-size:15px; color:${weather.windSpeed >= 4 ? '#ef4444' : 'var(--text-100)'}; font-weight:800;">${weather.windSpeed} m/s</span>
            </div>
            <div style="width:1px; background:var(--border-default);"></div>
            <div style="display:flex; flex-direction:column; align-items:center; gap:4px; flex:1;">
              <span style="font-size:12px; color:var(--text-400); font-weight:600;">습도</span>
              <span style="font-size:15px; color:var(--text-100); font-weight:800;">${weather.humidity}%</span>
            </div>
          </div>` : (forecast && forecast.hours)
          // 12/26 제안 4: 당일 예보는 잘 받았는데 '지금 날씨'만 실패 → 큰 '연결 확인' 대신 작게 한 줄
          ? `<div class="wx-note">지금 날씨는 잠시 못 받아왔어요. 아래 당일 예보는 정상이에요.</div>`
          : `<div class="wx-empty">${navigator.onLine === false ? '인터넷이 끊겨 있어요.<br>연결을 확인한 뒤 다시 시도해 주세요.' : '날씨 정보를 잠시 못 받아왔어요.<br>조금 뒤 다시 시도해 주세요.'}
              <button type="button" class="wx-retry" onclick="App.showWeather(${Number.isInteger(schedIdx) ? schedIdx : ''})">다시 시도</button></div>`;

    list.innerHTML = `
        <div style="padding: 16px; display:flex; flex-direction:column; align-items:center; gap:16px;">
          <div style="font-size:13px; font-weight:700; color:var(--text-400); background:rgba(0,0,0,0.04); padding:6px 14px; border-radius:12px; display:flex; align-items:center; gap:6px;">
            <span style="display:flex;">${U.ico('pin', 14)}</span> <span>${safeName}</span>
          </div>
          ${currentHTML}
          ${roundSched && !(!weather && Billing.hasPro() && !(forecast && (forecast.hours || forecast.tooFar))) ? this.roundForecastHTML(roundSched, forecast) : ''}
          <button class="btn btn-primary" style="width:100%; margin-top:8px;" onclick="App.closeModal()">확인</button>
        </div>
      `;
  },

  /** 라운딩 당일 예보 영역 (PRO 전용) */
  roundForecastHTML(sched, forecast) {
    const d = new Date(sched.date);
    const title = `${U.ico('flag', 14)} 라운딩 당일 예보 · ${d.getMonth() + 1}/${d.getDate()} ${U.esc(sched.teeOff || '')} 티오프`;

    if (!Billing.hasPro()) {
      return `
          <div class="wx-round is-locked">
            <div class="wx-round-title">${title}</div>
            <p>PRO 회원은 라운딩 당일 티오프 시간대의 기온·강수 확률·바람을<br>최대 ${WeatherAPI.FORECAST_DAYS}일 전부터 미리 볼 수 있어요.</p>
            <button class="btn-primary" style="width:100%;" onclick="App.closeModal(); App.navigate('upgrade');">PRO로 당일 예보 보기</button>
          </div>`;
    }
    if (forecast && forecast.tooFar) {
      return `
          <div class="wx-round">
            <div class="wx-round-title">${title}</div>
            <p>예보는 라운딩 ${WeatherAPI.FORECAST_DAYS}일 전부터 볼 수 있어요. (${forecast.daysLeft}일 뒤 공개)</p>
          </div>`;
    }
    if (!forecast || !forecast.hours) {
      return `
          <div class="wx-round">
            <div class="wx-round-title">${title}</div>
            <p>예보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
          </div>`;
    }
    return `
          <div class="wx-round">
            <div class="wx-round-title">${title}</div>
            <div class="wx-hours">
              ${forecast.hours.map(h => `
                <div class="wx-hour">
                  <span class="wx-hour-label">${h.label}</span>
                  <span class="wx-hour-time">${h.time}</span>
                  <span class="wx-hour-icon">${h.icon}</span>
                  <span class="wx-hour-temp">${h.temp}°</span>
                  <span class="wx-hour-meta ${h.pop >= 60 ? 'is-warn' : ''}">☔ ${h.pop}%</span>
                  <span class="wx-hour-meta ${h.wind >= 5 ? 'is-warn' : ''}">💨 ${h.wind}m/s</span>
                </div>`).join('')}
            </div>
            <div class="wx-advice">${forecast.advice}</div>
          </div>`;
  },

  showModal(title, content) {
    this.closeModal();
    const bg = U.el('div','modal-bg');
    bg.id = 'app-modal';
    bg.innerHTML = `<div class="modal-panel"><div class="modal-handle"></div><h3 class="modal-title">${title}</h3><div class="modal-list">${content}</div></div>`;
    document.body.appendChild(bg);
    this._fitKeyboard();
    bg.addEventListener('click', e => { if (e.target===bg && !bg.dataset.busy) this.closeModal(); });
    requestAnimationFrame(() => bg.classList.add('open'));
    return bg;
  },

  /**
   * 앱 안의 확인 창 (브라우저 기본 confirm 대신 — 일부 웹뷰에서는 기본 창이 안 떠요)
   * opts: { ok, cancel, busyText } — busyText가 있으면 확인을 누른 뒤 창을 닫지 않고
   *       버튼에 진행 문구를 보여 줍니다. 작업이 끝나면 부르는 쪽에서 App.closeModal().
   */
  ask(title, message, opts = {}) {
    return new Promise(resolve => {
      let done = false;
      const finish = (v) => { if (done) return; done = true; resolve(v); };
      const bg = this.showModal(U.esc(title), `
        <div class="pay-success" style="padding-top:var(--sp-2);">
          ${message ? `<p>${message}</p>` : ''}
          <button class="btn-primary${(opts.danger || /삭제|탈퇴|지우/.test(opts.ok || '')) ? ' btn-danger' : ''}" id="app-ask-ok" style="width:100%; margin-bottom:var(--sp-2);">${U.esc(opts.ok || '확인')}</button>
          <button class="btn-ghost" id="app-ask-cancel" style="width:100%;">${U.esc(opts.cancel || '취소')}</button>
        </div>`);
      // 방금 띄운 창 안에서 찾음 (닫히는 중인 이전 창과 헷갈리지 않게)
      const okBtn = bg.querySelector('#app-ask-ok'), cancelBtn = bg.querySelector('#app-ask-cancel');
      okBtn.onclick = () => {
        if (done) return;
        if (opts.busyText) {
          okBtn.disabled = true; cancelBtn.disabled = true;
          okBtn.textContent = opts.busyText;
          okBtn.style.opacity = '0.7';
          bg.dataset.busy = '1';
        } else this.closeModal();
        finish(true);
      };
      cancelBtn.onclick = () => { this.closeModal(); finish(false); };
      bg.addEventListener('click', e => { if (e.target === bg && !bg.dataset.busy) finish(false); }, true);
    });
  },

  closeModal() {
    // 닫히는 중인 이전 창이 남아 있어도 모두 닫음
    document.querySelectorAll('#app-modal').forEach(bg => {
      if (bg.dataset.closing) return;
      bg.dataset.closing = '1';
      bg.classList.remove('open');
      setTimeout(() => bg.remove(), 300);
    });
  },

  /** opts.near {lat,lng,label}: 그 근처(20km) 식당을 먼저 찾아 맨 위에 — 같은 이름 가게가 전국에 많아도 골프장 근처 지점이 나오게 */
  openAddressSearch(title, onSelectCallback, opts = {}) {
    this.closeModal();
    const bg = U.el('div','modal-bg');
    bg.id = 'app-modal';
    
    // We attach search logic to window so HTML string buttons can call it
    window._searchAddress = async () => {
      const input = U.$('#addr-search-input');
      const keyword = input.value.trim();
      if (!keyword) { U.toast('검색어를 입력해주세요'); return; }
      
      const resContainer = U.$('#addr-search-results');
      resContainer.innerHTML = '<div style="padding:var(--sp-4);text-align:center;color:var(--text-light)">검색 중...</div>';
      
      const near = opts.near && opts.near.lat && opts.near.lng ? opts.near : null;
      const [nearby, all] = await Promise.all([
        near ? PlaceAPI.call({ mode: 'nearby', lat: Number(near.lat), lng: Number(near.lng), radius_km: 20, q: keyword }).catch(() => null) : Promise.resolve(null),
        TmapAPI.searchPlace(keyword, false, { quiet: true })
      ]);
      const seen = new Set(), places = [];
      (nearby || []).forEach(p => { p._near = true; });
      [...(nearby || []), ...(all || [])].forEach(p => {
        const k = (p.id ? 'i' + p.id : '') || (String(p.name || p.place_name) + '|' + String(p.address || p.address_name || ''));
        if (seen.has(k)) return; seen.add(k); places.push(p);
      });
      if (!places || places.length === 0) {
        resContainer.innerHTML = `<div style="padding:var(--sp-4);text-align:center;color:var(--text-light)">${TmapAPI.searchFailText() || '검색 결과가 없습니다.'}</div>`;
        return;
      }
      
      // Save globally for callback reference
      window._addrSearchResults = places;
      
      resContainer.innerHTML = places.map((p, i) => `
        <div class="list-item" style="cursor:pointer" onclick="window._selectAddress(${i})">
          <div class="item-title">${U.esc(p.name || p.place_name)}${p._near && p.distance ? ` <span style="font-size:12px;font-weight:700;color:var(--accent,#16a34a);">${U.esc(near.label || '골프장')}에서 ${p.distance}km</span>` : ''}</div>
          ${(p.address || p.address_name) ? `<div class="item-sub">${p.jibun_name ? '<span class="addr-k">도로명</span>' : ''}${U.esc(p.address || p.address_name)}</div>` : ''}
          ${p.jibun_name ? `<div class="item-sub"><span class="addr-k">지번</span>${U.esc(String(p.jibun_name).replace(/^\S+\s+\S+[시군구]\s+/, ''))}</div>` : ''}
        </div>
      `).join('');
    };

    window._selectAddress = (idx) => {
      const p = window._addrSearchResults[idx];
      onSelectCallback({
        name: p.name || p.place_name,
        lat: p.lat || p.y,
        lng: p.lng || p.x
      });
      App.closeModal();
    };

    bg.innerHTML = `
      <div class="modal-panel addr-panel" style="display:flex; flex-direction:column; height:80vh;">
        <div class="modal-handle"></div>
        <h3 class="modal-title">${title}</h3>
        <div style="padding:0 var(--sp-4) var(--sp-4) var(--sp-4); display:flex; gap:var(--sp-2);">
          <div class="v2-search" style="flex:1; min-width:0;">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#475569" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <input type="text" id="addr-search-input" placeholder="${U.esc(opts.placeholder || (/식당/.test(title) ? '식당 이름으로 검색' : /골프장/.test(title) ? '골프장 이름으로 검색' : '주소 또는 건물 이름'))}" onkeypress="if(event.key==='Enter') window._searchAddress()" />
          </div>
          <button onclick="window._searchAddress()" style="flex-shrink:0; height:50px; min-width:72px; padding:0 18px; border:none; border-radius:14px; background:var(--v2-navy, #0b1d45); color:#fff; font-size:15px; font-weight:800; white-space:nowrap; cursor:pointer;">검색</button>
        </div>
        <div id="addr-search-results" class="modal-list" style="flex:1; overflow-y:auto;">
          <div style="padding:var(--sp-4);text-align:center;color:var(--text-light)">검색어를 입력하고 검색 버튼을 누르세요.</div>
        </div>
      </div>
    `;
    
    document.body.appendChild(bg);
    this._fitKeyboard();
    bg.addEventListener('click', e => { if (e.target===bg) this.closeModal(); });
    requestAnimationFrame(() => {
      bg.classList.add('open');
      const input = U.$('#addr-search-input');
      if (input) setTimeout(() => input.focus(), 100);
    });
  },

  parseSharedPayload(rawUrl) {
    if (!rawUrl) return null;
    try {
      let searchParams = null;
      let hash = '';
      if (rawUrl.includes('?')) {
        const queryStr = rawUrl.substring(rawUrl.indexOf('?'));
        searchParams = new URLSearchParams(queryStr);
      }
      if (rawUrl.includes('#')) {
        hash = rawUrl.substring(rawUrl.indexOf('#'));
      }
      
      let sharedPayload = searchParams ? searchParams.get('s') : null;
      // 짧은 링크(?b=): 같은 내용을 base64url 로 묶은 것 (?g= 는 단체 일정 코드)
      const packed = searchParams ? searchParams.get('b') : null;
      if (!sharedPayload && packed) {
        try {
          let b = packed.replace(/-/g, '+').replace(/_/g, '/');
          while (b.length % 4) b += '=';
          sharedPayload = decodeURIComponent(escape(atob(b)));
        } catch (e) { sharedPayload = null; }
      }
      
      if (sharedPayload) {
        while (sharedPayload.includes('%')) {
          try {
            const decoded = decodeURIComponent(sharedPayload);
            if (decoded === sharedPayload) break;
            sharedPayload = decoded;
          } catch(e) { break; }
        }
        
        const arr = sharedPayload.split('|');
        let schedData = null;

        if (arr[0] === 'v2') {
          // Version 2 format (주소, 집결지, 식후 식당 전체 포함)
          schedData = {
            date: arr[1] ? new Date(arr[1]) : new Date(),
            teeOff: arr[2] || '07:00',
            startPoint: arr[3] || '집',
            course: { name: arr[4] || '', addr: arr[5] || '', lat: parseFloat(arr[6]) || 0, lng: parseFloat(arr[7]) || 0, region: arr[25] || '' },
            companions: [],
            prepTime: parseInt(arr[11]) || 30,
            travelTime: parseInt(arr[12]) || 60,
            hasMeal: arr[13] === '1',
            mealDuration: parseInt(arr[14]) || 30,
            travelToRestaurant: parseInt(arr[15]) || 0,
            hasMeetingPoint: arr[16] === '1',
            travelToMeeting: parseInt(arr[20]) || 0,
            hasPostMeal: arr[21] === '1'
          };
          if (arr[8]) {
            schedData.mealRestaurant = { name: arr[8], lat: parseFloat(arr[9]) || 0, lng: parseFloat(arr[10]) || 0 };
          }
          if (arr[16] === '1') {
            schedData.meetingPointObj = { name: arr[17] || '집결지', lat: parseFloat(arr[18]) || 0, lng: parseFloat(arr[19]) || 0 };
          }
          if (arr[22]) {
            schedData.postMealRestaurant = { name: arr[22], lat: parseFloat(arr[23]) || 0, lng: parseFloat(arr[24]) || 0 };
          }
          if (arr[26] === '9' || arr[26] === '18') schedData.roundLength = arr[26];
          if ((arr[27] === 'lobby' || arr[27] === 'place') && /^\d{1,2}:\d{2}$/.test(arr[28] || '')) schedData.afterMeet = { mode: arr[27], time: arr[28] };
          if (/^[0-9a-z]{6,20}$/i.test(arr[29] || '')) schedData.srcId = arr[29];
          if (POST_MEAL_OPTS.includes(parseInt(arr[30], 10))) schedData.postMealMin = parseInt(arr[30], 10);
          if (SCHED_KINDS[arr[31]] && arr[31] !== 'round') { schedData.kind = arr[31]; const pm = parseInt(arr[32], 10); if (pm > 0 && pm <= 600) schedData.playMin = pm; }
        } else {
          // Version 1 레거시 형식
          schedData = {
            date: arr[0] ? new Date(arr[0]) : new Date(),
            teeOff: arr[1] || '07:00',
            startPoint: arr[2] || '집',
            course: { name: arr[3] || '', addr: '', lat: parseFloat(arr[4]) || 0, lng: parseFloat(arr[5]) || 0 },
            companions: [],
            prepTime: parseInt(arr[9]) || 30,
            travelTime: parseInt(arr[10]) || 60,
            hasMeal: arr[11] === '1',
            mealDuration: parseInt(arr[12]) || 30,
            travelToRestaurant: parseInt(arr[13]) || 0
          };
          if (arr[6]) {
            schedData.mealRestaurant = { name: arr[6], lat: parseFloat(arr[7]) || 0, lng: parseFloat(arr[8]) || 0 };
          }
        }
        return schedData;
      } else if (hash && hash.startsWith('#shared=')) {
        const payload = decodeURIComponent(hash.substring(8));
        const decoded = decodeURIComponent(atob(payload));
        const schedData = JSON.parse(decoded);
        if (schedData.date) schedData.date = new Date(schedData.date);
        return schedData;
      }
    } catch (e) {
      console.error('Failed to parse shared payload:', e);
    }
    return null;
  },

  /**
   * 공유 링크로 들어온 일정은 외부에서 조작될 수 있으므로,
   * 문자열에서 HTML/스크립트에 쓰일 수 있는 문자를 제거하고 길이를 제한합니다.
   */
  sanitizeShared(data) {
    if (!data) return null;
    const clean = (v, depth = 0) => {
      if (typeof v === 'string') return v.replace(/[<>"'`\\]/g, '').slice(0, 200);
      if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
      if (v instanceof Date) return isNaN(v.getTime()) ? new Date() : v;
      if (Array.isArray(v)) return depth > 3 ? [] : v.slice(0, 20).map(x => clean(x, depth + 1));
      if (v && typeof v === 'object') {
        if (depth > 3) return {};
        const out = {};
        Object.keys(v).forEach(k => { out[k] = clean(v[k], depth + 1); });
        return out;
      }
      return v;
    };
    const out = clean(data);
    if (!/^\d{1,2}:\d{2}$/.test(out.teeOff || '')) out.teeOff = '07:00';
    return out;
  },

  /** 앱으로 들어온 주소 — 같은 주소가 겹쳐 와도(처음 켜질 때 + 이벤트) 한 번만 */
  _nativeUrl(url) {
    if (!url) return;
    const now = Date.now();
    if (url === this._lastNatUrl && now - (this._lastNatT || 0) < 8000) return;
    this._lastNatUrl = url; this._lastNatT = now;
    try { if (typeof HomeAdd !== 'undefined') HomeAdd.closeSheet(); } catch (e) { }
    this.handleIncomingUrl(url);
  },

  handleIncomingUrl(urlStr) {
    if (!urlStr) return null;
    // 차에 타면 자동 길안내 (아이폰 앱 전용 주소)
    if (typeof AutoNav !== 'undefined' && AutoNav.isAppLink && AutoNav.isAppLink(urlStr)) {
      setTimeout(() => AutoNav.trigger(), 300);
      return 'autonav';
    }
    // 단체 일정 링크 (?g=코드) → 로그인 없이 바로 단체 일정 화면
    const gm = /[?&]g=([0-9a-fA-F]{16})/.exec(urlStr);
    if (gm && typeof Group !== 'undefined') {
      const mm = /[?&]m=(\d{1,12})/.exec(urlStr);
      setTimeout(() => { try { if (typeof Splash !== 'undefined') { clearTimeout(Splash.timeoutId); Splash.done = true; } } catch (e) { } Group.openCode(gm[1], mm ? mm[1] : null); }, 0);
      return 'group';
    }
    // 홈 화면 아이콘으로 연 일정 (?r=) → 바로 그 일정 타임라인
    const rm = /[?&]r=([A-Za-z0-9_-]{20,})/.exec(urlStr);
    if (rm && typeof HomeAdd !== 'undefined') {
      setTimeout(() => { if (!HomeAdd.restore(rm[1])) U.toast('일정을 불러오지 못했어요'); }, 0);
      return 'restore';
    }
    console.log('🔗 DeepLink URL received:', urlStr);
    const schedData = this.sanitizeShared(this.parseSharedPayload(urlStr));
    // 카톡 '앱 설치하고 받기' 버튼 (웹에서 열렸을 때만. 앱에서 열리면 아래 평소 흐름)
    // 문자로 받은 링크(&pick=1): 웹이면 '앱으로 받기 / 로그인 없이 받기'를 고르는 창 (바로 스토어로 가지 않음)
    const pick = /[?&]pick=1\b/.test(urlStr);
    if (schedData && (pick || /[?&]get=app\b/.test(urlStr)) && !U.isNativeApp() && typeof HomeAdd !== 'undefined') {
      setTimeout(() => { try { if (typeof Splash !== 'undefined') { clearTimeout(Splash.timeoutId); Splash.done = true; } } catch (e) { } HomeAdd.openGetApp(urlStr, schedData, pick); }, 300);
      return 'getapp';
    }
    if (schedData) {
      State.incomingSchedule = schedData;
      console.log('✅ Shared schedule parsed successfully:', schedData);
      setTimeout(() => this.showSharedScheduleModal(schedData), 300);
      return schedData;
    }
    return null;
  },

  showSharedScheduleModal(schedData) {
    if (!schedData) return;
    const courseName = schedData.course && schedData.course.name ? schedData.course.name : '골프장';
    const courseAddr = schedData.course && schedData.course.addr ? ` (${schedData.course.addr})` : '';
    const dateStr = schedData.date ? U.fmtDateShort(schedData.date) : '';
    const teeOff = schedData.teeOff || '';
    const meetingName = (schedData.hasMeetingPoint && schedData.meetingPointObj) ? schedData.meetingPointObj.name : null;
    const mealName = (schedData.hasMeal && schedData.mealRestaurant) ? schedData.mealRestaurant.name : null;

    const modalId = 'shared-schedule-confirm-modal';
    const oldModal = document.getElementById(modalId);
    if (oldModal) oldModal.remove();

    const html = `
      <div id="${modalId}" class="modal-bg open" style="z-index:999999; display:flex; align-items:center; justify-content:center; background:rgba(0,0,0,0.6); position:fixed; top:0; left:0; right:0; bottom:0;">
        <div class="modal-card" style="background:#ffffff; border-radius:24px; padding:24px; width:90%; max-width:380px; text-align:center; box-shadow:0 20px 40px rgba(0,0,0,0.3); transform:scale(1); transition:transform 0.2s ease;">
          <div class="ss-top"><img src="icon-192.png" alt=""></div>
          <h3 style="font-size:20px; font-weight:800; color:#111111; margin-bottom:6px;">공유받은 라운딩 일정</h3>
          <p style="font-size:13px; color:#666666; margin-bottom:18px;">카카오톡으로 공유된 일정을 내 스케줄에 등록할까요?</p>
          <div class="ss-rows">
            <div class="ss-row"><span class="ss-i">${Timeline._ico.flag}</span><div><small>골프장</small><b>${U.esc(courseName)}${U.esc(courseAddr)}</b></div></div>
            <div class="ss-row"><span class="ss-i">${Timeline._ico.cal}</span><div><small>라운딩 일시</small><b>${dateStr} ${teeOff}</b></div></div>
            ${meetingName ? `<div class="ss-row"><span class="ss-i">${Timeline._ico.people}</span><div><small>중간 집결지</small><b>${U.esc(meetingName)}</b></div></div>` : ''}
            ${mealName ? `<div class="ss-row"><span class="ss-i">${Timeline._ico.meal}</span><div><small>식당</small><b>${U.esc(mealName)}</b></div></div>` : ''}
            <div class="ss-row"><span class="ss-i">${Timeline._ico.car}</span><div><small>출발지</small><b>내 출발지로 다시 계산해요</b></div></div>
          </div>
          ${typeof AutoNav !== 'undefined' ? AutoNav.quickHTML([
            schedData.hasMeetingPoint && schedData.meetingPointObj ? { label: '모임장소', ...schedData.meetingPointObj } : null,
            schedData.hasMeal && schedData.mealRestaurant ? { label: '식당', ...schedData.mealRestaurant } : null,
            schedData.course ? { label: '골프장', ...schedData.course } : null,
          ]) : ''}

          <div style="display:flex; gap:10px;">
            <button id="btn-cancel-shared-sched" style="flex:1; padding:14px; border:none; background:#e9ecef; color:#495057; border-radius:12px; font-size:15px; font-weight:600; cursor:pointer;">취소</button>
            <button id="btn-accept-shared-sched" style="flex:2; padding:14px; border:none; background:#0b1d4a; color:#ffffff; border-radius:12px; font-size:15px; font-weight:700; cursor:pointer;">내 일정에 등록</button>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', html);

    document.getElementById('btn-cancel-shared-sched').onclick = () => {
      const el = document.getElementById(modalId);
      if (el) el.remove();
    };

    document.getElementById('btn-accept-shared-sched').onclick = () => {
      const el = document.getElementById(modalId);
      if (el) el.remove();
      if (!Billing.guardScheduleLimit()) return;
      // 보낸 사람의 출발지·이동 시간을 그대로 쓰지 않도록, 등록 화면을 채워서 열고 내 출발지로 계산해 저장
      const [h, m] = String(schedData.teeOff || '07:00').split(':').map(Number);
      // 등록 화면 맨 위에 '공유받은 일정' 칸: 내 출발지 + 어디로 먼저 갈지(집결지/식당/골프장)
      const ok = (o) => o && o.name && o.lat ? o : null;
      const meet = schedData.hasMeetingPoint ? ok(schedData.meetingPointObj) : null;
      const meal = schedData.hasMeal ? ok(schedData.mealRestaurant) : null;
      Register._pendingShared = {
        course: schedData.course, date: schedData.date, teeOff: schedData.teeOff,
        meet, meal, post: schedData.hasPostMeal ? ok(schedData.postMealRestaurant) : null,
        mealDuration: schedData.mealDuration || 0,
        roundLength: schedData.roundLength || null,
        afterMeet: schedData.afterMeet || null,
        postMealMin: schedData.postMealMin || null,
        srcId: schedData.srcId || null,
        kind: schedData.kind || 'round', playMin: schedData.playMin || null,
        route: meet ? 'meet' : meal ? 'meal' : 'course'
      };
      App.navigate('register');
      setTimeout(() => {
        Register.prefill({ course: schedData.course && schedData.course.lat ? schedData.course : null, date: schedData.date, h, m });
        U.toast('출발지와 먼저 갈 곳을 골라 주세요', 2600);
      }, 250);
    };
  }
};

document.addEventListener('DOMContentLoaded', () => { App.init(); try { if (window.AutoNav) AutoNav.init(); } catch (e) { console.warn('autonav', e); } });
