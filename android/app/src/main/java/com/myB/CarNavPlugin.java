package com.myB;

import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * 차에 타면 자동 길안내 (JM 플래너 공통 · 12-08) — js/carauto.js 가 Capacitor.Plugins.CarNav 로 부름
 *  setCar({ json }) · carStatus() → { json } · requestCarPermission() · requestNotifyPermission() · openCarSettings({ which })
 */
@CapacitorPlugin(name = "CarNav", permissions = {
        @Permission(alias = "car", strings = { "android.permission.BLUETOOTH_CONNECT" }),
        @Permission(alias = "notify", strings = { "android.permission.POST_NOTIFICATIONS" })
})
public class CarNavPlugin extends Plugin {

    @PluginMethod
    public void setCar(PluginCall call) {
        CarNav.setCar(getContext(), call.getString("json", "{}"));
        call.resolve();
    }

    @PluginMethod
    public void carStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("json", CarNav.status(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void requestCarPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 31 || getPermissionState("car") == PermissionState.GRANTED) { call.resolve(); return; }
        requestPermissionForAlias("car", call, "permDone");
    }

    @PluginMethod
    public void requestNotifyPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notify") == PermissionState.GRANTED) { call.resolve(); return; }
        requestPermissionForAlias("notify", call, "permDone");
    }

    @PermissionCallback
    private void permDone(PluginCall call) { call.resolve(); }

    @PluginMethod
    public void openCarSettings(PluginCall call) {
        CarNav.openSettings(getContext(), call.getString("which", "app"));
        call.resolve();
    }
}
