package com.worldforge.app;

import android.content.Intent;
import androidx.activity.result.ActivityResult;
import android.net.Uri;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.util.concurrent.atomic.AtomicReference;

@CapacitorPlugin(name = "FileSaver")
public class FileSaver extends Plugin {
    private PluginCall savedCall;
    /* 大 base64 不随 PluginCall 走：Capacitor 在 Activity onStop 时会把挂起调用的参数
       序列化进 saved-state Bundle（capacitorLastPluginCallOptions），base64 大文件
       （>500KB）直接撑爆 Binder 1MB 事务上限 → TransactionTooLargeException →
       进程崩溃 → SAF 回调丢失 → 0 字节文件。存这里，进程存活期间有效（进程死了
       回调本来也保不住）。 */
    private static final AtomicReference<String> PENDING_DATA = new AtomicReference<>(null);
    /* 超过该长度（字符）即走内存 stash */
    private static final int STASH_THRESHOLD = 4096;

    @PluginMethod
    public void saveFile(PluginCall call) {
        String name = call.getString("name");
        String data = call.getString("data");
        String mime = call.getString("mime");
        if (name == null || name.isEmpty()) { call.reject("文件名为空"); return; }
        android.util.Log.d("FileSaver", "saveFile name=" + name + " mime=" + mime + " dataLen=" + (data == null ? -1 : data.length()));
        if (data != null && data.length() > STASH_THRESHOLD) {
            PENDING_DATA.set(data);
            /* 从调用参数里剥掉大数据：让 saved-state Bundle 保持小体积 */
            try { call.getData().remove("data"); } catch (Exception e) { android.util.Log.d("FileSaver", "remove data: " + e.getMessage()); }
        }
        savedCall = call;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        /* Request URI grants. Flags express intent; the provider/system must actually
           grant access. A caller cannot repair a refused grant by requesting more flags. */
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "saveResult");
        } catch (Exception e) {
            savedCall = null;
            PENDING_DATA.set(null);
            call.reject("无法打开保存对话框: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        android.util.Log.d("FileSaver", "saveResult 触发 call=" + (call != null) + " result=" + (result != null && result.getData() != null ? result.getData() : "null"));
        /* Activity 重建场景下 savedCall 会丢，优先用 Capacitor 恢复回来的 call 参数 */
        PluginCall current = call != null ? call : savedCall;
        savedCall = null;
        if (current == null) { PENDING_DATA.set(null); return; }
        /* SAF 结果：ActivityResult.getData() = Intent，其 getData() 才是内容 Uri */
        Intent dataIntent = result != null ? result.getData() : null;
        Uri uri = dataIntent != null ? dataIntent.getData() : null;
        if (result == null || result.getResultCode() != android.app.Activity.RESULT_OK || uri == null) {
            PENDING_DATA.set(null); current.reject("已取消"); return;
        }
        final int resultFlags = dataIntent.getFlags();
        final int takeFlags = resultFlags & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        final boolean writeGranted = getContext().checkUriPermission(uri, android.os.Process.myPid(),
            android.os.Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            == android.content.pm.PackageManager.PERMISSION_GRANTED;
        android.util.Log.d("FileSaver", "SAF authority=" + uri.getAuthority() + " flags=0x"
            + Integer.toHexString(resultFlags) + " writeGranted=" + writeGranted);
        // A temporary grant is sufficient to write now. Persistence is optional and
        // takePersistableUriPermission cannot manufacture a grant the system refused.
        if ((resultFlags & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0 && takeFlags != 0) {
            try {
                getContext().getContentResolver().takePersistableUriPermission(uri, takeFlags);
                android.util.Log.d("FileSaver", "takePersistable OK flags=" + takeFlags);
            } catch (SecurityException se) {
                android.util.Log.d("FileSaver", "takePersistable 失败: " + se.getMessage());
            }
        }
        String data = null;
        byte[] bytes = null;
        try {
            /* 优先内存 stash（大数据），回落到调用参数（小数据） */
            data = PENDING_DATA.getAndSet(null);
            if (data == null) data = current.getString("data");
            if (data == null) data = "";
            android.util.Log.d("FileSaver", "saveResult dataLen=" + data.length() + " uri=" + uri);
            bytes = Base64.decode(data, Base64.DEFAULT);
            android.util.Log.d("FileSaver", "decoded bytes=" + bytes.length);
            // Truncation prevents stale trailing bytes if the user replaces a document.
            // A SecurityException is a missing grant, not a stream-mode mismatch.
            try (OutputStream os = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (os == null) throw new java.io.IOException("openOutputStream 返回 null");
                os.write(bytes);
                os.flush();
            }
            android.util.Log.d("FileSaver", "written OK");
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("fallback", false);
            ret.put("uri", uri.toString());
            current.resolve(ret);
        } catch (Exception e) {
            android.util.Log.d("FileSaver", "SAF 写入异常: " + e.getClass().getName() + " " + e.getMessage());
            /* Downloads / RELATIVE_PATH require API 29. Older devices keep the SAF error
               rather than touching Q-only APIs or asking for broad storage permission. */
            if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.Q) {
                current.reject("写入失败，请重新选择可写入的保存位置: " + e.getMessage());
                return;
            }
            /* SAF 授权被拒（部分模拟器/厂商 DocumentsUI 不落地 grant）→ MediaStore 兜底，
               直接写入公共 Download 目录（Android 10+ 无需任何授权） */
            try {
                if (bytes == null && data != null && data.length() > 0) bytes = Base64.decode(data, Base64.DEFAULT);
                if (bytes == null || bytes.length == 0) throw new java.io.IOException("无数据可写");
                String name = current.getString("name");
                String mime = current.getString("mime");
                if (name == null || name.isEmpty()) name = "worldforge-export";
                android.content.ContentResolver cr = getContext().getContentResolver();
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime == null ? "application/octet-stream" : mime);
                cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
                cv.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1);
                Uri dst = cr.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (dst == null) throw new java.io.IOException("MediaStore insert 返回 null");
                try {
                    try (OutputStream os2 = cr.openOutputStream(dst)) {
                        if (os2 == null) throw new java.io.IOException("MediaStore openOutputStream 返回 null");
                        os2.write(bytes);
                        os2.flush();
                    }
                    android.content.ContentValues ready = new android.content.ContentValues();
                    ready.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0);
                    if (cr.update(dst, ready, null, null) != 1) throw new java.io.IOException("MediaStore publish 失败");
                } catch (Exception writeError) {
                    // Remove only the new fallback row owned by this call on failure.
                    try { cr.delete(dst, null, null); } catch (Exception cleanupError) {
                        android.util.Log.w("FileSaver", "无法清理失败的兜底文件", cleanupError);
                    }
                    throw writeError;
                }
                android.util.Log.d("FileSaver", "MediaStore 兜底写入 OK: " + dst);
                JSObject ret2 = new JSObject();
                ret2.put("ok", true);
                ret2.put("fallback", true);
                ret2.put("fallbackReason", e instanceof SecurityException && !writeGranted
                    ? "SAF_URI_PERMISSION_NOT_GRANTED" : "SAF_WRITE_FAILED");
                ret2.put("safError", e.getClass().getSimpleName() + ": " + e.getMessage());
                ret2.put("requestedUri", uri.toString());
                ret2.put("resultFlags", resultFlags);
                ret2.put("uri", dst.toString());
                current.resolve(ret2);
            } catch (Exception e2) {
                android.util.Log.d("FileSaver", "MediaStore 兜底也失败: " + e2.getMessage());
                current.reject("写入失败: " + e.getMessage());
            }
        }
    }
}
