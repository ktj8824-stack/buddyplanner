#!/usr/bin/env python3
"""플레이 콘솔에 AAB 올리기 (Google Play Developer API)
사용: PLAY_JSON=<서비스 계정 열쇠 JSON 글자> python3 play_upload.py <패키지> <aab> <트랙> <상태> <버전코드> <출시노트>
  트랙: internal | production      상태: draft(전송 직전까지) | completed(검토로 보내기)
"""
import json, os, sys, time
import requests
from google.oauth2 import service_account
from google.auth.transport.requests import Request

pkg, aab, track, status, code, notes = sys.argv[1:7]
info = json.loads(os.environ['PLAY_JSON'])
cred = service_account.Credentials.from_service_account_info(info, scopes=['https://www.googleapis.com/auth/androidpublisher'])
cred.refresh(Request())
H = {'Authorization': f'Bearer {cred.token}'}
B = f'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{pkg}'
U = f'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/{pkg}'

def msg(r):
    try:
        e = r.json().get('error', {}); return f"{e.get('status','')} · {e.get('message','')}".replace('\n', ' ')
    except Exception:
        return r.text[:600].replace('\n', ' ').replace('{', '(').replace('}', ')')

def ok(r, what):
    if r.status_code >= 300:
        print(f'::error::{what} 실패 ({r.status_code}): {msg(r)}'); sys.exit(1)
    return r.json() if r.text else {}

edit = ok(requests.post(f'{B}/edits', headers=H, json={}), '편집 시작')['id']
print('편집 번호', edit)
with open(aab, 'rb') as f:
    r = requests.post(f'{U}/edits/{edit}/bundles?uploadType=media', headers={**H, 'Content-Type': 'application/octet-stream'}, data=f, timeout=900)
b = ok(r, 'AAB 올리기')
print('올라간 버전 번호', b.get('versionCode'))
rel = {'name': f'{code}', 'versionCodes': [str(b.get('versionCode') or code)], 'status': status,
       'releaseNotes': [{'language': 'ko-KR', 'text': notes[:500]}]}
ok(requests.put(f'{B}/edits/{edit}/tracks/{track}', headers=H, json={'track': track, 'releases': [rel]}), f'{track} 트랙에 넣기')
# 이 계정은 저장하면 검토 전송이 자동 → changesNotSentForReview 를 붙이면 거절됨. 초안(draft) 상태는 저장해도 검토로 가지 않음
ok(requests.post(f'{B}/edits/{edit}:commit', headers=H), '저장')
print(f'완료: {track} · {"검토 전송 전(임시 저장)" if status == "draft" else "검토로 보냄"} · 버전 {rel["versionCodes"][0]}')
