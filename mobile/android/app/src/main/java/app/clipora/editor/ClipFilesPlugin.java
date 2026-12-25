package app.clipora.editor;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.database.Cursor;
import android.webkit.MimeTypeMap;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;

/**
 * Saving and sharing what Clipora makes (videos, pictures, sounds, project files). An Android WebView can't save a
 * download made in the page, so the page sends the file here in pieces (begin, append, then save or share):
 * save puts it in Downloads > Clipora, share opens Android's share sheet. Files wait in the app's own cache until
 * saved or shared; the cache is cleared of them when the app starts.
 */
@CapacitorPlugin(name = "ClipFiles")
public class ClipFilesPlugin extends Plugin {
    private static final String FOLDER = "Clipora";

    @Override
    public void load() {
        deleteAll(exportsDir());
    }

    private File exportsDir() {
        return new File(getContext().getCacheDir(), "exports");
    }

    /** A plain file name: no folders, nothing Android won't take. */
    static String safeName(String name) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        if (n.isEmpty() || n.equals(".") || n.equals("..")) n = "Clipora file";
        return n.length() > 120 ? n.substring(n.length() - 120) : n;
    }

    private File fileFor(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || !id.matches("[0-9a-f-]{36}")) return null;
        File dir = new File(exportsDir(), id);
        File[] list = dir.listFiles();
        return list != null && list.length == 1 ? list[0] : null;
    }

    /**
     * The type Downloads is told, from the file's own name: Android adds the type's usual ending to a name that lacks
     * it (a .clipora project, which is a zip inside, would become "name.clipora.zip"), and keeps any name for a file
     * of no particular type.
     */
    static String mimeByName(String name) {
        int dot = name.lastIndexOf('.');
        String ext = dot >= 0 ? name.substring(dot + 1).toLowerCase(java.util.Locale.ROOT) : "";
        String m = ext.isEmpty() ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return m != null ? m : "application/octet-stream";
    }

    @PluginMethod
    public void begin(PluginCall call) {
        String id = UUID.randomUUID().toString();
        File dir = new File(exportsDir(), id);
        if (!dir.mkdirs()) {
            call.reject("Couldn't make room for the file.");
            return;
        }
        try {
            if (!new File(dir, safeName(call.getString("name"))).createNewFile()) throw new IOException("exists");
        } catch (IOException e) {
            call.reject("Couldn't make room for the file.");
            return;
        }
        JSObject r = new JSObject();
        r.put("id", id);
        call.resolve(r);
    }

    @PluginMethod
    public void append(PluginCall call) {
        File f = fileFor(call);
        String data = call.getString("data");
        if (f == null || data == null) {
            call.reject("That file is gone.");
            return;
        }
        try (OutputStream out = new FileOutputStream(f, true)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
            JSObject r = new JSObject();
            r.put("size", f.length());
            call.resolve(r);
        } catch (IOException | IllegalArgumentException e) {
            call.reject("Couldn't write the file: " + e.getMessage());
        }
    }

    /** Copies the file into Downloads > Clipora, under its own name (Android adds a number if that's taken). */
    @PluginMethod
    public void save(PluginCall call) {
        File f = fileFor(call);
        if (f == null) {
            call.reject("That file is gone.");
            return;
        }
        String mime = mimeByName(f.getName());
        ContentResolver cr = getContext().getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.getName());
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (uri == null) {
            call.reject("Android didn't let Clipora save to Downloads.");
            return;
        }
        try (InputStream in = new FileInputStream(f); OutputStream out = cr.openOutputStream(uri)) {
            if (out == null) throw new IOException("no output");
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } catch (IOException e) {
            cr.delete(uri, null, null);
            call.reject("Couldn't save the file: " + e.getMessage());
            return;
        }
        ContentValues done = new ContentValues();
        done.put(MediaStore.MediaColumns.IS_PENDING, 0);
        cr.update(uri, done, null, null);
        deleteAll(f.getParentFile());
        JSObject r = new JSObject();
        r.put("folder", Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
        try (Cursor c = cr.query(uri, new String[] { MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) r.put("name", c.getString(0));
        } catch (Exception ignored) {}
        call.resolve(r);
    }

    /** Opens Android's share sheet with the file. The file stays in the cache until the app next starts. */
    @PluginMethod
    public void share(PluginCall call) {
        File f = fileFor(call);
        if (f == null) {
            call.reject("That file is gone.");
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(call.getString("mime", "application/octet-stream"));
        send.putExtra(Intent.EXTRA_STREAM, uri);
        String title = call.getString("title");
        if (title != null) send.putExtra(Intent.EXTRA_TITLE, title);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, title);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(chooser);
                call.resolve();
            } catch (Exception e) {
                call.reject("Android couldn't open the share sheet.");
            }
        });
    }

    /** The app's version and Android's, for Settings > App. */
    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        try {
            PackageInfo p = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            r.put("version", p.versionName);
        } catch (Exception e) {
            r.put("version", "");
        }
        r.put("android", Build.VERSION.RELEASE);
        // a test build (debuggable, Android's debug key) or a release build (Clipora's release key)
        boolean test = (getContext().getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        r.put("build", test ? "test" : "release");
        PackageInfo wv = WebView.getCurrentWebViewPackage();
        r.put("webview", wv != null ? wv.versionName : "");
        call.resolve(r);
    }

    @PluginMethod
    public void discard(PluginCall call) {
        File f = fileFor(call);
        if (f != null) deleteAll(f.getParentFile());
        call.resolve();
    }

    private static void deleteAll(File f) {
        if (f == null || !f.exists()) return;
        File[] list = f.listFiles();
        if (list != null) for (File c : list) deleteAll(c);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
