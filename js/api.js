/* =========================================
   BuddyPlanner v2 — API Module
   ========================================= */

// 카카오 장소 검색은 서버(Supabase Edge Function place-search)에서만 합니다. 앱에는 카카오 REST 키를 넣지 않습니다.
// 골프장·주소·주변 식당 검색은 카카오가 먼저, 실패하면 TMAP으로 넘어갑니다. (길찾기·출발 시간은 TMAP)

const PlaceAPI = {
  /** 서버의 카카오 검색. 쓸 수 없거나 실패하면 null (그때는 TMAP으로) */
  async call(body) {
    if (typeof Cloud === 'undefined' || !Cloud.isConfigured || !Cloud.isConfigured() || !Cloud.isSignedIn()) return null;
    try {
      const { url, key } = Cloud.cfg();
      const token = await Cloud._freshToken();
      const res = await fetch(`${url}/functions/v1/place-search`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) return null;
      const d = await res.json();
      return Array.isArray(d.places) ? d.places : null;
    } catch (e) {
      console.warn('[PlaceAPI] 카카오 검색 실패, TMAP으로 대체', e);
      return null;
    }
  }
};

const TmapAPI = {
  APP_KEY: (window.APP_CONFIG || {}).TMAP_APP_KEY || '',

  /** 마지막 검색이 실패했으면 화면에 보여 줄 안내, 아니면 null (결과 없음과 구분) */
  lastSearchError: null,
  searchFailText() {
    if (!this.lastSearchError) return null;
    return this.lastSearchError === 'offline' ? '인터넷 연결을 확인해 주세요' : '검색이 잠시 안 돼요. 잠시 후 다시 시도해 주세요.';
  },

  /** opts.quiet: 실패해도 토스트를 띄우지 않음 (부르는 쪽이 검색 결과 칸에 안내를 직접 표시할 때) */
  async searchPlace(keyword, isGolfCourse = true, opts = {}) {
    this.lastSearchError = null;
    if (!keyword || keyword.trim() === '') return [];

    try {
      let searchQuery = keyword;
      
      const isChosungOnly = /^[ㄱ-ㅎ\s]+$/.test(keyword.trim());

      // 1) 카카오 (초성만 입력한 경우는 카카오가 못 찾아서 바로 TMAP)
      if (!isChosungOnly) {
        var kakaoEmpty = false;
        const kakao = await PlaceAPI.call({ mode: 'keyword', q: keyword.trim(), golf: !!isGolfCourse });
        if (kakao && kakao.length) return kakao;   // 카카오가 못 찾으면(0건) 티맵으로 한 번 더
        kakaoEmpty = Array.isArray(kakao);
      }

      if (isGolfCourse && !isChosungOnly && !searchQuery.includes('골프') && !searchQuery.toLowerCase().includes('cc')) {
        searchQuery += ' 골프장';
      }

      // Tmap API 호출 (WGS84 위경도 포맷 지정)
      const searchUrl = 'https://apis.openapi.sk.com/tmap/pois?version=1&searchKeyword=' + encodeURIComponent(searchQuery) + '&resCoordType=WGS84GEO&reqCoordType=WGS84GEO&count=15&appKey=' + TmapAPI.APP_KEY;
      
      const response = await fetch(searchUrl, {
        method: 'GET'
      });

      if (response.status === 204) return this._looser(keyword, isGolfCourse, opts);   // 티맵은 결과가 없으면 내용 없이 204로 답함
      if (!response.ok) {
        console.warn('[TmapAPI] 검색 실패', response.status, await response.text().catch(() => ''));
        throw new Error('티맵 API 요청 실패');
      }

      const data = await response.json();
      
      // 검색 결과가 없으면 지점 이름을 빼고 한 번 더 ('○○국수 대부도점' → '○○국수')
      if (!data.searchPoiInfo || !data.searchPoiInfo.pois || !data.searchPoiInfo.pois.poi) {
        return this._looser(keyword, isGolfCourse, opts);
      }
      
      // 기존 카카오 API 응답 포맷(place_name, address_name, y, x)과 호환되도록 매핑
      return data.searchPoiInfo.pois.poi.map(p => {
        const addrParts = [p.upperAddrName, p.middleAddrName, p.lowerAddrName, p.detailAddrName].filter(Boolean);
        const addr = addrParts.join(' ');
        
        return {
          id: p.id,
          place_name: p.name,
          address_name: addr,
          y: p.noorLat || p.frontLat,
          x: p.noorLon || p.frontLon
        };
      });
    } catch (error) {
      console.error('티맵 검색 오류:', error);
      if (typeof kakaoEmpty !== 'undefined' && kakaoEmpty) return this._looser(keyword, isGolfCourse, opts);   // 카카오는 정상(0건)이었으면 '결과 없음'으로
      TmapAPI.lastSearchError = navigator.onLine === false ? 'offline' : 'fail';
      if (!opts.quiet) U.toast(TmapAPI.searchFailText());
      return [];
    }
  },

  /** 두 검색 모두 0건일 때: 마지막 낱말(지점명 '대부도점' 등)을 빼고 한 번만 더 찾기 */
  async _looser(keyword, isGolfCourse, opts) {
    if (opts.looser) return [];
    const words = String(keyword).trim().split(/\s+/);
    let q = '';
    if (words.length > 1) q = words.slice(0, -1).join(' ');
    else if (/.{3,}(점|지점|본점)$/.test(words[0])) q = words[0].replace(/(본점|지점|[가-힣]{1,4}점)$/, '');
    if (!q || q.length < 2) return [];
    const list = await this.searchPlace(q, isGolfCourse, { ...opts, looser: true });
    // 뺀 지점 이름의 동네('대부도점' → '대부')가 주소에 있는 가게를 맨 위로
    const stem = (words.length > 1 ? words[words.length - 1] : words[0].slice(q.length)).replace(/(본점|지점|점)$/, '').replace(/[도시군구동읍면리]$/, '');
    if (!stem || stem.length < 2 || !Array.isArray(list)) return list;
    const hit = x => [x.address_name, x.jibun_name, x.address, x.place_name].some(v => String(v || '').includes(stem));
    return [...list.filter(hit), ...list.filter(x => !hit(x))];
  },

  /* 12/24 실사용 점검: 실제 길 시간을 기억 → 일정 수정 화면의 '미리 계산한 일정'이 저장된 타임라인과 같게
     (예전엔 수정 화면만 직선거리 어림값이라 출발 09:37 ↔ 타임라인 09:48처럼 달랐음) */
  _rcKey(sx, sy, ex, ey) { const r = v => Number(v).toFixed(3); return [r(sx), r(sy), r(ex), r(ey)].join(','); },
  _rcGet(sx, sy, ex, ey, maxAge = 14 * 864e5) {
    try { const m = JSON.parse(localStorage.getItem('bp_route_cache') || '{}'); const v = m[this._rcKey(sx, sy, ex, ey)]; return v && Date.now() - v.t < maxAge ? v.min : null; } catch (e) { return null; }
  },
  _rcPut(sx, sy, ex, ey, min) {
    if (!(min > 0)) return min;
    try {
      const m = JSON.parse(localStorage.getItem('bp_route_cache') || '{}'); m[this._rcKey(sx, sy, ex, ey)] = { min, t: Date.now() };
      const ks = Object.keys(m); if (ks.length > 80) ks.sort((a, b) => m[a].t - m[b].t).slice(0, ks.length - 80).forEach(k => delete m[k]);
      localStorage.setItem('bp_route_cache', JSON.stringify(m));
    } catch (e) { }
    return min;
  },

  /** 길찾기 8초 제한 — 신호가 약해 오래 걸리면 끊고 어림값으로 넘어감 */
  _timeout(ms = 8000) { try { return AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined; } catch (e) { return undefined; } },

  async getRouteTime(startX, startY, endX, endY) {
    if (!startX || !startY || !endX || !endY) return null;

    try {
      const qs = `version=1&startX=${startX}&startY=${startY}&endX=${endX}&endY=${endY}&reqCoordType=WGS84GEO&resCoordType=WGS84GEO&searchOption=0&trafficInfo=Y&appKey=${TmapAPI.APP_KEY}`;
      const response = await fetch('https://apis.openapi.sk.com/tmap/routes?' + qs, {
        method: 'GET', signal: TmapAPI._timeout()
      });

      if (!response.ok) {
        console.error("TMAP Route API HTTP Error:", response.status);
        return null;
      }

      const data = await response.json();
      if (data && data.features && data.features.length > 0) {
        const totalTimeSeconds = data.features[0].properties.totalTime;
        return TmapAPI._rcPut(startX, startY, endX, endY, Math.ceil(totalTimeSeconds / 60)); // 분 단위 반환
      }
      return null;
    } catch (error) {
      console.error("TMAP Route API Fetch Error:", error);
      return null;
    }
  },

  async getPredictiveRouteTime(startX, startY, endX, endY, targetTimeIso, predictionType = "W02") {
    // W02: 이 시각에 도착하는 기준(기본) / W01: 이 시각에 출발하는 기준
    if (!startX || !startY || !endX || !endY || !targetTimeIso) return null;

    try {
      // TMAP requires format: YYYY-MM-DDThh:mm:ss+0900
      // Ensure targetTimeIso is converted properly
      const dateObj = new Date(targetTimeIso);
      
      // 만약 과거 시간이라면 일반 경로 탐색(교통정보 미포함, 즉 기본 시간)으로 Fallback 처리
      if (dateObj.getTime() < Date.now()) {
        console.log('과거 시간 탐색 요청이므로 기본 라우팅으로 Fallback 합니다.');
        const qs = `version=1&startX=${startX}&startY=${startY}&endX=${endX}&endY=${endY}&reqCoordType=WGS84GEO&resCoordType=WGS84GEO&searchOption=0&trafficInfo=N&appKey=${TmapAPI.APP_KEY}`;
        const res = await fetch('https://apis.openapi.sk.com/tmap/routes?' + qs, { method: 'GET', signal: TmapAPI._timeout() });
        if(res.ok) {
          const d = await res.json();
          if (d?.features?.[0]) return Math.ceil(d.features[0].properties.totalTime / 60);
        }
        return null;
      }

      // Format for TMAP: YYYY-MM-DDThh:mm:ss+0900 (assuming KST input)
      const pad = n => String(n).padStart(2,'0');
      const y = dateObj.getFullYear();
      const m = pad(dateObj.getMonth() + 1);
      const d = pad(dateObj.getDate());
      const h = pad(dateObj.getHours());
      const min = pad(dateObj.getMinutes());
      const s = pad(dateObj.getSeconds());
      const predictionTime = `${y}-${m}-${d}T${h}:${min}:${s}+0900`;

      const qs = `version=1&resCoordType=WGS84GEO&reqCoordType=WGS84GEO&sort=index&appKey=${TmapAPI.APP_KEY}`;
      
      const payload = {
        routesInfo: {
          departure: { name: "출발지", lon: startX.toString(), lat: startY.toString() },
          destination: { name: "도착지", lon: endX.toString(), lat: endY.toString() },
          // TMAP 값: 'departure' = 이 시각에 '도착'하려면 언제 출발? / 'arrival' = 이 시각에 '출발'하면 언제 도착?
          // (2026-11 실제 호출로 확인. 예전 'W01'·'W02'는 TMAP이 거절해서 예측이 계속 실패했음)
          predictionType: predictionType === 'W01' ? 'arrival' : 'departure',
          predictionTime: predictionTime
        }
      };

      const response = await fetch('https://apis.openapi.sk.com/tmap/routes/prediction?' + qs, {
        signal: TmapAPI._timeout(),
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        console.error("TMAP Prediction Route API HTTP Error:", response.status, await response.text());
        return null; // Fallback should be handled in caller or here, but we handled past dates above.
      }

      const data = await response.json();
      if (data && data.features && data.features.length > 0) {
        const totalTimeSeconds = data.features[0].properties.totalTime;
        return TmapAPI._rcPut(startX, startY, endX, endY, Math.ceil(totalTimeSeconds / 60));
      }
      return null;
    } catch (error) {
      console.error("TMAP Prediction Route API Fetch Error:", error);
      return null;
    }
  },

  async searchNearbyPlaces(lat, lng, keyword = '맛집', radius = 3) {
    if (!lat || !lng) return [];
    // 1) 카카오
    const kakao = await PlaceAPI.call({ mode: 'nearby', lat, lng, radius_km: radius, q: keyword });
    if (kakao) return kakao;
    try {
      // radius 단위는 km
      const searchUrl = `https://apis.openapi.sk.com/tmap/pois?version=1&searchKeyword=${encodeURIComponent(keyword)}&centerLon=${lng}&centerLat=${lat}&radius=${radius}&resCoordType=WGS84GEO&reqCoordType=WGS84GEO&count=60&appKey=${TmapAPI.APP_KEY}`;
      
      const response = await fetch(searchUrl, { method: 'GET' });
      if (response.status === 204 || !response.ok) return [];

      const data = await response.json();
      if (!data.searchPoiInfo || !data.searchPoiInfo.pois || !data.searchPoiInfo.pois.poi) return [];
      
      return data.searchPoiInfo.pois.poi.map(p => {
        const addrParts = [p.upperAddrName, p.middleAddrName, p.lowerAddrName, p.detailAddrName].filter(Boolean);
        return {
          id: p.id,
          place_name: p.name,
          address_name: addrParts.join(' '),
          tel: p.telNo || '',
          category: p.lowerBizName || p.upperBizName || '',
          y: p.noorLat || p.frontLat,
          x: p.noorLon || p.frontLon,
          distance: p.radius // km string
        };
      });
    } catch (error) {
      console.error('주변 검색 오류:', error);
      return [];
    }
  }
};

/* ── 실시간 골프장 날씨 API ── */
const WeatherAPI = {
  getWeatherDesc(code) {
    if (code === 0) return { text: '맑음, 화창함', icon: '☀️' };
    if (code === 1 || code === 2) return { text: '대체로 맑음', icon: '🌤️' };
    if (code === 3) return { text: '구름 많음', icon: '☁️' };
    if (code >= 45 && code <= 48) return { text: '안개 (가시거리 주의)', icon: '🌫️' };
    if (code >= 51 && code <= 55) return { text: '이슬비', icon: '🌦️' };
    // 12/15 점검: 어는 비·눈 소나기 코드가 빠져 '구름 조금'으로 나오던 것 (겨울 새벽 라운딩에서 가장 위험한 날씨)
    if (code === 56 || code === 57) return { text: '어는 이슬비 (길 얼음 주의)', icon: '🧊', snow: true };
    if (code >= 61 && code <= 65) return { text: '비 예보', icon: '🌧️' };
    if (code === 66 || code === 67) return { text: '어는 비 (길 얼음 주의)', icon: '🧊', snow: true };
    if (code >= 71 && code <= 77) return { text: '눈', icon: '❄️', snow: true };
    if (code >= 80 && code <= 82) return { text: '소나기', icon: '🌦️' };
    if (code === 85 || code === 86) return { text: '눈 소나기', icon: '❄️', snow: true };
    if (code >= 95 && code <= 99) return { text: '뇌우 (낙뢰 주의)', icon: '⛈️' };
    return { text: '구름 조금', icon: '⛅' };
  },

  /** 이 날씨 코드가 눈·어는 비인지 (비 예보 문구를 '눈'으로) */
  isSnowCode(code) { return !!(this.getWeatherDesc(code) || {}).snow; },
  /** 비 확률 줄에 붙일 말: 눈·어는 비면 '눈', 아니면 '비' */
  precipWord(code) { const c = Number(code); if (c === 56 || c === 57 || c === 66 || c === 67) return '어는 비'; return this.isSnowCode(c) ? '눈' : '비'; },

  getGolfAdvice(temp, windSpeed, rainProb, code) {
    if (rainProb >= 60 && this.isSnowCode(code)) return '눈 소식이 있습니다. 새벽 길이 미끄러울 수 있어요 — 골프장 운영 여부를 확인하고 여유 있게 출발하세요.';
    if (rainProb >= 60) return '비 소식이 있습니다. 방수 자켓과 레인그립을 꼭 챙기세요! ☔';
    if (windSpeed >= 5) return `바람이 다소 강합니다 (${windSpeed}m/s). 한두 클럽 길게 잡으세요! 💨`;
    if (temp >= 28) return '기온이 높습니다. 충분한 수분 섭취와 자외선 차단 필수! ☀️';
    if (temp <= 5) return '쌀쌀한 날씨입니다. 핫팩과 방한 장갑을 꼭 챙기세요! 🧤';
    return '"바람도 잔잔하고 라운딩 가기 딱 좋은 최상의 날씨입니다! ⛳"';
  },

  /** 예보 가능 기간 (Open-Meteo 무료 예보 최대 16일) */
  FORECAST_DAYS: 16,

  /**
   * 라운딩 당일 티오프 시각부터 2시간 간격 3구간 예보
   * @returns {{hours:Array, advice:string}|{tooFar:true}|{past:true}|null}
   */
  async fetchRoundForecast(lat, lng, date, teeOff) {
    const d = new Date(date);
    if (isNaN(d.getTime())) return null;
    const pad = n => String(n).padStart(2, '0');
    const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dayDiff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
    if (dayDiff < 0) return { past: true };
    if (dayDiff >= this.FORECAST_DAYS) return { tooFar: true, daysLeft: dayDiff - this.FORECAST_DAYS + 1 };

    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}`
        + `&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m`
        + `&wind_speed_unit=ms&timezone=Asia%2FSeoul&start_date=${ymd}&end_date=${ymd}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('예보 API 응답 실패');
      const h = (await res.json()).hourly;
      if (!h || !h.time) return null;

      const startHour = parseInt(String(teeOff || '07:00').split(':')[0], 10) || 7;
      const hours = [0, 2, 4].map(offset => {
        const hr = Math.min(23, startHour + offset);
        const i = h.time.indexOf(`${ymd}T${pad(hr)}:00`);
        if (i < 0) return null;
        const info = this.getWeatherDesc(h.weather_code[i]);
        return {
          label: offset === 0 ? '티오프' : `+${offset}시간`,
          time: `${pad(hr)}:00`,
          temp: Math.round(h.temperature_2m[i]),
          pop: h.precipitation_probability[i] == null ? 0 : h.precipitation_probability[i],
          wind: Math.round(h.wind_speed_10m[i] * 10) / 10,
          code: h.weather_code[i],
          icon: info.icon,
          text: info.text
        };
      }).filter(Boolean);
      if (!hours.length) return null;

      const maxPop = Math.max(...hours.map(x => x.pop));
      const maxWind = Math.max(...hours.map(x => x.wind));
      const wet = hours.reduce((a, b) => (b.pop > a.pop ? b : a), hours[0]);
      return { hours, advice: this.getGolfAdvice(hours[0].temp, maxWind, maxPop, wet.code) };
    } catch (e) {
      console.warn('WeatherAPI forecast error:', e);
      return null;
    }
  },

  async fetchWeather(lat, lng) {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&timezone=Asia%2FSeoul`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('날씨 API 응답 실패');
      const data = await res.json();
      const cur = data.current;
      const wInfo = this.getWeatherDesc(cur.weather_code);
      const windMs = Math.round((cur.wind_speed_10m / 3.6) * 10) / 10;

      return {
        temp: Math.round(cur.temperature_2m),
        feelsLike: Math.round(cur.apparent_temperature),
        humidity: cur.relative_humidity_2m,
        weatherText: wInfo.text,
        weatherIcon: wInfo.icon,
        windSpeed: windMs,
        advice: this.getGolfAdvice(cur.temperature_2m, windMs, cur.precipitation > 0 ? 70 : 0, cur.weather_code)
      };
    } catch (e) {
      console.warn('WeatherAPI fetch error:', e);
      return null;
    }
  }
};

