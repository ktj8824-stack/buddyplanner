#!/bin/bash
# =====================================================================
# BuddyPlanner 아이폰 앱 준비 (맥 터미널에서 실행)
#   bash ~/Documents/버디플래너_아이폰_준비.sh
# 하는 일: 최신 코드 받기 → 설정 파일 넣기 → 패키지 설치 → 웹 빌드 →
#          아이폰 프로젝트 만들기/갱신 → 알람 음악·안전한 알림창·카카오·광고 설정 → 엑스코드 열기
# 여러 번 실행해도 안전합니다 (두 번째부터는 갱신만 함).
# =====================================================================
set -e
APP_DIR="${APP_DIR:-$HOME/Documents/buddyplanner-app}"   # GitHub 빌드(CI)에서는 저장소 폴더
CONFIG="${CONFIG:-$HOME/Documents/buddyplanner-config.js}"
BUNDLE_ID="com.myB11"   # 앱스토어에 출시된 버디플래너와 같은 번호 (2026-11-15 변경, 예전: com.buddyplanner.ktj8824)
TEAM_ID="WKR837G6CH"
ADMOB_IOS_APP_ID="ca-app-pub-6195996093323539~9216384071"   # 애드몹 버디플래너 iOS 앱 (2026-11-15 등록)

step() { echo; echo "▶ $1"; }

step "1/7 최신 코드 받기"
if [ -n "$CI" ]; then
  echo "   GitHub 빌드: 받은 코드 그대로 사용"
elif [ -d "$APP_DIR/.git" ]; then
  # 지난번 빌드로 바뀐 파일(www/ 등)은 되돌린 뒤 받기 (빌드하면 다시 만들어짐. js/config.js·ios/는 그대로)
  rm -f "$APP_DIR/.git/index.lock"
  git -C "$APP_DIR" checkout -- .
  git -C "$APP_DIR" pull --ff-only
else
  git clone https://github.com/ktj8824-stack/buddyplanner.git "$APP_DIR"
fi
cd "$APP_DIR"

step "2/7 설정 파일(js/config.js) 넣기"
if [ ! -f "$CONFIG" ]; then echo "❌ $CONFIG 파일이 없어요. Claude에게 다시 만들어 달라고 하세요."; exit 1; fi
cp "$CONFIG" js/config.js
# 테스트 빌드는 반드시 테스트 광고 (실제 광고를 누르면 애드몹 정책 위반). 스토어 출시 빌드 때만 false로
if [ -n "$STORE_BUILD" ]; then
  sed -i '' "s/ADS_TEST_MODE: *true/ADS_TEST_MODE: false/" js/config.js   # 앱스토어 올리는 빌드: 실제 광고
else
  sed -i '' "s/ADS_TEST_MODE: *false/ADS_TEST_MODE: true/" js/config.js
fi

step "3/7 패키지 설치 (처음엔 몇 분 걸려요)"
npm install --no-audit --no-fund

step "4/7 웹 화면 빌드 + 알람 음악 넣기"
node build.js
cp native-assets/ios/buddy_alarm.caf www/buddy_alarm.caf

step "5/7 아이폰 프로젝트 만들기/갱신"
if [ ! -d ios ]; then npx cap add ios; fi
npx cap sync ios

step "6/7 아이폰 설정 (앱 ID·팀·알림창·카카오·광고)"
cp native-assets/ios/AppDelegate.swift ios/App/App/AppDelegate.swift
cp native-assets/ios/SceneDelegate.swift ios/App/App/SceneDelegate.swift
cp native-assets/ios/BuddyPlanner-AppIcon.png ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png   # 앱 아이콘 (1024x1024)
PB=ios/App/App.xcodeproj/project.pbxproj
sed -i '' "s/PRODUCT_BUNDLE_IDENTIFIER = [^;]*;/PRODUCT_BUNDLE_IDENTIFIER = $BUNDLE_ID;/g" "$PB"
if ! grep -q "DEVELOPMENT_TEAM = $TEAM_ID" "$PB"; then
  sed -i '' "s/\(PRODUCT_BUNDLE_IDENTIFIER = $BUNDLE_ID;\)/\1\\
				DEVELOPMENT_TEAM = $TEAM_ID;/g" "$PB"
