package com.worldforge.app;

import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

/** Hybrid entry point. Legacy storage is opened only by the read-only migration plugin. */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FileSaver.class);
        registerPlugin(WebDav.class);
        registerPlugin(LegacyData.class);
        registerPlugin(MobileShell.class);
        super.onCreate(savedInstanceState);

        configureInsets();
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                View decor = getWindow().getDecorView();
                WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decor);
                if (insets != null && insets.isVisible(WindowInsetsCompat.Type.ime())) {
                    WindowCompat.getInsetsController(getWindow(), decor).hide(WindowInsetsCompat.Type.ime());
                    return;
                }
                PluginHandle handle = getBridge() == null ? null : getBridge().getPlugin("MobileShell");
                MobileShell shell = handle == null ? null : (MobileShell) handle.getInstance();
                if (shell != null && shell.dispatchBackButton()) return;
                // Keep Android's normal fallback when the web listener is not ready.
                setEnabled(false);
                try {
                    getOnBackPressedDispatcher().onBackPressed();
                } finally {
                    setEnabled(true);
                }
            }
        });
    }

    private void configureInsets() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        View decor = getWindow().getDecorView();
        if (getBridge() == null || getBridge().getWebView() == null) return;
        View webView = getBridge().getWebView();
        if (!(webView.getParent() instanceof ViewGroup)) return;
        ViewGroup root = (ViewGroup) webView.getParent();
        root.setFitsSystemWindows(false);
        decor.setPadding(0, 0, 0, 0);
        // Receive the original insets before AppCompat's intermediate content views can
        // consume them. Update the actual bridge container, not content.getChildAt(0).
        // Replaces Capacitor SystemBars' decor handler so only one layer resizes content.
        ViewCompat.setOnApplyWindowInsetsListener(decor, (view, insets) -> {
            int barsAndCutout = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();
            Insets bars = insets.getInsets(barsAndCutout);
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            int bottom = Math.max(bars.bottom, ime.bottom);
            if (root.getPaddingLeft() != bars.left || root.getPaddingTop() != bars.top
                || root.getPaddingRight() != bars.right || root.getPaddingBottom() != bottom) {
                root.setPadding(bars.left, bars.top, bars.right, bottom);
                android.util.Log.d("MobileShellInsets", "decor insets bars=" + bars + " ime=" + ime
                    + " visible=" + insets.isVisible(WindowInsetsCompat.Type.ime())
                    + " bridgeRoot=" + root.getClass().getName());
                root.post(() -> android.util.Log.d("MobileShellInsets", "layout root="
                    + root.getWidth() + "x" + root.getHeight() + " webView="
                    + webView.getWidth() + "x" + webView.getHeight() + " bottomPadding=" + root.getPaddingBottom()));
            }
            // Both AppCompat's fitting logic and WebView receive zero handled insets.
            // This prevents a second IME resize and duplicate CSS safe-area padding.
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(barsAndCutout | WindowInsetsCompat.Type.ime(), Insets.NONE)
                .setInsetsIgnoringVisibility(barsAndCutout, Insets.NONE)
                .build();
        });
        decor.post(() -> ViewCompat.requestApplyInsets(decor));
    }
}
