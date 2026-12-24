package app.clipora.editor;

import android.os.Bundle;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

/**
 * Clipora for Android: the same editor as the website, served from the app's own files (offline). Capacitor runs it
 * in the system WebView; this activity adds Clipora's file plugin and the headers that let the AI tools use every
 * processor core.
 */
public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClipFilesPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void load() {
        super.load();
        if (bridge == null) return;
        bridge.setWebViewClient(new IsolatedWebViewClient(bridge));
        WebSettings s = bridge.getWebView().getSettings();
        // previews and sounds start from the editor's own play button, which a tap has already started
        s.setMediaPlaybackRequiresUserGesture(false);
    }
}
