package com.worldforge.app;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Build;
import android.os.SystemClock;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;

import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import com.getcapacitor.Plugin;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.security.MessageDigest;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeFalse;
import static org.junit.Assume.assumeTrue;

/**
 * Real hybrid activity / WebView integration tests; no ActivityScenario or extra dependencies.
 * Run the fixture ONLY on a fresh, dedicated emulator instance 1, explicitly passing
 * -e legacyFixtureInstance 1. Existing legacy databases are always skipped, never removed.
 * Fixture imports and their web backup/status records are verified, then cleaned by owned IDs.
 * A MuMu build that disguises its emulator properties can be explicitly identified
 * with -e legacyFixtureEmulator mumu, in addition to legacyFixtureInstance=1.
 * This is an operator assertion for the dedicated session device, not device discovery.
 * SAF tests drive real DocumentsUI with UiAutomation and remove only their returned test URI.
 */
@RunWith(AndroidJUnit4.class)
public class HybridInstrumentedTest {
    private static final String LEGACY_DB = "worldforge-native.db";
    private static final long UI_TIMEOUT_MS = 5000;
    private static final long BOOT_TIMEOUT_MS = 30000;
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private MainActivity activity;
    private WebView webView;
    private boolean legacyDatabaseExistedBeforeLaunch;
    private Integer originalAccessibilityFlags;

