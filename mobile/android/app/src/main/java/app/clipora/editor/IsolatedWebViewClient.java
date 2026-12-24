package app.clipora.editor;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.util.HashMap;
import java.util.Map;

/**
 * Serves the app's own files as Capacitor does, plus the two headers the website sends (apps/web/public/_headers):
 * they make a page "cross-origin isolated", which the AI tools need to run on every processor core. Only the app's
 * own address gets them. Android's WebView 113 (checked in step 140) gets the headers but doesn't isolate the page,
 * so the AI tools run on one core there, as in browsers without isolation; a WebView that does isolate will use them.
 */
public class IsolatedWebViewClient extends BridgeWebViewClient {
    private final Bridge bridge;

    public IsolatedWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        WebResourceResponse r = super.shouldInterceptRequest(view, request);
        if (r == null || !ownAddress(request.getUrl())) return r;
        Map<String, String> headers = new HashMap<>();
        if (r.getResponseHeaders() != null) headers.putAll(r.getResponseHeaders());
        headers.put("Cross-Origin-Opener-Policy", "same-origin");
        headers.put("Cross-Origin-Embedder-Policy", "credentialless");
        r.setResponseHeaders(headers);
        return r;
    }

    private boolean ownAddress(Uri u) {
        Uri app = Uri.parse(bridge.getAppUrl());
        return u != null && app.getHost() != null && app.getHost().equals(u.getHost()) && app.getScheme() != null && app.getScheme().equals(u.getScheme());
    }
}
