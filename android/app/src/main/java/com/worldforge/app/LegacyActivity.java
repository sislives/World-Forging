package com.worldforge.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** Native Android alpha shell. The WebView is intentionally not created here. */
public class LegacyActivity extends Activity {
    private static final int PICK_WORLD = 4101;
    private static final int SAVE_WORLD = 4102;
    private NativeStore store;
    private LinearLayout content;
    private TextView title;
    private String selectedWorldId;
    private String currentPage = "home";

    private final int ink = Color.rgb(38, 45, 49);
    private final int muted = Color.rgb(92, 105, 108);
    private final int accent = Color.rgb(47, 108, 104);
    private final int paper = Color.rgb(247, 244, 235);

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        store = new NativeStore(this);
        buildShell();
        renderHome();
    }

    private void buildShell() {
        getWindow().setStatusBarColor(Color.rgb(32, 64, 62));
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(paper);

        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setPadding(dp(20), dp(18), dp(20), dp(14));
        top.setBackgroundColor(Color.rgb(32, 64, 62));
        title = text("世界锻造", 22, Color.WHITE);
        top.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        Button importButton = button("导入");
        importButton.setOnClickListener(v -> chooseWorld());
        top.addView(importButton, smallParams());
        Button exportButton = button("导出");
        exportButton.setOnClickListener(v -> exportSelected());
        top.addView(exportButton, smallParams());
        root.addView(top, new LinearLayout.LayoutParams(-1, -2));

        ScrollView scroll = new ScrollView(this);
        content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(18), dp(18), dp(18), dp(28));
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));

        LinearLayout nav = new LinearLayout(this);
        nav.setPadding(dp(8), dp(7), dp(8), dp(8));
        nav.setGravity(Gravity.CENTER);
        nav.setBackgroundColor(Color.WHITE);
        addNav(nav, "首页", "home"); addNav(nav, "条目", "entries"); addNav(nav, "地图", "maps"); addNav(nav, "时间线", "timeline"); addNav(nav, "设置", "settings");
        root.addView(nav, new LinearLayout.LayoutParams(-1, -2));
        setContentView(root);
    }

    private void addNav(LinearLayout nav, String label, String page) {
        Button b = button(label);
        b.setTextSize(12); b.setTextColor(muted); b.setOnClickListener(v -> { currentPage = page; render(); });
        nav.addView(b, new LinearLayout.LayoutParams(0, dp(48), 1));
    }

    private void render() { if ("home".equals(currentPage)) renderHome(); else if ("entries".equals(currentPage)) renderEntries(); else if ("maps".equals(currentPage)) renderMaps(); else if ("timeline".equals(currentPage)) renderTimeline(); else renderSettings(); }

    private void renderHome() {
        clear("我的世界");
        List<NativeStore.WorldRow> worlds = store.worlds();
        if (worlds.isEmpty()) {
            card("欢迎使用原生版", "这是独立 Android 界面的 alpha 版本，不依赖网页 WebView。\n请导入旧版导出的 worldforge-world JSON 开始使用。", "选择 JSON 文件", v -> chooseWorld());
            return;
        }
        addText("本机世界", 14, muted);
        for (NativeStore.WorldRow world : worlds) {
            int entries = store.count("entries", world.id), maps = store.count("maps", world.id);
            LinearLayout row = cardBase();
            TextView name = text(world.name, 18, ink); row.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
            TextView meta = text(entries + " 条目 · " + maps + " 地图", 12, muted); row.addView(meta, new LinearLayout.LayoutParams(-2, -2));
            row.setOnClickListener(v -> { selectedWorldId = world.id; currentPage = "entries"; render(); });
            content.addView(row, marginParams(0, 8, 0, 0));
        }
    }

    private void renderEntries() {
        clear("条目图鉴");
        if (!ensureWorld()) return;
        Button all = button("全部条目"); all.setOnClickListener(v -> renderEntriesList(null)); content.addView(all, marginParams(0, 0, 0, 10));
        renderEntriesList(null);
    }

    private void renderEntriesList(String type) {
        List<NativeStore.EntryRow> rows = store.entries(selectedWorldId, type);
        if (rows.isEmpty()) { addText("还没有条目。请从旧版导出 JSON 后，在顶部点“导入”。", 15, muted); return; }
        for (NativeStore.EntryRow row : rows) {
            LinearLayout box = cardBase(); box.setOrientation(LinearLayout.VERTICAL);
            box.addView(text(row.name, 16, ink));
            box.addView(text(row.type + (row.date.isEmpty() ? "" : " · " + row.date), 12, accent));
            if (!row.body.isEmpty()) box.addView(text(row.body.length() > 140 ? row.body.substring(0, 140) + "…" : row.body, 13, muted));
            content.addView(box, marginParams(0, 0, 0, 8));
        }
    }

    private void renderMaps() {
        clear("交互地图");
        if (!ensureWorld()) return;
        int maps = store.count("maps", selectedWorldId);
        card("原生地图模块", maps + " 张地图已迁移到本地数据库。地图渲染和标记编辑将在下一阶段接入原生 Canvas。", "刷新", v -> renderMaps());
    }

    private void renderTimeline() {
        clear("世界时间线");
        if (!ensureWorld()) return;
        List<NativeStore.EntryRow> events = store.entries(selectedWorldId, "事件");
        if (events.isEmpty()) { addText("还没有事件条目。", 15, muted); return; }
        for (NativeStore.EntryRow event : events) {
            LinearLayout row = cardBase(); row.setOrientation(LinearLayout.VERTICAL);
            row.addView(text(event.date.isEmpty() ? "未定日期" : event.date, 12, accent));
            row.addView(text(event.name, 16, ink)); content.addView(row, marginParams(0, 0, 0, 8));
        }
    }

    private void renderSettings() {
        clear("设置");
        card("原生客户端", "当前手机版主界面是 Android 原生 View，不加载网页 WebView。\n版本 1.0 · 原生 alpha", null, null);
        card("数据迁移", "从旧版 WebView 版本导出“worldforge-world”JSON，再通过顶部“导入”读取。迁移成功前不会删除旧版数据。", "选择迁移文件", v -> chooseWorld());
        card("导出备份", "导出当前原生数据库中的世界、条目、地图和关系，格式兼容 WorldForge JSON。", "导出当前世界", v -> exportSelected());
        Button app = button("打开系统应用设置"); app.setOnClickListener(v -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())))); content.addView(app, marginParams(0, 10, 0, 0));
    }

    private boolean ensureWorld() {
        if (selectedWorldId != null) return true;
        List<NativeStore.WorldRow> worlds = store.worlds();
        if (!worlds.isEmpty()) { selectedWorldId = worlds.get(0).id; return true; }
        addText("请先在首页导入一个世界 JSON。", 15, muted); return false;
    }

    private void clear(String pageTitle) { title.setText(pageTitle); content.removeAllViews(); }
    private void addText(String value, int size, int color) { content.addView(text(value, size, color), marginParams(0, 0, 0, 12)); }
    private void card(String heading, String body, String action, View.OnClickListener listener) {
        LinearLayout box = cardBase(); box.setOrientation(LinearLayout.VERTICAL); box.addView(text(heading, 18, ink)); box.addView(text(body, 14, muted), marginParams(0, 8, 0, 0));
        if (action != null) { Button b = button(action); b.setOnClickListener(listener); box.addView(b, marginParams(0, 12, 0, 0)); }
        content.addView(box, marginParams(0, 0, 0, 12));
    }
    private LinearLayout cardBase() { LinearLayout box = new LinearLayout(this); box.setOrientation(LinearLayout.HORIZONTAL); box.setGravity(Gravity.CENTER_VERTICAL); box.setPadding(dp(14), dp(14), dp(14), dp(14)); box.setBackgroundColor(Color.WHITE); return box; }
    private TextView text(String value, int size, int color) { TextView t = new TextView(this); t.setText(value); t.setTextSize(size); t.setTextColor(color); t.setGravity(Gravity.CENTER_VERTICAL); return t; }
    private Button button(String label) { Button b = new Button(this); b.setText(label); b.setAllCaps(false); return b; }
    private LinearLayout.LayoutParams marginParams(int l, int t, int r, int b) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.setMargins(dp(l), dp(t), dp(r), dp(b)); return p; }
    private LinearLayout.LayoutParams smallParams() { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, -2); p.setMargins(dp(4), 0, 0, 0); return p; }
    private int dp(int n) { return (int) (n * getResources().getDisplayMetrics().density + .5f); }

    private void chooseWorld() { Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("application/json"); startActivityForResult(i, PICK_WORLD); }
    private void exportSelected() { if (!ensureWorld()) return; Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("application/json"); i.putExtra(Intent.EXTRA_TITLE, "worldforge-world.json"); startActivityForResult(i, SAVE_WORLD); }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
        try {
            if (requestCode == PICK_WORLD) {
                String json = read(data.getData()); JSONObject pack = new JSONObject(json); store.importWorld(pack);
                JSONObject world = pack.optJSONObject("world"); selectedWorldId = world == null ? null : world.optString("id", null); Toast.makeText(this, "世界已迁移到原生数据库", Toast.LENGTH_LONG).show(); renderHome();
            } else if (requestCode == SAVE_WORLD) {
                JSONObject pack = store.exportWorld(selectedWorldId); OutputStream out = getContentResolver().openOutputStream(data.getData()); if (out == null) throw new IllegalStateException("无法打开目标文件"); out.write(pack.toString(2).getBytes(StandardCharsets.UTF_8)); out.close(); Toast.makeText(this, "备份已导出", Toast.LENGTH_SHORT).show();
            }
        } catch (Exception e) { Toast.makeText(this, "操作失败：" + e.getMessage(), Toast.LENGTH_LONG).show(); }
    }
    private String read(Uri uri) throws Exception { InputStream in = getContentResolver().openInputStream(uri); if (in == null) throw new IllegalStateException("无法读取文件"); ByteArrayOutputStream out = new ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) >= 0) out.write(buf, 0, n); in.close(); return out.toString("UTF-8"); }
}
