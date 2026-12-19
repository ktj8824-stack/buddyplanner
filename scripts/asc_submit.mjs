// 앱스토어 커넥트: 올라간 빌드를 버전에 붙이고 (원하면) 심사 제출까지 — App Store Connect API
// 사용: node asc_submit.mjs <버전 1.1.3> <빌드 번호 또는 latest> <submit|attach> <새 기능 글>
// 환경: ASC_KEY_ID · ASC_ISSUER_ID · ASC_KEY_P8 (p8 내용) · BUNDLE_ID
import crypto from 'node:crypto';
const [version, buildArg, mode, notes] = process.argv.slice(2);
const BUNDLE = process.env.BUNDLE_ID || 'com.myB11';
const API = 'https://api.appstoreconnect.apple.com/v1';
const key = crypto.createPrivateKey(process.env.ASC_KEY_P8.replace(/\r/g, ''));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = () => { const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'ES256', kid: process.env.ASC_KEY_ID.trim(), typ: 'JWT' });
  const p = b64({ iss: process.env.ASC_ISSUER_ID.trim(), iat: now, exp: now + 1100, aud: 'appstoreconnect-v1' });
  return h + '.' + p + '.' + crypto.sign('sha256', Buffer.from(h + '.' + p), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url'); };
const fail = (m) => { console.log('::error::' + m); process.exit(1); };
async function call(method, path, body) {
  const r = await fetch(path.startsWith('http') ? path : API + path, { method, headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = {}; try { j = t ? JSON.parse(t) : {}; } catch { }
  if (r.status >= 300) { const e = (j.errors || []).map(x => `${x.title}: ${x.detail}`).join(' / ') || t.slice(0, 400); const err = new Error(`${method} ${path} → ${r.status} ${e}`); err.status = r.status; throw err; }
  return j;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const app = (await call('GET', `/apps?filter[bundleId]=${BUNDLE}`)).data?.[0]; if (!app) fail('앱을 못 찾았어요 ' + BUNDLE);
console.log('앱', app.attributes.name);

// 1) 빌드 찾기 (처리 끝날 때까지 최대 40분 기다림)
let build;
for (let i = 0; i < 80; i++) {
  const q = buildArg && buildArg !== 'latest' ? `&filter[version]=${buildArg}` : '';
  const list = (await call('GET', `/builds?filter[app]=${app.id}&filter[preReleaseVersion.version]=${version}${q}&sort=-uploadedDate&limit=1`)).data || [];
  build = list[0];
  if (build && build.attributes.processingState === 'VALID') break;
  console.log(build ? `빌드 ${build.attributes.version} 처리 중 (${build.attributes.processingState})…` : '빌드가 아직 안 보여요…');
  if (build && ['FAILED', 'INVALID'].includes(build.attributes.processingState)) fail('애플이 빌드를 받지 않았어요: ' + build.attributes.processingState);
  await sleep(30000);
}
if (!build || build.attributes.processingState !== 'VALID') fail('빌드 처리가 너무 오래 걸려요. 나중에 다시 실행해 주세요.');
console.log('빌드', build.attributes.version);
if (build.attributes.usesNonExemptEncryption == null) await call('PATCH', `/builds/${build.id}`, { data: { type: 'builds', id: build.id, attributes: { usesNonExemptEncryption: false } } });

// 2) 앱스토어 버전 (없으면 만들기)
let ver = (await call('GET', `/apps/${app.id}/appStoreVersions?filter[versionString]=${version}&filter[platform]=IOS`)).data?.[0];
if (!ver) {
  ver = (await call('POST', '/appStoreVersions', { data: { type: 'appStoreVersions', attributes: { platform: 'IOS', versionString: version, releaseType: 'AFTER_APPROVAL' }, relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data;
  console.log('새 버전 만듦', version);
}
console.log('버전 상태', ver.attributes.appStoreState || ver.attributes.appVersionState);
// 이미 심사 대기 중이면 (새 빌드로 바꾸려고) 기존 제출을 취소하고 다시 제출
if (['WAITING_FOR_REVIEW', 'IN_REVIEW'].includes(ver.attributes.appStoreState || ver.attributes.appVersionState)) {
  const subs = (await call('GET', `/reviewSubmissions?filter[app]=${app.id}&filter[platform]=IOS&filter[state]=WAITING_FOR_REVIEW,IN_REVIEW`)).data || [];
  for (const sb of subs) { await call('PATCH', `/reviewSubmissions/${sb.id}`, { data: { type: 'reviewSubmissions', id: sb.id, attributes: { canceled: true } } }); console.log('기존 심사 제출 취소', sb.id); }
  for (let i = 0; i < 40; i++) {
    await sleep(15000);
    ver = (await call('GET', `/appStoreVersions/${ver.id}`)).data;
    const st = ver.attributes.appStoreState || ver.attributes.appVersionState; console.log('버전 상태', st);
    if (!['WAITING_FOR_REVIEW', 'IN_REVIEW'].includes(st)) break;
  }
}
await call('PATCH', `/appStoreVersions/${ver.id}/relationships/build`, { data: { type: 'builds', id: build.id } });
console.log('버전에 빌드를 붙였어요');

// 3) 새로운 기능 (모든 언어에 같은 글)
if (notes) {
  const locs = (await call('GET', `/appStoreVersions/${ver.id}/appStoreVersionLocalizations`)).data || [];
  for (const l of locs) {
    try { await call('PATCH', `/appStoreVersionLocalizations/${l.id}`, { data: { type: 'appStoreVersionLocalizations', id: l.id, attributes: { whatsNew: notes.slice(0, 4000) } } }); console.log('새 기능 글 넣음', l.attributes.locale); }
    catch (e) { console.log('새 기능 글 건너뜀', l.attributes.locale, e.message); }
  }
}
if (mode !== 'submit') { console.log('완료: 빌드만 붙였어요 (심사 제출은 안 함)'); process.exit(0); }

// 4) 심사 제출
let sub = ((await call('GET', `/reviewSubmissions?filter[app]=${app.id}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW`)).data || [])[0];
if (!sub) sub = (await call('POST', '/reviewSubmissions', { data: { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data;
try { await call('POST', '/reviewSubmissionItems', { data: { type: 'reviewSubmissionItems', relationships: { reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } }, appStoreVersion: { data: { type: 'appStoreVersions', id: ver.id } } } } }); }
catch (e) { if (!/already|ENTITY_ERROR.RELATIONSHIP|duplicate/i.test(e.message)) throw e; console.log('이미 들어 있음'); }
await call('PATCH', `/reviewSubmissions/${sub.id}`, { data: { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } } });
console.log(`완료: ${version} (빌드 ${build.attributes.version}) 심사 제출`);
