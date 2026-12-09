package com.worldforge.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Minimal native lifecycle surface used by the mobile web shell. */
@CapacitorPlugin(name = "MobileShell")
public class MobileShell extends Plugin {
    /** Called only by MainActivity's OnBackPressedDispatcher callback. */
    boolean dispatchBackButton() {
        if (!hasListeners("backButton")) return false;
        JSObject event = new JSObject();
        event.put("canGoBack", getBridge().getWebView().canGoBack());
        notifyListeners("backButton", event);
        return true;
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            call.resolve();
            getActivity().finish();
        });
    }
}
