/* =========================================
   BuddyPlanner v2 — Onboarding Screen
   ========================================= */

const Onboarding = {
  fontFamily: 'Pretendard',
  fontSize: 'medium',
  homeObj: null,
  officeObj: null,
  
  init() {
    this.render();
  },

  render() {
    const el = U.$('#screen-onboarding');
    // 12/26 실사용 점검 제안 6: 다른 화면과 같은 남색 디자인 + 가장 중요한 '출발 장소'를 맨 위로
    el.innerHTML = `
      <div class="onboarding-container ob2">
        <div class="ob2-head">
          <h1>기본 설정</h1>
          <p>30초면 끝나요. 모두 나중에 마이에서 바꿀 수 있어요.</p>
        </div>

        <div class="v2-card">
          <div class="v2-q"><em id="ob-q1">1</em>어디서 출발하세요?</div>
          <div class="ob2-addr">
            <button type="button" class="ob2-tile" id="ob-home-tile" onclick="Onboarding.searchAddress('home')">
              <span class="ob2-ic">${U.ico('home', 20)}</span>
              <div id="ob-home-container"><span class="lab">집</span><b class="is-empty">주소 검색</b></div>
            </button>
            <button type="button" class="ob2-tile" id="ob-office-tile" onclick="Onboarding.searchAddress('work')">
              <span class="ob2-ic">${U.ico('office', 20)}</span>
              <div id="ob-office-container"><span class="lab">회사 (선택)</span><b class="is-empty">주소 검색</b></div>
            </button>
          </div>
          <p class="v2-hint">집 주소를 넣으면 골프장까지 출발 시간을 자동으로 계산해요.</p>
        </div>

        <div class="v2-card">
          <div class="v2-q"><em>2</em>뭐라고 불러 드릴까요? <small>선택</small></div>
          <div class="v2-search"><input type="text" id="ob-nickname" placeholder="닉네임 (예: 버디왕)" maxlength="20" /></div>
        </div>

        <div class="v2-card">
          <div class="v2-q"><em>3</em>보기 편한 글자</div>
          <div class="ob2-sub">글꼴</div>
          <div class="v2-opts c3" id="ob-fonts">
            <button type="button" class="ob-pill on" onclick="Onboarding.setFont('Pretendard', this)">고딕 (기본)</button>
            <button type="button" class="ob-pill" onclick="Onboarding.setFont('Nanum Myeongjo', this)">명조체</button>
            <button type="button" class="ob-pill" onclick="Onboarding.setFont('Gowun Dodum', this)">둥근고딕</button>
          </div>
          <div class="ob2-sub">크기</div>
          <div class="v2-opts c3" id="ob-sizes">
            <button type="button" class="ob-pill" onclick="Onboarding.setSize('small', this)">작게</button>
            <button type="button" class="ob-pill on" onclick="Onboarding.setSize('medium', this)">보통</button>
            <button type="button" class="ob-pill" onclick="Onboarding.setSize('large', this)">크게</button>
          </div>
        </div>

        <div class="ob-footer ob2-foot">
          <button class="v2-btn-navy" onclick="Onboarding.complete()">설정 완료 및 시작하기</button>
        </div>
      </div>
    `;
    
    // Inject custom fonts if not already there
    this.injectFonts();
    
    // Set default nickname if exists
    const nickInput = U.$('#ob-nickname');
    if (nickInput) {
      const savedName = localStorage.getItem('bp_user_name');
      if (savedName) nickInput.value = savedName;
    }
  },

  injectFonts() {
    if (!document.getElementById('ob-custom-fonts')) {
      const link = document.createElement('link');
      link.id = 'ob-custom-fonts';
      link.href = 'https://fonts.googleapis.com/css2?family=Gowun+Dodum&family=Nanum+Myeongjo:wght@400;700&display=swap';
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
  },

  setFont(font, btn) {
    this.fontFamily = font;
    U.$$('#ob-fonts .ob-pill').forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    
    // Live preview
    const fontStr = font === 'Pretendard' ? "'Pretendard Variable', 'Pretendard', sans-serif" : `'${font}', sans-serif`;
    document.documentElement.style.setProperty('--font-sans', fontStr);
    if (font !== 'Pretendard' && typeof App !== 'undefined') App.loadExtraFonts();
    U.haptic();
  },

  setSize(size, btn) {
    this.fontSize = size;
    U.$$('#ob-sizes .ob-pill').forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    
    // Live preview
    let basePx = 16;
    if (size === 'small') basePx = 14;
    if (size === 'large') basePx = 18;
    document.documentElement.style.fontSize = basePx + 'px';
      document.documentElement.dataset.size = basePx >= 18 ? 'large' : basePx <= 14 ? 'small' : 'medium';   // 큰 글씨일 때 홈 카드 잘림 방지용
    U.haptic();
  },

  searchAddress(type) {
    const title = type === 'home' ? '집 주소 검색' : '회사 주소 검색';
    App.openAddressSearch(title, (selectedPlace) => {
      const home = type === 'home';
      if (home) this.homeObj = selectedPlace; else this.officeObj = selectedPlace;
      const el = U.$(home ? '#ob-home-container' : '#ob-office-container');
      if (el) el.innerHTML = `<span class="lab">${home ? '집' : '회사'}</span><b>${U.esc(selectedPlace.name)}</b>`;
      const tile = U.$(home ? '#ob-home-tile' : '#ob-office-tile'); if (tile) tile.classList.add('on');
      if (home) { const q = U.$('#ob-q1'); if (q) q.classList.add('ok'); }
      U.toast(home ? '집 주소를 넣었어요' : '회사 주소를 넣었어요');
      U.haptic();
    });
  },

  complete() {
    // Save state
    const nickInput = U.$('#ob-nickname');
    if (nickInput && nickInput.value.trim() !== '') {
      localStorage.setItem('bp_user_name', nickInput.value.trim());
    }

    localStorage.setItem('bp_onboarded', 'true');
    localStorage.setItem('bp_font', this.fontFamily);
    localStorage.setItem('bp_size', this.fontSize);
    
    if (!State.userAddresses) State.userAddresses = { home: '', office: '' };
    if (this.homeObj) {
      State.userAddresses.home = this.homeObj;
      localStorage.setItem('bp_home', JSON.stringify(this.homeObj));
    }
    if (this.officeObj) {
      State.userAddresses.office = this.officeObj;
      localStorage.setItem('bp_office', JSON.stringify(this.officeObj));
    }
    
    // 완료 안내 토스트는 홈 제목을 가려서 빼고 바로 홈으로
    App.navigate('home');
  }
};
