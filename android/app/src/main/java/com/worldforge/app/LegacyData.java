package com.worldforge.app;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/** Read-only bridge for the retired native alpha database. Never uses NativeStore. */
@CapacitorPlugin(name = "LegacyData")
public class LegacyData extends Plugin {
    private static final String DB_NAME = "worldforge-native.db";
    private static final String WORLDS_SQL = "SELECT id,name FROM worlds ORDER BY name,id";
    private static final String WORLD_SQL = "SELECT id,name,raw FROM worlds WHERE id=?";
    private static final String ENTRIES_SQL = "SELECT id,world_id,name,type,date,body,raw FROM entries WHERE world_id=? ORDER BY id";
    private static final String MAPS_SQL = "SELECT id,world_id,name,raw FROM maps WHERE world_id=? ORDER BY id";
    private static final String EDGES_SQL = "SELECT id,world_id,raw FROM edges WHERE world_id=? ORDER BY id";
    private static final String META_SQL = "SELECT world_id,key,value FROM meta WHERE world_id=? ORDER BY key";
    private static final String ENTRY_COUNT_SQL = "SELECT COUNT(*) FROM entries WHERE world_id=?";
    private static final String MAP_COUNT_SQL = "SELECT COUNT(*) FROM maps WHERE world_id=?";
    private static final String EDGE_COUNT_SQL = "SELECT COUNT(*) FROM edges WHERE world_id=?";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private SQLiteDatabase openExisting(File file) {
        if (!file.isFile()) throw new IllegalStateException("未发现旧版原生数据库");
        // The default corruption handler can delete a corrupt database, even during a read.
        // A migration bridge must leave all source files untouched for manual recovery.
        return SQLiteDatabase.openDatabase(file.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY, db -> { });
    }

