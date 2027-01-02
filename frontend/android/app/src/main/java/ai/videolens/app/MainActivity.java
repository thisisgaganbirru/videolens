package ai.videolens.app;

import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // Refinement 5, THM-01b: the app's own theme choice (mirrored natively by
    // NativeThemePlugin) becomes AppCompat's default night mode before
    // AppCompat resolves this activity's configuration in attachBaseContext,
    // so the window background, @color/app_background and SystemBars' DEFAULT
    // style all follow the app's choice from the first frame, not the OS.
    @Override
    protected void attachBaseContext(Context newBase) {
        NativeThemePlugin.applyStored(newBase);
        super.attachBaseContext(newBase);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge is built.
        registerPlugin(NativeThemePlugin.class);
        // Refinement 14: the system font scale reaches the page as its root
        // font-size, not as WebView text zoom. See FontScalePlugin.
        registerPlugin(FontScalePlugin.class);
        super.onCreate(savedInstanceState);
        // Capacitor 9 no longer turns edge-to-edge on itself; SystemBars
        // (insetsHandling "css") still reports the insets to the page.
        EdgeToEdge.enable(this);
        applyNightBackground();
        closeOnBackWhenWebViewTooOld();
        handleSharedText(getIntent());
    }

    // Below android.minWebViewVersion Capacitor opens update-webview.html, a
    // page without the JavaScript bridge, so nothing listens for Back and
    // @capacitor/app swallows the press. Added after the plugins' own
    // callback, so this one is asked first.
    private void closeOnBackWhenWebViewTooOld() {
        if (getBridge() == null || getBridge().isMinimumWebViewInstalled()) return;
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                finish();
            }
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // uiMode is in the manifest's configChanges, so a night-mode flip does
        // not recreate the activity; resources resolve against the new
        // configuration here, so re-read the colour. This also covers a live
        // in-app theme change: AppCompat.setDefaultNightMode lands here too
        // (refinement 5), instead of recreating. super (BridgeActivity) also
        // hands the change to every plugin: NativeThemePlugin reports the OS
        // night state to the page from there (refinement 7, THM-01b-6), and
        // FontScalePlugin applies a live system font-size change (refinement 14;
        // fontScale is in configChanges since refinement 11, so the activity and
        // the open result survive the change).
        applyNightBackground();
    }

    // Refinement 3, #3. capacitor.config.ts `backgroundColor` takes one value,
    // and Bridge applies it to the WebView during super.onCreate(): light, so a
    // dark-mode launch flashed light between the splash and the page's first
    // paint. Override it with @color/app_background, which is night-qualified
    // (values/ #F6F4EE, values-night/ #0E100F, same as the splash). Same frame
    // as the Bridge's own call, before anything is drawn. It only shows until
    // the page paints its own background. Since refinement 5 the night
    // qualifier follows the app's own choice (see attachBaseContext), not
    // only the OS.
    private void applyNightBackground() {
        int color = ContextCompat.getColor(this, R.color.app_background);
        getWindow().getDecorView().setBackgroundColor(color);
        if (getBridge() != null) {
            WebView webView = getBridge().getWebView();
            if (webView != null) webView.setBackgroundColor(color);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleSharedText(intent);
    }

    private void handleSharedText(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction()) || !"text/plain".equals(intent.getType())) {
            return;
        }
        String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (sharedText == null || sharedText.isBlank()) {
            return;
        }

        // Consume it. Android re-delivers the launch intent to a re-created
        // activity (process death, an uncovered config change), and the web side
        // now treats an arriving share as a request to clear the screen - so a
        // replayed one would wipe a result the user is reading.
        intent.removeExtra(Intent.EXTRA_TEXT);

        String script = "localStorage.setItem('videolens-shared-text', "
            + JSONObject.quote(sharedText)
            + "); window.dispatchEvent(new Event('videolens-share'));";
        getBridge().getWebView().postDelayed(
            () -> getBridge().getWebView().evaluateJavascript(script, null),
            500
        );
    }
}