fi
PL=ios/App/App/Info.plist
PB_="/usr/libexec/PlistBuddy"
KAKAO_KEY=$(node -e "global.window={};eval(require('fs').readFileSync('js/config.js','utf8'));process.stdout.write((window.APP_CONFIG||{}).KAKAO_NATIVE_APP_KEY||'')")
$PB_ -c "Delete :GADApplicationIdentifier" "$PL" 2>/dev/null || true
$PB_ -c "Add :GADApplicationIdentifier string $ADMOB_IOS_APP_ID" "$PL"
$PB_ -c "Delete :LSApplicationQueriesSchemes" "$PL" 2>/dev/null || true
$PB_ -c "Add :LSApplicationQueriesSchemes array" "$PL"
for s in kakaokompassauth kakaolink kakaotalk tmap kakaomap; do $PB_ -c "Add :LSApplicationQueriesSchemes: string $s" "$PL"; done
$PB_ -c "Delete :CFBundleURLTypes" "$PL" 2>/dev/null || true
$PB_ -c "Add :CFBundleURLTypes array" "$PL"
$PB_ -c "Add :CFBundleURLTypes:0 dict" "$PL"
$PB_ -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$PL"
# 차에 타면 자동 길안내 (단축어 'URL 열기' → buddyplanner://next)
$PB_ -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes: string buddyplanner" "$PL"
if [ -n "$KAKAO_KEY" ]; then
  $PB_ -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes: string kakao$KAKAO_KEY" "$PL"
fi
$PB_ -c "Delete :NSUserTrackingUsageDescription" "$PL" 2>/dev/null || true
$PB_ -c "Add :NSUserTrackingUsageDescription string 맞춤 광고를 위해 사용돼요. 허용하지 않아도 앱은 그대로 쓸 수 있어요." "$PL"
$PB_ -c "Delete :NSPhotoLibraryUsageDescription" "$PL" 2>/dev/null || true
$PB_ -c "Add :NSPhotoLibraryUsageDescription string 스코어카드 사진을 기록에 붙이거나 AI 비서에게 보내려면 사진 접근이 필요해요." "$PL"
$PB_ -c "Delete :NSCameraUsageDescription" "$PL" 2>/dev/null || true
$PB_ -c "Add :NSCameraUsageDescription string 스코어카드를 바로 찍어 기록하려면 카메라가 필요해요." "$PL"
# 마이크: AI 비서 음성 입력 (문구가 없으면 마이크를 쓰는 순간 앱이 꺼짐) — 2026-12-05 스토어 점검
$PB_ -c "Delete :NSMicrophoneUsageDescription" "$PL" 2>/dev/null || true
$PB_ -c "Add :NSMicrophoneUsageDescription string AI 비서에게 말로 일정이나 스코어를 알려 줄 때 마이크를 써요." "$PL"
# 위치: 단체 라운딩 · 알람 때 지금 있는 곳에서 골프장까지 시간 계산 (문구가 없으면 위치를 못 받음)
$PB_ -c "Delete :NSLocationWhenInUseUsageDescription" "$PL" 2>/dev/null || true
$PB_ -c "Add :NSLocationWhenInUseUsageDescription string 지금 있는 곳에서 골프장까지 걸리는 시간을 계산하려면 위치가 필요해요." "$PL"
# 홈 화면 이름
$PB_ -c "Set :CFBundleDisplayName 버디플래너" "$PL" 2>/dev/null || $PB_ -c "Add :CFBundleDisplayName string 버디플래너" "$PL"
# Apple 로그인 권한: js/config.js 의 APPLE_LOGIN 이 true 일 때만 넣음 (카카오 · 구글 로그인이 있으면 애플 심사 4.8 에 따라 필요)
APPLE_ON=$(node -e "global.window={};eval(require('fs').readFileSync('js/config.js','utf8'));process.stdout.write((window.APP_CONFIG||{}).APPLE_LOGIN?'1':'')")
if [ -n "$APPLE_ON" ]; then
  cat > ios/App/App/App.entitlements <<'ENT'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.developer.applesignin</key>
	<array>
		<string>Default</string>
	</array>
</dict>
</plist>
ENT
  if ! grep -q "CODE_SIGN_ENTITLEMENTS = App/App.entitlements" "$PB"; then
    sed -i '' "s/\(PRODUCT_BUNDLE_IDENTIFIER = $BUNDLE_ID;\)/\1\\
				CODE_SIGN_ENTITLEMENTS = App\/App.entitlements;/g" "$PB"
  fi
  echo "   Apple 로그인 권한 넣음"
else
  echo "   ⚠️ APPLE_LOGIN 이 꺼져 있어요 — 카카오 · 구글 로그인만 있으면 애플 심사(4.8)에서 거절될 수 있어요"
fi
# 표준 암호화(HTTPS)만 사용 → 앱 올릴 때 수출 규정 질문 생략
$PB_ -c "Delete :ITSAppUsesNonExemptEncryption" "$PL" 2>/dev/null || true
$PB_ -c "Add :ITSAppUsesNonExemptEncryption bool false" "$PL"

if [ -n "$CI" ]; then echo; echo "✅ 준비 끝 (GitHub 빌드)"; exit 0; fi
step "7/7 엑스코드 열기"
open ios/App/App.xcodeproj
echo
echo "✅ 준비 끝! 엑스코드에서 위쪽 기기 목록에서 내 아이폰을 고르고 ▶(실행)을 누르세요."
