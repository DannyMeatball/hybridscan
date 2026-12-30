package com.danny.hybridscan;

import android.app.Activity;
import android.bluetooth.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

/** Thin native shell: Bluetooth serial link + file saving. All screens and decoding live in assets/. No INTERNET permission. */
public class MainActivity extends Activity {
  static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
  static final String BT = "android.permission.BLUETOOTH_CONNECT";
  WebView web;
  final ExecutorService io = Executors.newSingleThreadExecutor();
  volatile BluetoothSocket sock;
  volatile InputStream in;
  volatile OutputStream out;
  String pendingSave;

  @Override public void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    getWindow().setStatusBarColor(Color.rgb(14, 19, 24));
    getWindow().setNavigationBarColor(Color.rgb(20, 27, 34));
    web = new WebView(this);
    web.setBackgroundColor(Color.rgb(14, 19, 24));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    web.setWebViewClient(new WebViewClient());
    web.addJavascriptInterface(new Bridge(), "Native");
    setContentView(web);
    web.loadUrl("file:///android_asset/index.html");
  }

  @Override protected void onDestroy() { close(); io.shutdownNow(); web.destroy(); super.onDestroy(); }

  @Override public void onBackPressed() { moveTaskToBack(true); }

  @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
    boolean ok = r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED;
    js("App.onPermission(" + ok + ")");
  }

  @Override protected void onActivityResult(int req, int res, Intent d) {
    if (req != 7) return;
    boolean ok = false;
    if (res == RESULT_OK && d != null && d.getData() != null && pendingSave != null) {
      try {
        OutputStream o = getContentResolver().openOutputStream(d.getData());
        o.write(pendingSave.getBytes("UTF-8"));
        o.close();
        ok = true;
      } catch (Exception e) { ok = false; }
    }
    pendingSave = null;
    js("App.onSaved(" + ok + ")");
  }

  void js(final String code) {
    runOnUiThread(new Runnable() { public void run() { web.evaluateJavascript(code, null); } });
  }

  boolean allowed() { return Build.VERSION.SDK_INT < 31 || checkSelfPermission(BT) == PackageManager.PERMISSION_GRANTED; }

  void close() {
    BluetoothSocket s = sock;
    sock = null; in = null; out = null;
    if (s != null) try { s.close(); } catch (IOException e) { /* already closed */ }
  }

  class Bridge {
    @JavascriptInterface public String paired() {
      if (!allowed()) return "{\"state\":\"permission\"}";
      try {
        BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
        if (a == null) return "{\"state\":\"none\"}";
        if (!a.isEnabled()) return "{\"state\":\"off\"}";
        JSONArray list = new JSONArray();
        for (BluetoothDevice d : a.getBondedDevices()) {
          JSONObject o = new JSONObject();
          o.put("name", d.getName() == null ? "Unnamed device" : d.getName());
          o.put("addr", d.getAddress());
          list.put(o);
        }
        return new JSONObject().put("state", "ok").put("devices", list).toString();
      } catch (Exception e) { return "{\"state\":\"error\"}"; }
    }

    @JavascriptInterface public void askPermission() {
      runOnUiThread(new Runnable() { public void run() { requestPermissions(new String[]{BT}, 1); } });
    }

    @JavascriptInterface public void openBluetoothSettings() {
      startActivity(new Intent(android.provider.Settings.ACTION_BLUETOOTH_SETTINGS));
    }

    @JavascriptInterface public void openAppSettings() {
      startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }

    @JavascriptInterface public void connect(final String addr) {
      io.execute(new Runnable() { public void run() {
        close();
        String err = "";
        for (int attempt = 0; attempt < 3; attempt++) {
          BluetoothSocket s = null;
          try {
            BluetoothDevice d = BluetoothAdapter.getDefaultAdapter().getRemoteDevice(addr);
            s = attempt == 1 ? d.createRfcommSocketToServiceRecord(SPP) : d.createInsecureRfcommSocketToServiceRecord(SPP);
            s.connect();
            in = s.getInputStream(); out = s.getOutputStream(); sock = s;
            js("App.onLink(true,'')");
            return;
          } catch (Exception e) {
            err = String.valueOf(e.getMessage());
            if (s != null) try { s.close(); } catch (IOException x) { /* ignore */ }
            try { Thread.sleep(500); } catch (InterruptedException x) { return; }
          }
        }
        js("App.onLink(false," + JSONObject.quote(err) + ")");
      } });
    }

    @JavascriptInterface public void disconnect() { close(); }

    /** Send one command and collect everything up to the adapter's '>' prompt. */
    @JavascriptInterface public void send(final int id, final String cmd, final int timeoutMs) {
      io.execute(new Runnable() { public void run() {
        StringBuilder sb = new StringBuilder();
        String state = "timeout";
        try {
          InputStream i = in; OutputStream o = out;
          if (i == null || o == null) throw new IOException("closed");
          while (i.available() > 0) i.read();
          o.write((cmd + "\r").getBytes("US-ASCII"));
          o.flush();
          long end = SystemClock.elapsedRealtime() + timeoutMs;
          loop:
          while (SystemClock.elapsedRealtime() < end) {
            if (i.available() == 0) { Thread.sleep(3); continue; }
            while (i.available() > 0) {
              int c = i.read();
              if (c == '>') { state = "ok"; break loop; }
              if (c > 0) sb.append((char) c);
            }
          }
        } catch (InterruptedException e) { return; }
        catch (Exception e) { state = "lost"; }
        js("App.onReply(" + id + "," + JSONObject.quote(sb.toString()) + ",'" + state + "')");
      } });
    }

    @JavascriptInterface public void save(final String name, final String mime, final String text) {
      runOnUiThread(new Runnable() { public void run() {
        pendingSave = text;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(mime);
        i.putExtra(Intent.EXTRA_TITLE, name);
        try { startActivityForResult(i, 7); } catch (Exception e) { pendingSave = null; js("App.onSaved(false)"); }
      } });
    }

    @JavascriptInterface public void copy(final String text) {
      runOnUiThread(new Runnable() { public void run() {
        ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("HybridScan", text));
      } });
    }
  }
}
