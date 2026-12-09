package com.worldforge.app;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Native alpha store. Keeps the exported WorldForge JSON shape while the UI is migrated. */
public final class NativeStore extends SQLiteOpenHelper {
    private static final String DB_NAME = "worldforge-native.db";
    private static final int DB_VERSION = 1;

    public NativeStore(Context context) { super(context, DB_NAME, null, DB_VERSION); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE worlds (id TEXT PRIMARY KEY, name TEXT NOT NULL, raw TEXT NOT NULL)");
        db.execSQL("CREATE TABLE entries (id TEXT PRIMARY KEY, world_id TEXT, name TEXT, type TEXT, date TEXT, body TEXT, raw TEXT NOT NULL)");
        db.execSQL("CREATE TABLE maps (id TEXT PRIMARY KEY, world_id TEXT, name TEXT, raw TEXT NOT NULL)");
        db.execSQL("CREATE TABLE edges (id TEXT PRIMARY KEY, world_id TEXT, raw TEXT NOT NULL)");
        db.execSQL("CREATE TABLE meta (world_id TEXT, key TEXT, value TEXT, PRIMARY KEY(world_id,key))");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) { }

    public void clearWorld(String worldId) {
        SQLiteDatabase db = getWritableDatabase();
        db.delete("entries", "world_id=?", new String[]{worldId});
        db.delete("maps", "world_id=?", new String[]{worldId});
        db.delete("edges", "world_id=?", new String[]{worldId});
        db.delete("meta", "world_id=?", new String[]{worldId});
        db.delete("worlds", "id=?", new String[]{worldId});
    }

    public void importWorld(JSONObject pack) throws Exception {
        JSONObject world = pack.optJSONObject("world");
        if (world == null) throw new IllegalArgumentException("JSON 中没有 world");
        String worldId = world.optString("id", "native-" + System.currentTimeMillis());
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
        clearWorld(worldId);
        ContentValues wv = new ContentValues();
        wv.put("id", worldId); wv.put("name", world.optString("name", "未命名世界")); wv.put("raw", world.toString());
        db.insertOrThrow("worlds", null, wv);

        JSONArray entries = pack.optJSONArray("entries");
        if (entries != null) for (int i = 0; i < entries.length(); i++) {
            JSONObject item = entries.optJSONObject(i); if (item == null) continue;
            ContentValues v = new ContentValues();
            v.put("id", item.optString("id", "entry-" + i)); v.put("world_id", worldId);
            v.put("name", item.optString("name", "未命名条目")); v.put("type", item.optString("type", "其他"));
            JSONObject fields = item.optJSONObject("fields");
            v.put("date", fields == null ? "" : fields.optString("日期", ""));
            v.put("body", item.optString("body", "")); v.put("raw", item.toString());
            db.insertWithOnConflict("entries", null, v, SQLiteDatabase.CONFLICT_REPLACE);
        }
        copyRawArray(db, "maps", pack.optJSONArray("maps"), worldId, true);
        copyRawArray(db, "edges", pack.optJSONArray("edges"), worldId, false);
        JSONObject meta = pack.optJSONObject("meta");
        if (meta != null) {
            JSONArray names = meta.names();
            if (names != null) for (int i = 0; i < names.length(); i++) {
                String key = names.optString(i); ContentValues v = new ContentValues();
                v.put("world_id", worldId); v.put("key", key); v.put("value", meta.opt(key).toString());
                db.insertWithOnConflict("meta", null, v, SQLiteDatabase.CONFLICT_REPLACE);
            }
        }
        db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    private void copyRawArray(SQLiteDatabase db, String table, JSONArray array, String worldId, boolean named) {
        if (array == null) return;
        for (int i = 0; i < array.length(); i++) {
            JSONObject item = array.optJSONObject(i); if (item == null) continue;
            ContentValues v = new ContentValues(); String id = item.optString("id", table + "-" + i);
            v.put("id", id); v.put("world_id", worldId); v.put(named ? "name" : "raw", named ? item.optString("name", "地图") : item.toString());
            if (named) v.put("raw", item.toString());
            db.insertWithOnConflict(table, null, v, SQLiteDatabase.CONFLICT_REPLACE);
        }
    }

    public List<WorldRow> worlds() {
        ArrayList<WorldRow> result = new ArrayList<>();
        Cursor c = getReadableDatabase().rawQuery("SELECT id,name FROM worlds ORDER BY name", null);
        try { while (c.moveToNext()) result.add(new WorldRow(c.getString(0), c.getString(1))); } finally { c.close(); }
        return result;
    }

    public List<EntryRow> entries(String worldId, String type) {
        ArrayList<EntryRow> result = new ArrayList<>();
        String where = type == null ? "world_id=?" : "world_id=? AND type=?";
        String[] args = type == null ? new String[]{worldId} : new String[]{worldId, type};
        Cursor c = getReadableDatabase().rawQuery("SELECT id,name,type,date,body FROM entries WHERE " + where + " ORDER BY date,name", args);
        try { while (c.moveToNext()) result.add(new EntryRow(c.getString(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4))); } finally { c.close(); }
        return result;
    }

    public int count(String table, String worldId) {
        Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM " + table + " WHERE world_id=?", new String[]{worldId});
        try { return c.moveToFirst() ? c.getInt(0) : 0; } finally { c.close(); }
    }

    public JSONObject exportWorld(String worldId) throws Exception {
        SQLiteDatabase db = getReadableDatabase(); JSONObject out = new JSONObject();
        Cursor w = db.rawQuery("SELECT raw FROM worlds WHERE id=?", new String[]{worldId});
        if (!w.moveToFirst()) { w.close(); throw new IllegalArgumentException("没有可导出的世界"); }
        out.put("format", "worldforge-world"); out.put("version", 1); out.put("exportedAt", System.currentTimeMillis()); out.put("world", new JSONObject(w.getString(0))); w.close();
        out.put("entries", rawArray(db, "entries", worldId)); out.put("maps", rawArray(db, "maps", worldId)); out.put("edges", rawArray(db, "edges", worldId));
        JSONObject meta = new JSONObject(); Cursor m = db.rawQuery("SELECT key,value FROM meta WHERE world_id=?", new String[]{worldId});
        try { while (m.moveToNext()) meta.put(m.getString(0), new JSONObject(m.getString(1))); } catch (Exception ignored) { } finally { m.close(); }
        out.put("meta", meta); out.put("covers", new JSONArray()); return out;
    }

    private JSONArray rawArray(SQLiteDatabase db, String table, String worldId) throws Exception {
        JSONArray out = new JSONArray(); Cursor c = db.rawQuery("SELECT raw FROM " + table + " WHERE world_id=?", new String[]{worldId});
        try { while (c.moveToNext()) out.put(new JSONObject(c.getString(0))); } finally { c.close(); } return out;
    }

    public static final class WorldRow { public final String id, name; WorldRow(String i, String n) { id=i; name=n; } }
    public static final class EntryRow { public final String id,name,type,date,body; EntryRow(String i,String n,String t,String d,String b){id=i;name=n;type=t;date=d;body=b;} }
}
