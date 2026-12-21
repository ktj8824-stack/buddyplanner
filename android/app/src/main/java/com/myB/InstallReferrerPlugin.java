package com.myB;

import android.util.Log;

import com.android.installreferrer.api.InstallReferrerClient;
import com.android.installreferrer.api.InstallReferrerStateListener;
import com.android.installreferrer.api.ReferrerDetails;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 카톡 '앱 설치하고 받기' → 플레이스토어로 설치한 뒤 처음 열 때,
 * 스토어 주소에 실어 보낸 일정 정보(referrer)를 읽어 공유받은 일정을 이어서 보여 줍니다.
 */
@CapacitorPlugin(name = "InstallReferrer")
public class InstallReferrerPlugin extends Plugin {
    private static final String TAG = "InstallReferrer";

    @PluginMethod
    public void get(PluginCall call) {
        final InstallReferrerClient client;
        try {
            client = InstallReferrerClient.newBuilder(getContext()).build();
        } catch (Throwable t) {
            Log.w(TAG, "만들기 실패", t);
            JSObject r = new JSObject(); r.put("referrer", ""); call.resolve(r); return;
        }
        final boolean[] done = { false };
        try {
            client.startConnection(new InstallReferrerStateListener() {
                @Override
                public void onInstallReferrerSetupFinished(int code) {
                    if (done[0]) return; done[0] = true;
                    JSObject r = new JSObject();
                    String ref = "";
                    try {
                        if (code == InstallReferrerClient.InstallReferrerResponse.OK) {
                            ReferrerDetails d = client.getInstallReferrer();
                            if (d != null && d.getInstallReferrer() != null) ref = d.getInstallReferrer();
                        }
                    } catch (Throwable t) { Log.w(TAG, "읽기 실패", t); }
                    r.put("referrer", ref);
                    call.resolve(r);
                    try { client.endConnection(); } catch (Throwable ignore) { }
                }

                @Override
                public void onInstallReferrerServiceDisconnected() {
                    if (done[0]) return; done[0] = true;
                    JSObject r = new JSObject(); r.put("referrer", ""); call.resolve(r);
                }
            });
        } catch (Throwable t) {
            Log.w(TAG, "연결 실패", t);
            if (!done[0]) { done[0] = true; JSObject r = new JSObject(); r.put("referrer", ""); call.resolve(r); }
        }
    }
}