    @Before
    public void launchRealMainActivity() throws Exception {
        Context context = instrumentation.getTargetContext();
        legacyDatabaseExistedBeforeLaunch = context.getDatabasePath(LEGACY_DB).exists();
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_MAIN);
        intent.addCategory(Intent.CATEGORY_LAUNCHER);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        // startActivitySync must run on the instrumentation thread, never the main thread.
        activity = (MainActivity) instrumentation.startActivitySync(intent);
        webView = onUi(() -> activity.getBridge().getWebView());
        assertNotNull("MainActivity must expose the real Capacitor WebView", webView);
        waitFor("Web boot", "window.__wfBooted === true", BOOT_TIMEOUT_MS);
        assertEquals(JSONObject.NULL, evaluate("window.__wfBootError || null"));
    }

    @After
    public void finishActivity() {
        if (activity != null) {
            instrumentation.runOnMainSync(() -> {
                if (!activity.isFinishing()) activity.finish();
            });
            instrumentation.waitForIdleSync();
            activity = null;
            webView = null;
        }
    }

    @Test
    public void webBootsWithNativePluginsTitleAndLegacySettingsCard() throws Exception {
        assertEquals(Boolean.TRUE, evaluate("WF.mobile.isNative()"));
        assertEquals("android", evaluate("Capacitor.getPlatform()"));
        for (String name : new String[]{"FileSaver", "WebDav", "LegacyData", "MobileShell"}) {
            assertEquals(name + " must be registered", Boolean.TRUE,
                evaluate("Capacitor.isPluginAvailable(" + JSONObject.quote(name) + ")"));
        }
        assertEquals(Boolean.TRUE, evaluate("/WorldForge/.test(document.title)"));
        assertEquals(Boolean.TRUE, evaluate("document.title.trim().length > 0"));
        showSettings();
        assertEquals(Boolean.TRUE, evaluate(
            "document.querySelector('#legacy-migration-card [data-action=legacy-list]') !== null"));
    }

    @Test
    public void legacyListWithoutDatabaseDoesNotCreateDatabase() throws Exception {
        File file = legacyDatabaseFile();
        assumeFalse("Keep existing user legacy data untouched", legacyDatabaseExistedBeforeLaunch);
        assertFalse("Boot must not create a legacy DB", file.exists());
        assertFalse(new File(file + "-wal").exists());
        assertFalse(new File(file + "-shm").exists());
        assertFalse(new File(file + "-journal").exists());
        JSONObject result = async("noDatabase",
            "return await Capacitor.Plugins.LegacyData.listWorlds();", 10000);
        assertFalse(result.getBoolean("exists"));
        assertFalse(result.getBoolean("available"));
        assertEquals(0, result.getJSONArray("worlds").length());
        assertEquals(0, result.getJSONArray("warnings").length());
        assertFalse("Read-only list must not create the DB", file.exists());
        assertFalse(new File(file + "-wal").exists());
        assertFalse(new File(file + "-shm").exists());
        assertFalse(new File(file + "-journal").exists());
    }

    @Test
    public void workerGeneratesOnePlaceAt1600x1000WhileUiHeartbeatRuns() throws Exception {
        JSONObject result = async("mapWorker",
            "if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') " +
            "throw new Error('Real Worker and OffscreenCanvas required');" +
            "const originalSync = WF.autoMapImage, originalCore = WFMapGen.generate;" +
            "let fallbackCalls = 0, beats = 0, progress = 0, maxGap = 0;" +
            "let lastBeat = performance.now(), timer;" +
            "const forbidden = function() { fallbackCalls++; throw new Error('Main-thread generation forbidden'); };" +
            "WF.autoMapImage = forbidden; WFMapGen.generate = forbidden;" +
            "const heartbeat = setInterval(function() { const now = performance.now();" +
            "maxGap = Math.max(maxGap, now-lastBeat); lastBeat = now; beats++; }, 25);" +
            "try {" +
            " const pending = WF.autoMapImageSmart('Hybrid worker test'," +
            " [{name:'Test Harbor',entryId:'hybrid-place'}],0,741,null,function(){progress++;},'classic');" +
            " const realWorker = WF._mapGenWk instanceof Worker;" +
            " const output = await Promise.race([pending,new Promise(function(_,reject){" +
            " timer=setTimeout(function(){reject(new Error('Map generation exceeded 60 seconds'));},59000);})]);" +
            " maxGap=Math.max(maxGap,performance.now()-lastBeat);" +
            " const generationBeats=beats;" +
            " if (!output) throw new Error('Worker returned no map');" +
            " const size=await new Promise(function(resolve,reject){const image=new Image();" +
            " image.onload=function(){resolve({w:image.naturalWidth,h:image.naturalHeight});};" +
            " image.onerror=function(){reject(new Error('Invalid generated JPEG'));};image.src=output.image;});" +
            " return {realWorker:realWorker,w:output.w,h:output.h,imageW:size.w,imageH:size.h," +
            " jpeg:output.image.indexOf('data:image/jpeg;base64,')===0,markers:output.markers," +
            " beats:generationBeats,maxGap:maxGap,progress:progress,fallbackCalls:fallbackCalls};" +
            "} finally { clearInterval(heartbeat);clearTimeout(timer);" +
            " if(WF._mapGenAbort) WF._mapGenAbort();" +
            " WF.autoMapImage=originalSync;WFMapGen.generate=originalCore; }", 60000);
        assertTrue(result.getBoolean("realWorker"));
        assertEquals(0, result.getInt("fallbackCalls"));
        assertEquals(1600, result.getInt("w"));
        assertEquals(1000, result.getInt("h"));
        assertEquals(1600, result.getInt("imageW"));
        assertEquals(1000, result.getInt("imageH"));
        assertTrue(result.getBoolean("jpeg"));
        JSONArray markers = result.getJSONArray("markers");
        assertEquals(1, markers.length());
        assertEquals("hybrid-place", markers.getJSONObject(0).getString("entryId"));
        assertTrue("Web UI heartbeat must advance during generation", result.getInt("beats") > 0);
        assertTrue("Web UI heartbeat stalled: " + result, result.getDouble("maxGap") < 2000);
        assertTrue("Real worker must report progress", result.getInt("progress") > 0);
    }

    @Test
    public void cancellingWorkerSettlesPromiseAndReleasesWorker() throws Exception {
        JSONObject result = async("mapCancel",
            "const original=WF.autoMapImage;let fallbackCalls=0,timer,cancelTimer;" +
            "WF.autoMapImage=function(){fallbackCalls++;throw new Error('Cancellation must not fall back');};" +
            "try {const pending=WF.autoMapImageSmart('Hybrid cancel test'," +
            "[{name:'Test Harbor',entryId:'hybrid-place'}],0,742,null,null,'classic');" +
            "const realWorker=typeof Worker==='function' && WF._mapGenWk instanceof Worker;" +
            "const abort=WF._mapGenAbort;" +
            "if(typeof abort!=='function') throw new Error('Missing live cancellation hook');" +
            "cancelTimer=setTimeout(function(){abort();},25);" +
            "const output=await Promise.race([pending,new Promise(function(_,reject){" +
            "timer=setTimeout(function(){reject(new Error('Cancelled promise stayed pending'));},5000);})]);" +
            "return {realWorker:realWorker,returnedNull:output===null,cancelled:WF._mapGenCancelFlag===true," +
            "workerReleased:WF._mapGenWk==null,taskReleased:WF.autoMapImageSmart._active==null," +
            "abortReleased:WF._mapGenAbort==null,fallbackCalls:fallbackCalls};" +
            "} finally {clearTimeout(timer);clearTimeout(cancelTimer);" +
            "if(WF._mapGenAbort) WF._mapGenAbort();WF.autoMapImage=original;}", 10000);
        for (String key : new String[]{"realWorker", "returnedNull", "cancelled", "workerReleased",
                "taskReleased", "abortReleased"}) {
            assertTrue(key + ": " + result, result.getBoolean(key));
        }
        assertEquals(0, result.getInt("fallbackCalls"));
    }

    @Test
    public void nativeBackReturnsSettingsHomeAndClosesDialogFirst() throws Exception {
        // Wait for the app's own native listener, without adding a test listener that could mask it.
        Method hasListeners = Plugin.class.getDeclaredMethod("hasListeners", String.class);
        hasListeners.setAccessible(true);
        long deadline = SystemClock.elapsedRealtime() + 10000;
        boolean ready = false;
        while (SystemClock.elapsedRealtime() < deadline) {
            ready = onUi(() -> (Boolean) hasListeners.invoke(
                activity.getBridge().getPlugin("MobileShell").getInstance(), "backButton"));
            if (ready) break;
            SystemClock.sleep(50);
        }
        assertTrue("App's MobileShell backButton listener must be registered", ready);
        showSettings();
        dispatchNativeBack();
        waitFor("Native settings -> home", "document.querySelector('#view-home.active') !== null", 10000);
        assertFalse(onUi(() -> activity.isFinishing()));

        showSettings();
        startAsync("backDialog", "return {answer:await WF.confirm('Hybrid back dialog test')};");
        waitFor("Confirmation dialog opened", "!!document.querySelector('#wf-dialog[open]')", 5000);
        // WF.actionDialog binds onclose in a timer; wait until it can settle the real promise.
        waitFor("Dialog close handler ready",
            "typeof document.getElementById('wf-dialog').onclose === 'function'", 5000);
        dispatchNativeBack();
        JSONObject closed = awaitResult("backDialog", 10000);
        assertTrue(closed.isNull("answer"));
        assertEquals(Boolean.FALSE, evaluate("!!document.querySelector('dialog[open]')"));
        assertEquals(Boolean.TRUE, evaluate("!!document.querySelector('#view-settings.active')"));
        dispatchNativeBack();
        waitFor("Settings -> home after closing dialog",
            "!!document.querySelector('#view-home.active')", 10000);
        assertFalse(onUi(() -> activity.isFinishing()));
    }

    @Test
    public void fileSaverSafSavesAndReadsExactContent() throws Exception {
        assumeFalse("MuMu DocumentsUI uid 1000 refuses URI grants; direct SAF is unverified. Run the separate opt-in MediaStore fallback test.",
            "mumu".equals(InstrumentationRegistry.getArguments().getString("legacyFixtureEmulator")));
        verifyFileSaverWritesExactContent(false);
    }

    @Test
    public void fileSaverMediaStoreFallbackWritesExactContent() throws Exception {
        assumeTrue("Explicitly enable only on the dedicated MuMu with known SAF grant restrictions",
            "true".equals(InstrumentationRegistry.getArguments().getString("mediaStoreFallbackMock")));
        verifyFileSaverWritesExactContent(true);
    }

    private void verifyFileSaverWritesExactContent(boolean requireFallback) throws Exception {
        enableAccessibilityViewIds();
        String filename = "worldforge-hybrid-" + UUID.randomUUID() + ".json";
        StringBuilder text = new StringBuilder("{\"text\":\"SAF 中文内容\\n");
        for (int i = 0; i < 256; i++) text.append("row-").append(i).append("-内容;");
        text.append("\"}");
        byte[] expected = text.toString().getBytes(StandardCharsets.UTF_8);
        String base64 = Base64.encodeToString(expected, Base64.NO_WRAP);
        assertTrue("Exercise FileSaver's large-data stash", base64.length() > 4096);
        Uri savedUri = null;
        try {
            startAsync("safSave", "return await Capacitor.Plugins.FileSaver.saveFile({name:" +
                JSONObject.quote(filename) + ",mime:'application/json',data:" + JSONObject.quote(base64) + "});");
            clickSafSave(15000);
            JSONObject result = awaitResult("safSave", 15000);
            savedUri = Uri.parse(result.getString("uri"));
            assertTrue(result.getBoolean("ok"));
            assertEquals("content", savedUri.getScheme());
            JSONObject diagnostics = safDiagnostics(result, savedUri);
            diagnostics.put("expectedBytes", expected.length);
            diagnostics.put("expectedSha256", Base64.encodeToString(
                MessageDigest.getInstance("SHA-256").digest(expected), Base64.NO_WRAP));
            // Validate the actual returned file even if the native code used MediaStore fallback.
            // The strict SAF test still rejects fallback; the dedicated fallback test requires it.
            try (InputStream input = instrumentation.getTargetContext().getContentResolver().openInputStream(savedUri);
                 ByteArrayOutputStream actual = new ByteArrayOutputStream()) {
                assertNotNull("Returned URI must be readable; SAF diagnostics=" + diagnostics, input);
                byte[] buffer = new byte[4096];
                int length;
                while ((length = input.read(buffer)) != -1) actual.write(buffer, 0, length);
                byte[] actualBytes = actual.toByteArray();
                diagnostics.put("actualBytes", actualBytes.length);
                diagnostics.put("actualSha256", Base64.encodeToString(
                    MessageDigest.getInstance("SHA-256").digest(actualBytes), Base64.NO_WRAP));
                diagnostics.put("contentVerified", java.util.Arrays.equals(expected, actualBytes));
                android.util.Log.i("HybridInstrumentedTest", "SAF diagnostics=" + diagnostics);
                assertArrayEquals("Saved content must exactly match UTF-8 bytes; SAF diagnostics=" + diagnostics,
                    expected, actualBytes);
            } catch (Exception error) {
                throw new AssertionError("Cannot read returned file; SAF diagnostics=" + diagnostics, error);
            }
            if (requireFallback) {
                assertTrue("MediaStore fallback required and exact file bytes verified. SAF diagnostics=" + diagnostics,
                    result.getBoolean("fallback"));
                assertEquals("Fallback URI must be MediaStore", "media", savedUri.getAuthority());
                android.util.Log.w("HybridInstrumentedTest",
                    "MediaStore fallback content verified; direct SAF remains unverified on this device. SAF diagnostics=" + diagnostics);
            } else {
                assertFalse("Direct SAF write required; fallback file bytes have been checked. SAF diagnostics=" + diagnostics,
                    result.optBoolean("fallback"));
            }
            assertFalse(onUi(() -> activity.isFinishing()));
        } finally {
            if (savedUri != null) {
                Context context = instrumentation.getTargetContext();
                boolean deleted = DocumentsContract.isDocumentUri(context, savedUri)
                    ? DocumentsContract.deleteDocument(context.getContentResolver(), savedUri)
                    : context.getContentResolver().delete(savedUri, null, null) == 1;
                assertTrue("Delete only the unique document created by this test", deleted);
            } else {
                dismissPendingSaf("safSave");
            }
        }
    }

    @Test
    public void fileSaverSafCancellationRejectsAndReturnsToApp() throws Exception {
        enableAccessibilityViewIds();
        showSettings();
        String filename = "worldforge-cancel-" + UUID.randomUUID() + ".txt";
        startAsync("safCancel", "try {const value=await Capacitor.Plugins.FileSaver.saveFile({name:" +
            JSONObject.quote(filename) + ",mime:'text/plain',data:'Y2FuY2Vs'});" +
            "return {resolved:true,value:value};} catch(error) {return {resolved:false,message:String(error.message||error)};}");
        try {
            waitForSafSave(15000);
            // First Back may dismiss DocumentsUI's IME; subsequent Back cancels the picker.
            dismissPendingSaf("safCancel");
            JSONObject result = awaitResult("safCancel", 10000);
            assertFalse("Cancellation must reject the plugin promise", result.getBoolean("resolved"));
            assertTrue("Cancellation reason must be preserved: " + result,
                result.getString("message").contains("已取消"));
            waitFor("App restored after SAF cancel", "!!document.querySelector('#view-settings.active')", 5000);
            assertTrue(onUi(() -> activity.hasWindowFocus()));
            assertFalse(onUi(() -> activity.isFinishing()));
        } finally {
            dismissPendingSaf("safCancel");
        }
    }

    @Test
    public void imeResizesWebViewportAndSystemBackHidesItWithoutLeavingSettings() throws Exception {
        showSettings();
        InputMethodManager ime = (InputMethodManager) instrumentation.getTargetContext()
            .getSystemService(Context.INPUT_METHOD_SERVICE);
        assumeTrue("No input method is enabled on this emulator", ime != null && !ime.getEnabledInputMethodList().isEmpty());
        JSONObject diagnostics = new JSONObject();
        try {
            onUi(() -> { ime.hideSoftInputFromWindow(webView.getWindowToken(), 0); return null; });
            assertTrue("IME must initially be hidden", waitForIme(false, 5000));
            // Wait out layout/inset animation before measuring the baseline.
            SystemClock.sleep(350);
            double baseline = viewportHeight();
            diagnostics.put("baseline", imeDiagnostics());
            evaluate("(function(){const input=document.createElement('input');input.id='__test_ime_input';" +
                "input.type='text';input.setAttribute('aria-label','Hybrid IME test');" +
                "input.style.cssText='position:fixed;top:80px;left:20px;width:220px;height:48px;z-index:2147483647;font-size:18px';" +
                "document.body.appendChild(input);return true;})()");
            onUi(() -> { webView.requestFocus(); return null; });
            evaluate("(document.getElementById('__test_ime_input').focus(),true)");
            onUi(() -> ime.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT));
            assumeTrue("Emulator did not show a software IME (check hardware-keyboard settings)", waitForIme(true, 10000));
            waitFor("Web viewport shrinks for IME", viewportExpression() + " < " + (baseline - 80), 10000);
            assertEquals(Boolean.TRUE, evaluate("document.activeElement.id === '__test_ime_input'"));
            pressSystemBack();
            assertTrue("System Back must hide IME", waitForIme(false, 10000));
            waitFor("Web viewport restored after IME", "Math.abs(" + viewportExpression() + " - " + baseline + ") < 40", 10000);
            assertEquals(Boolean.TRUE, evaluate("!!document.querySelector('#view-settings.active')"));
            assertFalse("IME Back must not finish MainActivity", onUi(() -> activity.isFinishing()));
            assertTrue("MainActivity retains focus after IME Back", onUi(() -> activity.hasWindowFocus()));
        } catch (AssertionError failure) {
            // Capture before finally hides IME/removes the focused input, preserving failure state.
            try { diagnostics.put("failure", imeDiagnostics()); }
            catch (Exception | AssertionError diagnosticError) { diagnostics.put("diagnosticError", diagnosticError.toString()); }
            android.util.Log.e("HybridInstrumentedTest", "IME diagnostics=" + diagnostics);
            throw new AssertionError(failure.getMessage() + "; IME diagnostics=" + diagnostics, failure);
        } finally {
            onUi(() -> { ime.hideSoftInputFromWindow(webView.getWindowToken(), 0); return null; });
            evaluate("(function(){const input=document.getElementById('__test_ime_input');" +
                "if(input){input.blur();input.remove();}return true;})()");
        }
    }

    @Test
    public void dispatchedInsetsResizeWebView() throws Exception {
        // Deterministic layout contract only; not a substitute for real IME/provider coverage.
        android.view.View decor = onUi(() -> activity.getWindow().getDecorView());
        android.view.View root = onUi(() -> ((android.view.ViewGroup)
            activity.findViewById(android.R.id.content)).getChildAt(0));
        WindowInsetsCompat original = onUi(() -> ViewCompat.getRootWindowInsets(decor));
        int initialHeight = onUi(() -> webView.getHeight());
        try {
            onUi(() -> {
                WindowInsetsCompat insets = new WindowInsetsCompat.Builder(original)
                    .setInsets(WindowInsetsCompat.Type.systemBars(), androidx.core.graphics.Insets.of(0, 42, 0, 0))
                    .setInsets(WindowInsetsCompat.Type.ime(), androidx.core.graphics.Insets.of(0, 0, 0, 500))
                    .setVisible(WindowInsetsCompat.Type.ime(), true).build();
                ViewCompat.dispatchApplyWindowInsets(decor, insets);
                return null;
            });
            long deadline = SystemClock.elapsedRealtime() + 3000;
            while (onUi(() -> webView.getHeight()) >= initialHeight - 300 && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(30);
            int paddingBottom = onUi(() -> root.getPaddingBottom());
            assumeTrue("Platform did not dispatch synthetic insets; expected root paddingBottom=500, actual=" + paddingBottom +
                ". Synthetic layout coverage unavailable; this does not validate real IME.", paddingBottom == 500);
            assertEquals(500, paddingBottom);
            assertTrue("Known nonzero IME insets must resize WebView", onUi(() -> webView.getHeight()) < initialHeight - 300);
        } finally {
            onUi(() -> { if (original != null) ViewCompat.dispatchApplyWindowInsets(decor, original); ViewCompat.requestApplyInsets(decor); return null; });
        }
    }

    @Test
    public void nativeHttpCloudRequestReturnsMockChoicesWithoutCors() throws Exception {
        assumeTrue("Requires host mock server and adb reverse tcp:18888 tcp:18888",
            "true".equals(InstrumentationRegistry.getArguments().getString("nativeHttpMock")));
        assertEquals(Boolean.TRUE, evaluate("WF.mobile.isNative()"));
        JSONObject response = async("nativeHttpMock",
            "return await WF.fileimport.cloudRequest({baseUrl:'http://127.0.0.1:18888/v1'," +
            "apiKey:'test-only',model:'test'},[{role:'user',content:'hybrid instrumentation mock'}],null,10000,128);", 15000);
        JSONArray choices = response.getJSONArray("choices");
        assertTrue("Mock must return completion choices", choices.length() > 0);
        String content = choices.getJSONObject(0).getJSONObject("message").getString("content");
        assertEquals("hybrid native HTTP OK", content);
    }

    @Test
    public void legacyFixtureExportsAndMigratesWithoutChangingSourceDatabase() throws Exception {
        File file = legacyDatabaseFile();
        assumeFalse("Existing legacy DB: skip fixture, never overwrite user data", file.exists());
        assumeTrue("Fixture requires explicit dedicated emulator instance 1 opt-in",
            "1".equals(InstrumentationRegistry.getArguments().getString("legacyFixtureInstance")));
        assumeTrue("Fixture is emulator-only", isEmulator());
        for (String suffix : new String[]{"-wal", "-shm", "-journal"}) {
            assumeFalse("Existing legacy sidecar: skip fixture", new File(file + suffix).exists());
        }
        String id = "hybrid-fixture-" + UUID.randomUUID();
        File parent = file.getParentFile();
        assertNotNull(parent);
        assertTrue("Create DB directory", parent.isDirectory() || parent.mkdirs());
        boolean createdByThisTest = false;
        String previousWorldId = (String) evaluate("WF.app.worldId || ''");
        try {
            // Atomically reserve an absent path; never use NativeStore, which may create real data.
            assumeTrue("Another owner created the legacy DB: skip fixture", file.createNewFile());
            createdByThisTest = true;
            createFixture(file, id);
            String originalRows = snapshotRows(file);
            byte[] originalBytes = digest(file);
            String quotedId = JSONObject.quote(id);
            JSONObject exported = async("fixtureExport",
                "return await Capacitor.Plugins.LegacyData.exportWorld({worldId:" + quotedId + "});", 10000);
            assertExportedFixture(exported, id);
            JSONObject migrated = async("fixtureImport",
                "const id=" + quotedId + ";const originalConfirm=WF.confirm;let confirmations=0;" +
                "try {const listed=await WF.mobile.listWorlds();" +
                "if(!listed || !listed.available || !listed.worlds.some(function(w){return w.id===id;}))" +
                "throw new Error('Fixture absent from WF.mobile.listWorlds');" +
                "WF.confirm=async function(){confirmations++;return true;};" +
                "const before=new Set((await WF.db.all('worlds')).map(function(w){return w.id;}));" +
                "let newId;try {newId=await WF.mobile.importWorld(id);} finally {" +
                "window.__test_fixtureCreatedWorldIds=(await WF.db.all('worlds')).filter(function(w){" +
                "return !before.has(w.id) && w.customField==='preserved' && w.desc==='fixture description';" +
                "}).map(function(w){return w.id;});}" +
                "if(!newId) throw new Error('WF.mobile.importWorld returned no copy');" +
                "const imported=await WF.app.packWorld(newId);" +
                "const backup=await WF.db.metaGet('legacyBackup_'+id);" +
                "const status=await WF.db.metaGet('legacyMigration_'+id);" +
                "const secondImport=await WF.mobile.importWorld(id);" +
                "return {listed:listed,confirmations:confirmations,newId:newId,imported:imported," +
                "backup:backup,status:status,secondImport:secondImport};" +
                "} finally {WF.confirm=originalConfirm;}", 30000);
            String newId = migrated.getString("newId");
            assertNotEquals(id, newId);
            assertEquals(1, migrated.getInt("confirmations"));
            assertTrue("Done marker must prevent repeated import", migrated.isNull("secondImport"));
            JSONObject pack = migrated.getJSONObject("imported");
            assertEquals(newId, pack.getJSONObject("world").getString("id"));
            String importedName = pack.getJSONObject("world").getString("name");
            assertTrue("Imported name must preserve base name and optional collision suffix: " + importedName,
                importedName.matches("Hybrid fixture world(?: \\([0-9]+\\))?"));
            assertEquals("fixture description", pack.getJSONObject("world").getString("desc"));
            assertEquals(2, pack.getJSONArray("entries").length());
            assertEquals(1, pack.getJSONArray("maps").length());
            assertEquals(1, pack.getJSONArray("edges").length());
            assertEquals("fixture body", pack.getJSONArray("entries").getJSONObject(0).getString("body"));
            JSONObject map = pack.getJSONArray("maps").getJSONObject(0);
            String markerEntryId = map.getJSONArray("markers").getJSONObject(0).getString("entryId");
            assertEquals(newId, map.getString("worldId"));
            assertNotEquals(id + "-place", markerEntryId);
            boolean linkedEntryFound = false;
            for (int i = 0; i < pack.getJSONArray("entries").length(); i++) {
                JSONObject entry = pack.getJSONArray("entries").getJSONObject(i);
                assertEquals(newId, entry.getString("worldId"));
                if (markerEntryId.equals(entry.getString("id"))) linkedEntryFound = true;
            }
            assertTrue("Imported marker references an imported entry", linkedEntryFound);
            assertEquals("fixture outline", metaValue(pack, "storyOutline_" + newId)
                .getJSONArray("chapters").getString(0));
            JSONObject backup = migrated.getJSONObject("backup");
            assertEquals(exported.getJSONObject("sourceRows").toString(), backup.toString());
            JSONObject status = migrated.getJSONObject("status");
            assertEquals("done", status.getString("state"));
            assertEquals(id, status.getString("oldWorldId"));
            assertEquals(newId, status.getString("newWorldId"));
            assertTrue(status.getLong("completedAt") > 0);
            assertEquals("Legacy rows must stay byte-for-byte equal as strings", originalRows, snapshotRows(file));
            assertArrayEquals("Migration must not write the source DB file", originalBytes, digest(file));
        } finally {
            if (createdByThisTest) {
                // Clean only IDs captured around this test's import, never old worlds with the same name.
                try {
                    async("fixtureCleanup", "const oldId=" + JSONObject.quote(id) + ";" +
                        "const ids=new Set(window.__test_fixtureCreatedWorldIds||[]);" +
                        "const status=await WF.db.metaGet('legacyMigration_'+oldId);" +
                        "if(status && status.oldWorldId===oldId && status.newWorldId) ids.add(status.newWorldId);" +
                        "for(const wid of ids){" +
                        "const entries=(await WF.db.all('entries')).filter(function(e){return e.worldId===wid;});" +
                        "const entryIds=new Set(entries.map(function(e){return e.id;}));" +
                        "await WF.db.delWhere('entryCovers',function(r){return entryIds.has(r.id);});" +
                        "for(const store of ['entries','maps','edges']) await WF.db.delWhere(store,function(r){return r.worldId===wid;});" +
                        "const prefixes=['storyOutline_','foreshadow_','ideas_','wbcheck_','customTypes_','calendar_'," +
                        "'scratch_','wsum_','wikiSort_','wikiView_','worldConst_','askHistory_'];" +
                        "for(const p of prefixes) await WF.db.del('meta',p+wid);" +
                        "await WF.db.del('worlds',wid);}" +
                        "await WF.db.del('meta','legacyBackup_'+oldId);" +
                        "await WF.db.del('meta','legacyMigration_'+oldId);" +
                        "const previous=" + JSONObject.quote(previousWorldId) + ";" +
                        "if(previous && await WF.db.get('worlds',previous)) await WF.app.setWorld(previous);" +
                        "return {cleaned:true};", 15000);
                } finally {
                    try { finishActivity(); }
                    finally {
                        assertTrue("Remove only the fixture owned by this test", SQLiteDatabase.deleteDatabase(file));
                    }
                }
            }
        }
    }

    private File legacyDatabaseFile() {
        return instrumentation.getTargetContext().getDatabasePath(LEGACY_DB);
    }

    private static boolean isEmulator() {
        String build = (Build.FINGERPRINT + " " + Build.MODEL + " " + Build.MANUFACTURER + " " +
            Build.BRAND + " " + Build.PRODUCT + " " + Build.HARDWARE).toLowerCase(Locale.ROOT);
        if (build.contains("generic") || build.contains("emulator") || build.contains("sdk_gphone")
                || build.contains("goldfish") || build.contains("ranchu") || build.contains("mumu")
                || build.contains("nemu")) return true;
        // MuMu can spoof HUAWEI phone properties. This explicit operator assertion is
        // accepted only alongside the separate instance=1 and absent-DB checks above.
        return "mumu".equals(InstrumentationRegistry.getArguments().getString("legacyFixtureEmulator"));
    }

    private void enableAccessibilityViewIds() {
        UiAutomation automation = instrumentation.getUiAutomation();
        AccessibilityServiceInfo info = automation.getServiceInfo();
        if (originalAccessibilityFlags == null) originalAccessibilityFlags = info.flags;
        info.flags |= AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
        automation.setServiceInfo(info);
    }

    @After
    public void restoreAccessibilityFlags() {
        if (originalAccessibilityFlags != null) {
            UiAutomation automation = instrumentation.getUiAutomation();
            AccessibilityServiceInfo info = automation.getServiceInfo();
            info.flags = originalAccessibilityFlags;
            automation.setServiceInfo(info);
            originalAccessibilityFlags = null;
        }
    }

    private static boolean isDocumentsUi(AccessibilityNodeInfo node) {
        return node != null && node.getPackageName() != null
            && node.getPackageName().toString().contains("documentsui");
    }

    // Traverse resource IDs, without depending on translated Save button text or UiAutomator.
    private static AccessibilityNodeInfo findSafSave(AccessibilityNodeInfo node, boolean enabledOnly) {
        if (node == null) return null;
        String id = node.getViewIdResourceName();
        if (isDocumentsUi(node) && id != null && (id.endsWith(":id/save")
                || id.equals("android:id/button1")) && node.isVisibleToUser()
                && (!enabledOnly || node.isEnabled())) return AccessibilityNodeInfo.obtain(node);
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child == null) continue;
            try {
                AccessibilityNodeInfo found = findSafSave(child, enabledOnly);
                if (found != null) return found;
            } finally { child.recycle(); }
        }
        return null;
    }

    private static boolean clickNodeOrParent(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo current = AccessibilityNodeInfo.obtain(node);
        try {
            for (int i = 0; current != null && i < 5; i++) {
                if (current.isEnabled() && current.isClickable()
                        && current.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
                AccessibilityNodeInfo parent = current.getParent();
                current.recycle();
                current = parent;
            }
            return false;
        } finally { if (current != null) current.recycle(); }
    }

    private static boolean clickSafLabel(AccessibilityNodeInfo node, String... labels) {
        if (node == null) return false;
        if (isDocumentsUi(node) && node.isVisibleToUser()) {
            for (String label : labels) {
                if (label.contentEquals(node.getText() == null ? "" : node.getText())
                        || label.contentEquals(node.getContentDescription() == null ? "" : node.getContentDescription())) {
                    if (clickNodeOrParent(node)) return true;
                }
            }
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child == null) continue;
            try { if (clickSafLabel(child, labels)) return true; }
            finally { child.recycle(); }
        }
        return false;
    }

    private void waitForSafSave(long timeoutMs) {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (SystemClock.elapsedRealtime() < deadline) {
            AccessibilityNodeInfo root = instrumentation.getUiAutomation().getRootInActiveWindow();
            AccessibilityNodeInfo save = null;
            try {
                save = findSafSave(root, false);
                if (save != null) return;
            } finally {
                if (save != null) save.recycle();
                if (root != null) root.recycle();
            }
            SystemClock.sleep(100);
        }
        throw new AssertionError("DocumentsUI Save resource ID did not appear");
    }

    private void clickSafSave(long timeoutMs) {
        long start = SystemClock.elapsedRealtime(), deadline = start + timeoutMs;
        boolean openedRoots = false, selectedDownloads = false;
        while (SystemClock.elapsedRealtime() < deadline) {
            AccessibilityNodeInfo root = instrumentation.getUiAutomation().getRootInActiveWindow();
            AccessibilityNodeInfo save = null;
            try {
                save = findSafSave(root, true);
                if (save != null && clickNodeOrParent(save)) return;
                // Fresh DocumentsUI may open Recent, where Save is disabled until a root is chosen.
                if (!selectedDownloads) selectedDownloads = clickSafLabel(root, "Downloads", "下载", "下载内容");
                if (!selectedDownloads && !openedRoots && SystemClock.elapsedRealtime() - start > 1500) {
                    openedRoots = clickSafLabel(root, "Show roots", "显示根目录", "显示位置", "显示菜单", "Open navigation drawer");
                }
            } finally {
                if (save != null) save.recycle();
                if (root != null) root.recycle();
            }
            SystemClock.sleep(150);
        }
        throw new AssertionError("Could not click DocumentsUI Save in a writable location");
    }

    private void pressSystemBack() {
        long time = SystemClock.uptimeMillis();
        UiAutomation automation = instrumentation.getUiAutomation();
        assertTrue("Inject system Back down", automation.injectInputEvent(
            new KeyEvent(time, time, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK, 0), true));
        assertTrue("Inject system Back up", automation.injectInputEvent(
            new KeyEvent(time, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, KeyEvent.KEYCODE_BACK, 0), true));
    }

    private void dismissPendingSaf(String resultName) throws Exception {
        String done = "!!(window[" + JSONObject.quote("__test_" + resultName) + "] || {}).done";
        long deadline = SystemClock.elapsedRealtime() + 8000;
        int backPresses = 0;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (Boolean.TRUE.equals(evaluate(done))) return;
            // Never send a cleanup Back into MainActivity, where it might navigate or exit.
            AccessibilityNodeInfo root = instrumentation.getUiAutomation().getRootInActiveWindow();
            boolean documents = isDocumentsUi(root);
            if (root != null) root.recycle();
            if (documents && backPresses < 4) {
                pressSystemBack();
                backPresses++;
                SystemClock.sleep(400);
            } else {
                SystemClock.sleep(100);
            }
        }
        fail("SAF did not settle after system Back: " + resultName);
    }

    private JSONObject safDiagnostics(JSONObject result, Uri uri) throws Exception {
        Context context = instrumentation.getTargetContext();
        JSONObject diagnostic = new JSONObject();
        diagnostic.put("device", Build.MANUFACTURER + "/" + Build.MODEL);
        diagnostic.put("sdk", Build.VERSION.SDK_INT);
        diagnostic.put("result", result);
        diagnostic.put("returnedAuthority", uri.getAuthority());
        diagnostic.put("returnedUriIsDocument", DocumentsContract.isDocumentUri(context, uri));
        diagnostic.put("returnedReadGrant", context.checkUriPermission(uri, android.os.Process.myPid(),
            android.os.Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION));
        diagnostic.put("returnedWriteGrant", context.checkUriPermission(uri, android.os.Process.myPid(),
            android.os.Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION));
        JSONArray persisted = new JSONArray();
        for (android.content.UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) {
            // Only this returned URI, never enumerate unrelated user documents in the log.
            if (uri.equals(permission.getUri())) {
                persisted.put(new JSONObject().put("read", permission.isReadPermission())
                    .put("write", permission.isWritePermission()));
            }
        }
        diagnostic.put("returnedPersistedPermissions", persisted);
        diagnostic.put("uriScope", result.optBoolean("fallback")
            ? "Returned URI is MediaStore fallback, not the original DocumentsUI URI. Its grants do not prove original SAF grants."
            : "Returned URI is the document selected in DocumentsUI.");
        diagnostic.put("originalSafGrantEvidence", result.optBoolean("fallback")
            ? "Original URI/result flags and exact write exception are not exposed by FileSaver; capture FileSaver logcat to distinguish emulator provider grants from other write errors."
            : "Direct SAF succeeded.");
        if (result.optBoolean("fallback")) {
            diagnostic.put("knownMumuGrantDifference",
                "Prior native investigation reported DocumentsUI running as system uid 1000 refusing URI grants: " +
                "For security reasons cannot issue Uri permission grant; use startActivityAsCaller. " +
                "This is prior device evidence, not a grant check of the original URI in this run; " +
                "verified fallback bytes do not validate direct SAF.");
        }
        return diagnostic;
    }

    private JSONObject imeDiagnostics() throws Exception {
        JSONObject diagnostic = onUi(() -> {
            JSONObject nativeState = new JSONObject();
            android.view.View decor = activity.getWindow().getDecorView();
            android.view.ViewGroup content = activity.findViewById(android.R.id.content);
            nativeState.put("decor", viewDiagnostics(decor));
            nativeState.put("content", viewDiagnostics(content));
            nativeState.put("bridgeRoot", viewDiagnostics(content != null && content.getChildCount() > 0
                ? content.getChildAt(0) : null));
            nativeState.put("webView", viewDiagnostics(webView));
            JSONArray parents = new JSONArray();
            android.view.ViewParent parent = webView.getParent();
            for (int i = 0; parent instanceof android.view.View && i < 8; i++) {
                parents.put(viewDiagnostics((android.view.View) parent));
                parent = parent.getParent();
            }
            nativeState.put("webParents", parents);
            nativeState.put("softInputMode", activity.getWindow().getAttributes().softInputMode);
            nativeState.put("density", activity.getResources().getDisplayMetrics().density);
            nativeState.put("windowFocus", activity.hasWindowFocus());
            nativeState.put("finishing", activity.isFinishing());
            return nativeState;
        });
        diagnostic.put("web", evaluate("(function(){const v=window.visualViewport,d=document.documentElement,b=document.body;" +
            "const input=document.getElementById('__test_ime_input'),r=input&&input.getBoundingClientRect();" +
            "return {innerWidth:innerWidth,innerHeight:innerHeight,outerWidth:outerWidth,outerHeight:outerHeight," +
            "devicePixelRatio:devicePixelRatio,clientWidth:d.clientWidth,clientHeight:d.clientHeight," +
            "bodyClientHeight:b.clientHeight,bodyScrollHeight:b.scrollHeight,scrollY:scrollY," +
            "visualViewport:v?{width:v.width,height:v.height,offsetTop:v.offsetTop,offsetLeft:v.offsetLeft," +
            "pageTop:v.pageTop,scale:v.scale}:null,activeElement:document.activeElement&&document.activeElement.id," +
            "inputRect:r?{top:r.top,bottom:r.bottom,width:r.width,height:r.height}:null};})()"));
        return diagnostic;
    }

    private static JSONObject viewDiagnostics(android.view.View view) throws Exception {
        if (view == null) return new JSONObject().put("present", false);
        int[] location = new int[2];
        view.getLocationOnScreen(location);
        android.graphics.Rect visible = new android.graphics.Rect();
        view.getWindowVisibleDisplayFrame(visible);
        JSONObject result = new JSONObject().put("class", view.getClass().getName())
            .put("width", view.getWidth()).put("height", view.getHeight())
            .put("measuredWidth", view.getMeasuredWidth()).put("measuredHeight", view.getMeasuredHeight())
            .put("x", location[0]).put("y", location[1])
            .put("padding", new JSONArray().put(view.getPaddingLeft()).put(view.getPaddingTop())
                .put(view.getPaddingRight()).put(view.getPaddingBottom()))
            .put("visibleFrame", new JSONArray().put(visible.left).put(visible.top).put(visible.right).put(visible.bottom));
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(view);
        if (insets != null) {
            androidx.core.graphics.Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            androidx.core.graphics.Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            result.put("imeVisible", insets.isVisible(WindowInsetsCompat.Type.ime()))
                .put("imeInsets", new JSONArray().put(ime.left).put(ime.top).put(ime.right).put(ime.bottom))
                .put("systemBarsInsets", new JSONArray().put(bars.left).put(bars.top).put(bars.right).put(bars.bottom))
                .put("insetsConsumed", insets.isConsumed());
        } else { result.put("rootInsets", JSONObject.NULL); }
        return result;
    }

    private boolean waitForIme(boolean visible, long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (SystemClock.elapsedRealtime() < deadline) {
            boolean current = onUi(() -> {
                // Read decor insets before MainActivity consumes IME insets at its bridge root.
                WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(activity.getWindow().getDecorView());
                return insets != null && insets.isVisible(WindowInsetsCompat.Type.ime());
            });
            if (current == visible) return true;
            SystemClock.sleep(100);
        }
        return false;
    }

    private static String viewportExpression() {
        return "(window.visualViewport ? window.visualViewport.height : window.innerHeight)";
    }

    private double viewportHeight() throws Exception {
        return ((Number) evaluate(viewportExpression())).doubleValue();
    }

    private void showSettings() throws Exception {
        evaluate("(WF.app.show('settings'), true)");
        waitFor("Legacy settings card", "!!document.querySelector('#view-settings.active #legacy-migration-card')", 10000);
    }

    private void dispatchNativeBack() throws Exception {
        onUi(() -> { activity.getOnBackPressedDispatcher().onBackPressed(); return null; });
    }

    private <T> T onUi(Callable<T> operation) throws Exception {
        AtomicReference<T> result = new AtomicReference<>();
        AtomicReference<Throwable> failure = new AtomicReference<>();
        instrumentation.runOnMainSync(() -> {
            try { result.set(operation.call()); } catch (Throwable error) { failure.set(error); }
        });
        if (failure.get() != null) throw new AssertionError("Main-thread operation failed", failure.get());
        return result.get();
    }

    private Object evaluate(String expression) throws Exception {
        return evaluate(expression, UI_TIMEOUT_MS);
    }

    private Object evaluate(String expression, long timeoutMs) throws Exception {
        CountDownLatch callback = new CountDownLatch(1);
        AtomicReference<String> raw = new AtomicReference<>();
        String script = "(function(){try{return JSON.stringify({ok:true,value:(function(){return (" +
            expression + ");})()});}catch(e){return JSON.stringify({ok:false,error:String(e.stack||e)});}})()";
        // Only enqueue evaluation on the UI thread. Waiting there deadlocks ValueCallback delivery.
        onUi(() -> {
            webView.evaluateJavascript(script, value -> { raw.set(value); callback.countDown(); });
            return null;
        });
        assertTrue("evaluateJavascript callback timed out", callback.await(timeoutMs, TimeUnit.MILLISECONDS));
        Object decoded = new JSONTokener(raw.get()).nextValue();
        assertTrue("Expected serialized JS result, got " + raw.get(), decoded instanceof String);
        JSONObject envelope = new JSONObject((String) decoded);
        assertTrue(envelope.optString("error"), envelope.getBoolean("ok"));
        return envelope.opt("value") == null ? JSONObject.NULL : envelope.get("value");
    }

    private void waitFor(String description, String expression, long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (SystemClock.elapsedRealtime() < deadline) {
            long remaining = deadline - SystemClock.elapsedRealtime();
            if (Boolean.TRUE.equals(evaluate(expression, Math.max(1, Math.min(UI_TIMEOUT_MS, remaining))))) return;
            SystemClock.sleep(50);
        }
        fail(description + " timed out; boot error: " + evaluate("window.__wfBootError || null"));
    }

    private void startAsync(String name, String body) throws Exception {
        String key = JSONObject.quote("__test_" + name);
        evaluate("(function(){const key=" + key + ";window[key]={done:false};" +
            "(async function(){" + body + "})().then(function(value){window[key]={done:true,value:value};}," +
            "function(error){window[key]={done:true,error:String(error.stack||error)};});return true;})()");
    }

    private JSONObject async(String name, String body, long timeoutMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        startAsync(name, body);
        return awaitResult(name, Math.max(1, deadline - SystemClock.elapsedRealtime()));
    }

    private JSONObject awaitResult(String name, long timeoutMs) throws Exception {
        String expression = "window[" + JSONObject.quote("__test_" + name) + "]";
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (SystemClock.elapsedRealtime() < deadline) {
            long remaining = deadline - SystemClock.elapsedRealtime();
            Object value = evaluate(expression, Math.max(1, Math.min(UI_TIMEOUT_MS, remaining)));
            if (value instanceof JSONObject) {
                JSONObject result = (JSONObject) value;
                if (result.optBoolean("done")) {
                    assertFalse(name + ": " + result.optString("error"), result.has("error"));
                    return result.getJSONObject("value");
                }
            }
            SystemClock.sleep(50);
        }
        throw new AssertionError(name + " asynchronous result timed out after " + timeoutMs + "ms");
    }

    private static void createFixture(File file, String id) throws Exception {
        try (SQLiteDatabase db = SQLiteDatabase.openDatabase(file.getAbsolutePath(), null,
                SQLiteDatabase.OPEN_READWRITE)) {
            try (Cursor journalMode = db.rawQuery("PRAGMA journal_mode=DELETE", null)) {
                assertTrue("journal_mode query must return a row", journalMode.moveToFirst());
                assertEquals("delete", journalMode.getString(0).toLowerCase(Locale.ROOT));
            }
            db.beginTransaction();
            try {
                db.execSQL("CREATE TABLE worlds (id TEXT PRIMARY KEY,name TEXT NOT NULL,raw TEXT NOT NULL)");
                db.execSQL("CREATE TABLE entries (id TEXT PRIMARY KEY,world_id TEXT,name TEXT,type TEXT,date TEXT,body TEXT,raw TEXT NOT NULL)");
                db.execSQL("CREATE TABLE maps (id TEXT PRIMARY KEY,world_id TEXT,name TEXT,raw TEXT NOT NULL)");
                db.execSQL("CREATE TABLE edges (id TEXT PRIMARY KEY,world_id TEXT,raw TEXT NOT NULL)");
                db.execSQL("CREATE TABLE meta (world_id TEXT,key TEXT,value TEXT,PRIMARY KEY(world_id,key))");
                JSONObject world = new JSONObject().put("id", id).put("name", "Hybrid fixture world")
                    .put("desc", "fixture description").put("customField", "preserved");
                db.execSQL("INSERT INTO worlds VALUES (?,?,?)", new Object[]{id, "Hybrid fixture world", world.toString()});
                for (String kind : new String[]{"place", "person"}) {
                    String entryId = id + "-" + kind;
                    JSONObject entry = new JSONObject().put("id", entryId).put("worldId", id)
                        .put("name", kind).put("type", "place".equals(kind) ? "地点" : "人物")
                        .put("body", "fixture body").put("fields", new JSONObject().put("日期", "42"));
                    db.execSQL("INSERT INTO entries VALUES (?,?,?,?,?,?,?)", new Object[]{entryId, id,
                        kind, entry.getString("type"), "42", "fixture body", entry.toString()});
                }
                JSONObject map = new JSONObject().put("id", id + "-map").put("worldId", id).put("name", "Fixture map")
                    .put("markers", new JSONArray().put(new JSONObject().put("id", "fixture-marker")
                        .put("name", "place").put("entryId", id + "-place").put("x", 50).put("y", 50)));
                db.execSQL("INSERT INTO maps VALUES (?,?,?,?)", new Object[]{id + "-map", id, "Fixture map", map.toString()});
                JSONObject edge = new JSONObject().put("id", id + "-edge").put("worldId", id)
                    .put("fromId", id + "-person").put("toId", id + "-place").put("label", "lives at");
                db.execSQL("INSERT INTO edges VALUES (?,?,?)", new Object[]{id + "-edge", id, edge.toString()});
                db.execSQL("INSERT INTO meta VALUES (?,?,?)", new Object[]{id, "storyOutline_" + id,
                    "{\"chapters\":[\"fixture outline\"]}"});
                db.execSQL("INSERT INTO meta VALUES (?,?,?)", new Object[]{id, "ideas_" + id, "[\"fixture idea\"]"});
                db.execSQL("INSERT INTO meta VALUES (?,?,?)", new Object[]{id, "scratch_" + id, "legacy unquoted text"});
                db.setVersion(1);
                db.setTransactionSuccessful();
            } finally { db.endTransaction(); }
        }
    }

    private static void assertExportedFixture(JSONObject exported, String id) throws Exception {
        JSONObject pack = exported.getJSONObject("pack");
        assertEquals("worldforge-world", pack.getString("format"));
        assertEquals(1, pack.getInt("version"));
        assertTrue(pack.getLong("exportedAt") > 0);
        JSONObject world = pack.getJSONObject("world");
        assertEquals(id, world.getString("id"));
        assertEquals("Hybrid fixture world", world.getString("name"));
        assertEquals("fixture description", world.getString("desc"));
        assertEquals("preserved", world.getString("customField"));
        assertEquals(2, pack.getJSONArray("entries").length());
        assertEquals(1, pack.getJSONArray("maps").length());
        assertEquals(1, pack.getJSONArray("edges").length());
        assertEquals(3, pack.getJSONArray("meta").length());
        assertEquals(0, pack.getJSONArray("covers").length());
        for (int i = 0; i < pack.getJSONArray("entries").length(); i++) {
            JSONObject entry = pack.getJSONArray("entries").getJSONObject(i);
            assertEquals(id, entry.getString("worldId"));
            assertEquals("fixture body", entry.getString("body"));
            assertEquals("42", entry.getJSONObject("fields").getString("日期"));
        }
        assertEquals(id + "-place", pack.getJSONArray("maps").getJSONObject(0)
            .getJSONArray("markers").getJSONObject(0).getString("entryId"));
        assertEquals(id + "-person", pack.getJSONArray("edges").getJSONObject(0).getString("fromId"));
        assertEquals(id + "-place", pack.getJSONArray("edges").getJSONObject(0).getString("toId"));
        assertEquals("fixture outline", metaValue(pack, "storyOutline_" + id).getJSONArray("chapters").getString(0));
        for (int i = 0; i < pack.getJSONArray("meta").length(); i++) {
            JSONObject item = pack.getJSONArray("meta").getJSONObject(i);
            if (item.getString("key").equals("ideas_" + id)) {
                assertEquals("fixture idea", item.getJSONArray("value").getString(0));
            }
            if (item.getString("key").equals("scratch_" + id)) {
                assertEquals("legacy unquoted text", item.getString("value"));
            }
        }
        JSONObject rows = exported.getJSONObject("sourceRows");
        for (String table : new String[]{"worlds", "entries", "maps", "edges", "meta"}) {
            assertTrue(table + " source rows must be present", rows.getJSONArray(table).length() > 0);
        }
        assertEquals(id, rows.getJSONArray("worlds").getJSONObject(0).getString("id"));
    }

    private static JSONObject metaValue(JSONObject pack, String key) throws Exception {
        JSONArray values = pack.getJSONArray("meta");
        for (int i = 0; i < values.length(); i++) {
            JSONObject item = values.getJSONObject(i);
            if (key.equals(item.getString("key"))) return item.getJSONObject("value");
        }
        throw new AssertionError("Missing meta key " + key);
    }

    private static String snapshotRows(File file) throws Exception {
        JSONArray tables = new JSONArray();
        try (SQLiteDatabase db = SQLiteDatabase.openDatabase(file.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY)) {
            for (String table : new String[]{"worlds", "entries", "maps", "edges", "meta"}) {
                JSONArray rows = new JSONArray();
                String order = "meta".equals(table) ? "world_id,key" : "id";
                try (Cursor cursor = db.rawQuery("SELECT * FROM " + table + " ORDER BY " + order, null)) {
                    while (cursor.moveToNext()) {
                        JSONArray row = new JSONArray();
                        for (int i = 0; i < cursor.getColumnCount(); i++) {
                            row.put(cursor.isNull(i) ? JSONObject.NULL : cursor.getString(i));
                        }
                        rows.put(row);
                    }
                }
                tables.put(rows);
            }
        }
        return tables.toString();
    }

    private static byte[] digest(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (FileInputStream stream = new FileInputStream(file)) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = stream.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        return digest.digest();
    }
}
