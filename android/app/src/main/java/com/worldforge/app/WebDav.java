package com.worldforge.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import android.util.Base64;

/* O-218 WebDAV 原生桥：绕过 CORS 的备份通道（坚果云/群晖等） */
@CapacitorPlugin(name = "WebDav")
public class WebDav extends Plugin {

  private HttpURLConnection conn(String urlStr, String method, String user, String pass, byte[] body) throws Exception {
    HttpURLConnection c = (HttpURLConnection) new URL(urlStr).openConnection();
    c.setRequestMethod(method);
    c.setConnectTimeout(15000);
    c.setReadTimeout(30000);
    if (user != null) {
      String auth = user + ":" + (pass == null ? "" : pass);
      c.setRequestProperty("Authorization", "Basic " + Base64.encodeToString(auth.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
    }
    if (body != null) {
      c.setDoOutput(true);
      c.setFixedLengthStreamingMode(body.length);
      c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
      OutputStream os = c.getOutputStream();
      os.write(body);
      os.flush();
      os.close();
    }
    return c;
  }

  private String drain(InputStream is) throws Exception {
    ByteArrayOutputStream bo = new ByteArrayOutputStream();
    byte[] buf = new byte[8192];
    int n;
    while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
    return new String(bo.toByteArray(), StandardCharsets.UTF_8);
  }

  private int code(HttpURLConnection c) throws Exception {
    int code = c.getResponseCode();
    try { drain(c.getInputStream()); } catch (Throwable t) { }
    try { drain(c.getErrorStream()); } catch (Throwable t2) { }
    return code;
  }

  private boolean mkcol(String urlStr, String user, String pass) {
    try {
      int sp = urlStr.lastIndexOf('/');
      if (sp <= 8) return false;
      HttpURLConnection c = conn(urlStr.substring(0, sp), "MKCOL", user, pass, null);
      int code = code(c);
      return (code >= 200 && code < 300) || code == 405;
    } catch (Throwable t) { return false; }
  }

  @PluginMethod
  public void put(PluginCall call) {
    final String base = call.getString("url");
    final String path = call.getString("path");
    final String user = call.getString("user");
    final String pass = call.getString("pass");
    final String content = call.getString("content") == null ? "" : call.getString("content");
    final boolean retry = call.getBoolean("retry", true);
    if (base == null || path == null) { call.reject("参数缺失"); return; }
    new Thread(new Runnable() {
      @Override public void run() {
        try {
          String url = base.replaceAll("/+$", "") + "/" + path.replaceFirst("^/+", "");
          HttpURLConnection c = conn(url, "PUT", user, pass, content.getBytes(StandardCharsets.UTF_8));
          int code = code(c);
          if ((code == 409 || code == 404) && retry) {
            mkcol(url, user, pass);   /* 父目录不存在时先建集合再重试一次 */
            HttpURLConnection c2 = conn(url, "PUT", user, pass, content.getBytes(StandardCharsets.UTF_8));
            code = code(c2);
          }
          if (code >= 200 && code < 300) {
            JSObject ok = new JSObject();
            ok.put("ok", true);
            ok.put("code", code);
            call.resolve(ok);
          } else call.reject("WebDAV PUT 失败（HTTP " + code + "）");
        } catch (Throwable t) {
          call.reject("WebDAV 连接失败: " + t.getMessage());
        }
      }
    }).start();
  }

  @PluginMethod
  public void get(PluginCall call) {
    final String base = call.getString("url");
    final String path = call.getString("path");
    final String user = call.getString("user");
    final String pass = call.getString("pass");
    if (base == null || path == null) { call.reject("参数缺失"); return; }
    new Thread(new Runnable() {
      @Override public void run() {
        try {
          String url = base.replaceAll("/+$", "") + "/" + path.replaceFirst("^/+", "");
          HttpURLConnection c = conn(url, "GET", user, pass, null);
          int code = c.getResponseCode();
          if (code == 404) { call.reject("远端还没有备份文件"); return; }
          if (code >= 200 && code < 300) {
            JSObject ok = new JSObject();
            ok.put("ok", true);
            ok.put("content", drain(c.getInputStream()));
            call.resolve(ok);
          } else call.reject("WebDAV GET 失败（HTTP " + code + "）");
        } catch (Throwable t) {
          call.reject("WebDAV 连接失败: " + t.getMessage());
        }
      }
    }).start();
  }

  @PluginMethod
  public void test(PluginCall call) {
    final String base = call.getString("url");
    final String user = call.getString("user");
    final String pass = call.getString("pass");
    if (base == null) { call.reject("参数缺失"); return; }
    new Thread(new Runnable() {
      @Override public void run() {
        try {
          HttpURLConnection c = conn(base.replaceAll("/+$", "") + "/", "PROPFIND", user, pass, null);
          c.setRequestProperty("Depth", "0");
          int code = code(c);
          if ((code >= 200 && code < 300) || code == 207) {
            JSObject ok = new JSObject();
            ok.put("ok", true);
            call.resolve(ok);
          } else call.reject("WebDAV 测试失败（HTTP " + code + "）——检查地址/账号/密码");
        } catch (Throwable t) {
          call.reject("WebDAV 连接失败: " + t.getMessage());
        }
      }
    }).start();
  }
}