    @PluginMethod
    public void listWorlds(PluginCall call) {
        submit(call, () -> {
            File file = getContext().getDatabasePath(DB_NAME);
            JSObject result = new JSObject();
            JSONArray worlds = new JSONArray();
            JSONArray warnings = new JSONArray();
            result.put("exists", file.isFile());
            result.put("available", false);
            result.put("worlds", worlds);
            result.put("warnings", warnings);
            if (file.isFile()) {
                try (SQLiteDatabase db = openExisting(file);
                     Cursor cursor = db.rawQuery(WORLDS_SQL, null)) {
                    while (cursor.moveToNext()) {
                        JSONObject world = new JSONObject();
                        String id = cursor.getString(0);
                        world.put("id", id == null ? JSONObject.NULL : id);
                        world.put("name", cursor.isNull(1) ? "未命名世界" : cursor.getString(1));
                        world.put("entryCount", count(db, ENTRY_COUNT_SQL, id, "entries", warnings));
                        world.put("mapCount", count(db, MAP_COUNT_SQL, id, "maps", warnings));
                        world.put("edgeCount", count(db, EDGE_COUNT_SQL, id, "edges", warnings));
                        worlds.put(world);
                    }
                    result.put("available", true);
                } catch (Exception error) {
                    warnings.put("旧库无法完整读取：" + error.getMessage());
                }
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void exportWorld(PluginCall call) {
        String worldId = call.getString("worldId");
        if (worldId == null || worldId.trim().isEmpty()) {
            call.reject("缺少 worldId");
            return;
        }
        submit(call, () -> {
            try (SQLiteDatabase db = openExisting(getContext().getDatabasePath(DB_NAME))) {
                JSONArray warnings = new JSONArray();
                JSONObject sourceRows = new JSONObject();
                JSONArray worldRows = readRows(db, WORLD_SQL, worldId);
                sourceRows.put("worlds", worldRows);
                if (worldRows.length() == 0) throw new IllegalArgumentException("没有可导出的世界");
                JSONObject row = worldRows.getJSONObject(0);
                JSONObject world = parseObjectRow(row, "worlds", warnings);
                if (world == null) world = new JSONObject();
                // The primary key is authoritative, even if raw JSON was damaged or inconsistent.
                if (!worldId.equals(world.optString("id", ""))) {
                    warnings.put("worlds/" + worldId + "：使用数据库主键恢复 world.id");
                }
                world.put("id", worldId);
                if (!world.has("name") || world.isNull("name")) world.put("name", row.opt("name"));

                JSONObject pack = new JSONObject();
                pack.put("format", "worldforge-world");
                pack.put("version", 1);
                pack.put("exportedAt", System.currentTimeMillis());
                pack.put("world", world);
                pack.put("entries", exportRawRows(db, ENTRIES_SQL, worldId, "entries", sourceRows, warnings));
                pack.put("maps", exportRawRows(db, MAPS_SQL, worldId, "maps", sourceRows, warnings));
                pack.put("edges", exportRawRows(db, EDGES_SQL, worldId, "edges", sourceRows, warnings));
                JSONArray metaRows = readOptionalRows(db, META_SQL, worldId, "meta", warnings);
                sourceRows.put("meta", metaRows);
                JSONArray meta = new JSONArray();
                for (int i = 0; i < metaRows.length(); i++) {
                    JSONObject source = metaRows.getJSONObject(i);
                    JSONObject item = new JSONObject();
                    item.put("key", source.get("key"));
                    String value = source.isNull("value") ? null : source.getString("value");
                    try {
                        item.put("value", value == null ? JSONObject.NULL : parseValue(value));
                    } catch (JSONException error) {
                        // NativeStore historically also wrote unquoted strings. Preserve them.
                        item.put("value", value);
                        warnings.put("meta/" + source.optString("key") + "：value 无法解析，保留原字符串");
                    }
                    meta.put(item);
                }
                pack.put("meta", meta);
                pack.put("covers", new JSONArray());
                JSObject result = new JSObject();
                result.put("pack", pack);
                result.put("sourceRows", sourceRows);
                result.put("warnings", warnings);
                call.resolve(result);
            }
        });
    }

    private JSONArray exportRawRows(SQLiteDatabase db, String sql, String worldId, String table,
                                    JSONObject sourceRows, JSONArray warnings) throws JSONException {
        JSONArray rows = readOptionalRows(db, sql, worldId, table, warnings);
        sourceRows.put(table, rows);
        JSONArray result = new JSONArray();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject parsed = parseObjectRow(rows.getJSONObject(i), table, warnings);
            if (parsed != null) result.put(parsed);
        }
        return result;
    }

    private JSONObject parseObjectRow(JSONObject row, String table, JSONArray warnings) {
        try {
            Object parsed = parseValue(row.getString("raw"));
            if (!(parsed instanceof JSONObject)) throw new JSONException("raw 不是 JSON 对象");
            return (JSONObject) parsed;
        } catch (JSONException error) {
            warnings.put(table + "/" + row.optString("id") + "：raw 无法解析，原始行保留在 sourceRows");
            return null;
        }
    }

    private Object parseValue(String raw) throws JSONException {
        if (raw == null || raw.trim().isEmpty()) throw new JSONException("空 JSON");
        JSONTokener tokener = new JSONTokener(raw);
        Object value = tokener.nextValue();
        if (tokener.nextClean() != 0) throw new JSONException("JSON 后有额外内容");
        return value;
    }

    private JSONArray readOptionalRows(SQLiteDatabase db, String sql, String worldId, String table, JSONArray warnings)
        throws JSONException {
        try {
            return readRows(db, sql, worldId);
        } catch (SQLiteException error) {
            warnings.put(table + "：读取失败：" + error.getMessage());
            return new JSONArray();
        }
    }

    private JSONArray readRows(SQLiteDatabase db, String sql, String worldId) throws JSONException {
        JSONArray rows = new JSONArray();
        try (Cursor cursor = db.rawQuery(sql, new String[]{worldId})) {
            while (cursor.moveToNext()) {
                JSONObject row = new JSONObject();
                for (int column = 0; column < cursor.getColumnCount(); column++) {
                    row.put(cursor.getColumnName(column), cursor.isNull(column) ? JSONObject.NULL : cursor.getString(column));
                }
                rows.put(row);
            }
        }
        return rows;
    }

    private int count(SQLiteDatabase db, String sql, String worldId, String table, JSONArray warnings) {
        try (Cursor cursor = db.rawQuery(sql, new String[]{worldId})) {
            return cursor.moveToFirst() ? cursor.getInt(0) : 0;
        } catch (SQLiteException error) {
            warnings.put(table + "：无法读取条数：" + error.getMessage());
            return -1;
        }
    }

    private void submit(PluginCall call, ReadTask task) {
        try {
            worker.execute(() -> {
                try {
                    task.run();
                } catch (Exception error) {
                    call.reject("旧版数据读取失败：" + error.getMessage());
                }
            });
        } catch (RejectedExecutionException error) {
            call.reject("旧版数据读取器已关闭，请重新打开页面");
        }
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
        super.handleOnDestroy();
    }

    private interface ReadTask {
        void run() throws Exception;
    }
}
