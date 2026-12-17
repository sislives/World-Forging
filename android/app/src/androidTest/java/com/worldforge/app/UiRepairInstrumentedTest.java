package com.worldforge.app;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.io.File;
import java.io.FileOutputStream;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** Dedicated instance-1 QA only. DOM evaluation reads geometry/state; all UI actions
 * use Android touch/key events. JS writes are confined to UUID-owned DB fixtures/setup.
 * No browser, desktop pointer, account configuration or production hooks are used. */
@RunWith(AndroidJUnit4.class)
public class UiRepairInstrumentedTest {
    private final Instrumentation ins = InstrumentationRegistry.getInstrumentation();
    private MainActivity activity;
    private WebView web;
    private String world, previousWorld, testName = "setup";
    private long started;
    @org.junit.Rule public final org.junit.rules.TestWatcher result = new org.junit.rules.TestWatcher() {
        @Override protected void starting(org.junit.runner.Description d) { started=SystemClock.elapsedRealtime();testName=d.getMethodName(); }
        @Override protected void succeeded(org.junit.runner.Description d) { checkpoint("RESULT PASS duration_ms",SystemClock.elapsedRealtime()-started); }
        @Override protected void failed(Throwable e,org.junit.runner.Description d) { checkpoint("RESULT FAIL duration_ms="+(SystemClock.elapsedRealtime()-started),e.toString()); }
    };
    private final String run = "qa-ui-" + UUID.randomUUID().toString();

    @Before public void launch() throws Exception {
        assertEquals("Explicit instance-1 opt-in required", "1",
            InstrumentationRegistry.getArguments().getString("uiRepairInstance"));
        assertEquals("Explicit MuMu operator assertion required", "mumu",
            InstrumentationRegistry.getArguments().getString("uiRepairEmulator"));
        Context ctx = ins.getTargetContext();
        assertEquals("com.worldforge.app", ctx.getPackageName());
        assertEquals("1.0.1", ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),0).versionName);
        assertEquals(1000001, ctx.getPackageManager().getPackageInfo(ctx.getPackageName(),0).versionCode);
        Intent intent = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        activity = (MainActivity) ins.startActivitySync(intent);
        web = ui(() -> activity.getBridge().getWebView());
        waitJs("boot", "window.__wfBooted===true", 30000);
        if ("mapWorkerProgrammaticSyntheticGeneration".equals(testName)) {
            checkpoint("programmatic no-DB launch",js("({width:innerWidth,height:innerHeight,worker:typeof Worker,offscreen:typeof OffscreenCanvas})"));
            return;
        }
        previousWorld = String.valueOf(js("WF.app.worldId||''"));
        world = run;
        async("await WF.db.put('worlds',{id:" + q(world) + ",name:" + q(run) + ",desc:'Synthetic UI QA only',createdAt:Date.now(),updatedAt:Date.now()});await WF.app.setWorld(" + q(world) + ");return true;", 10000);
        checkpoint("launch", js("({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,version:document.querySelector('meta[name=wf-build]')?.content})"));
    }

    @After public void cleanup() throws Exception {
        if (web != null) {
            screenshot(testName);
            try {
                if ("mapWorkerProgrammaticSyntheticGeneration".equals(testName)) return;
                // Only the UUID fixture world and its scoped records. Never clear databases/storage.
                async("const wid="+q(world)+";for(const s of ['entries','maps','edges'])await WF.db.delWhere(s,r=>r.worldId===wid);"+
                    "for(const r of await WF.db.all('meta'))if(String(r.key||'').includes(wid))await WF.db.del('meta',r.key);await WF.db.del('worlds',wid);"+
                    "const prev="+q(previousWorld)+";if(prev&&await WF.db.get('worlds',prev))await WF.app.setWorld(prev);return true;",15000);
            } finally { ui(() -> { activity.finish();return null; }); }
        }
    }

    @Test public void calendarUniqueHeadingWeekColumnsAndSettings() throws Exception {
        testName="calendar";
        navigate("calendar");
        waitJs("calendar ready", "!!document.querySelector('#view-calendar .cal-grid')",10000);
        assertEquals(1, ((Number)js("document.querySelectorAll('#view-calendar h1').length")).intValue());
        assertEquals(1, ((Number)js("document.querySelectorAll('#view-calendar .cal-nav').length")).intValue());
        assertEquals(1, ((Number)js("document.querySelectorAll('#view-calendar .cal-grid').length")).intValue());
        assertEquals(1, ((Number)js("document.querySelectorAll('#view-calendar .cal-set-wrap').length")).intValue());
        assertEquals(Boolean.TRUE,js("(()=>{const h=document.querySelector('.cal-weekdays'),g=document.querySelector('.cal-grid'),n=h.children.length;return n===7&&getComputedStyle(h).gridTemplateColumns.split(' ').length===n&&getComputedStyle(g).gridTemplateColumns.split(' ').length===n;})()"));
        tap("#view-calendar [data-action=cal-next-month]");
        waitJs("next month", "document.querySelector('.cal-title').textContent.includes('生长月')||document.querySelector('.cal-title').textContent.includes('Greentide')",5000);
        tap("#view-calendar [data-action=cal-prev-month]");
        tap("#view-calendar [data-action=cal-settings]");
        waitJs("settings expanded", "document.querySelector('.cal-set-wrap').open===true",5000);
        assertEquals(Boolean.TRUE,js("!!document.querySelector('.cal-settings-panel .cal-era')"));
        checkpoint("calendar unique heading/grid,7 columns,next/previous,settings native clicks",true);
    }

    @Test public void wiki200NativeSelectionSearchAndNoOverlap() throws Exception { wiki(200); }
    @Test public void wiki1000NativeSelectionSearchAndNoOverlap() throws Exception { wiki(1000); }
    private void wiki(int count) throws Exception {
        testName="wiki"+count;
        seedEntries(count);
        checkpoint("fixture seed completed before navigation",async("return {rows:(await WF.db.all('entries')).filter(e=>e.worldId==="+q(world)+").length,raw:(await WF.db.peekRaw('entries')).filter(e=>e.worldId==="+q(world)+").length};",5000));
        navigate("wiki");
        waitJs("wiki rows", "document.querySelectorAll('#wiki-list .entry-item').length>0",30000);
        checkpoint("seeded fixture count / initial DOM rows",async("return {seeded:(await WF.db.all('entries')).filter(e=>e.worldId==="+q(world)+").length,rows:document.querySelectorAll('#wiki-list .entry-item').length};",5000));
        assertEquals(((Number)js("innerWidth<=950?100:200")).intValue(),((Number)js("document.querySelectorAll('#wiki-list .entry-item').length")).intValue());
        assertRowsSeparate();
        String rowId=String.valueOf(js("document.querySelector('#wiki-list .entry-item').dataset.id"));
        tap("#wiki-list .entry-item");
        waitJs("native row selects detail", "!!document.querySelector('#wiki-detail [data-action=wiki-edit]')",5000);
        assertEquals(Boolean.TRUE,js("document.querySelector('#wiki-list .entry-item.active')?.dataset.id==="+q(rowId)));
        if(Boolean.TRUE.equals(js("innerWidth<=950"))) {
            assertEquals(Boolean.TRUE,js("document.querySelector('#view-wiki .split').classList.contains('detail-open')"));
            tap("#wiki-detail [data-action=wiki-back-list]");
            waitJs("back to searchable list", "!document.querySelector('#view-wiki .split').classList.contains('detail-open')",5000);
        }
        type("#view-wiki [data-role=wiki-search]","qa-needle");
        waitJs("one synthetic name match", "document.querySelectorAll('#wiki-list .entry-item').length===1&&document.querySelector('#wiki-list .entry-item').textContent.includes('qa-needle')",7000);
        assertEquals(Boolean.TRUE,js("!document.querySelector('#view-wiki .split').classList.contains('detail-open')"));
        clearWikiSearch();
        waitJs("search cleared", "document.querySelectorAll('#wiki-list .entry-item').length===150",5000);
        type("#view-wiki [data-role=wiki-search]","bodyonlytoken");
        waitJs("body search", "document.querySelectorAll('#wiki-list .entry-item').length===1",7000);
        tap("#view-wiki [data-action=wiki-scope]");
        waitJs("name-only scope excludes body match", "document.querySelectorAll('#wiki-list .entry-item').length===0",5000);
        tap("#view-wiki [data-action=wiki-scope]");
        waitJs("fulltext scope restores match", "document.querySelectorAll('#wiki-list .entry-item').length===1",5000);
        clearWikiSearch();
        waitJs("rows restored", "document.querySelectorAll('#wiki-list .entry-item').length===150",5000);
        assertRowsSeparate();
        for(String mode:new String[]{"compact","gallery","cozy"}) {
            tap("#view-wiki [data-action=wiki-view][data-mode="+mode+"]");
            waitJs("wiki mode "+mode,"document.querySelector('#view-wiki [data-action=wiki-view][data-mode="+mode+"]').classList.contains('on')",5000);
            assertRowsSeparate();
            checkpoint("native mode switch and geometry",mode);
        }
        checkpoint("wiki "+count+" fixtures,native select/back/name+body search/scope/three modes,nonoverlapping geometry",true);
    }
    private void seedEntries(int count) throws Exception {
        JSONObject seeded=async("const rows=[];for(let i=0;i<"+count+";i++)rows.push({id:"+q(world)+"+'-e'+i,worldId:"+q(world)+",name:i===7?'qa-needle':'QA Entry '+String(i).padStart(4,'0'),type:i===0?'地点':'人物',body:i===9?'bodyonlytoken':'Synthetic content '+i,tags:['qa'],fields:{},createdAt:Date.now(),updatedAt:Date.now()+i});await WF.db.putMany('entries',rows);return {input:rows.length,written:(await WF.db.peekRaw('entries')).filter(e=>e.worldId==="+q(world)+").length};",60000);
        checkpoint("fixture seed verified",seeded);
    }
    private void assertRowsSeparate() throws Exception {
        JSONObject measured=(JSONObject)js("(()=>{const a=[...document.querySelectorAll('#wiki-list .entry-item')].map(e=>e.getBoundingClientRect());let overlaps=0,minHeight=Infinity,minGap=Infinity;for(let i=0;i<a.length;i++){minHeight=Math.min(minHeight,a[i].height);for(let j=0;j<i;j++){const x=Math.min(a[i].right,a[j].right)-Math.max(a[i].left,a[j].left),y=Math.min(a[i].bottom,a[j].bottom)-Math.max(a[i].top,a[j].top);if(x>1&&y>1)overlaps++;if(x>1&&a[i].top>=a[j].top)minGap=Math.min(minGap,a[i].top-a[j].bottom);}}return{rows:a.length,overlaps,minHeight,minVerticalGap:Number.isFinite(minGap)?minGap:null};})()");
        checkpoint("all rendered row rectangle measurements",measured);
        assertTrue("Multiple measurable rows",measured.getInt("rows")>1);
        assertEquals("Row rectangles must not overlap",0,measured.getInt("overlaps"));
        assertTrue("Positive native targets",measured.getDouble("minHeight")>=24);
    }

    @Test public void boardsCreateEditSearchConnectPersistReload() throws Exception {
        testName="boards";
        navigate("boards");
        tap("#view-boards [data-action=board-create]");
        form("name","QA Native Board");
        waitJs("new board", "!!document.querySelector('#board-viewport')",5000);
        tap("#view-boards [data-action=board-add-card]");
        waitJs("first card edit", "!!document.querySelector('#board-card-text')",5000);
        type("#board-card-text","Alpha native card");
        String first=String.valueOf(js("document.querySelector('.board-card.selected').dataset.id"));
        // Native drag apart before adding the randomly positioned second card.
        revealMapOrBoard("#board-viewport");
        String firstSelector=".board-card[data-id="+q(first)+"]";
        Object beforeDrag=js("({x:document.querySelector("+q(firstSelector)+").style.left,y:document.querySelector("+q(firstSelector)+").style.top})").toString();
        dragElement(firstSelector,-70,-65);
        assertNotEquals("Native card drag changes position",beforeDrag,js("({x:document.querySelector("+q(firstSelector)+").style.left,y:document.querySelector("+q(firstSelector)+").style.top})").toString());
        revealViewportTop("#view-boards [data-action=board-add-card]","#board-viewport");
        JSONObject dragged=async("const b=(await WF.db.metaGet('boards_'+"+q(world)+"))[0];return b.cards.find(c=>c.id==="+q(first)+");",5000);
        checkpoint("native drag persisted coordinates",dragged);
        tap("#view-boards [data-action=board-add-card]");
        waitJs("two cards", "document.querySelectorAll('.board-card').length===2",5000);
        type("#board-card-text","Beta native card");
        type("#board-find","Alpha");
        assertEquals(Boolean.TRUE,js("[...document.querySelectorAll('.board-card')].filter(e=>getComputedStyle(e).display!=='none').length===1"));
        type("#board-find","");
        tap(".board-card[data-id="+q(first)+"]");
        tap("#view-boards [data-action=board-card-connect]");
        tap(".board-card:not([data-id="+q(first)+"])");
        waitJs("connection drawn", "document.querySelectorAll('#board-lines line').length===1",5000);
        JSONObject persisted = async("const b=(await WF.db.metaGet('boards_'+"+q(world)+"))[0];return {cards:b.cards.length,lines:b.connections.length,texts:b.cards.map(c=>c.text)};",5000);
        assertEquals(2,persisted.getInt("cards"));assertEquals(1,persisted.getInt("lines"));
        assertTrue(persisted.getJSONArray("texts").toString().contains("Alpha native card"));
        ui(() -> { web.reload();return null; });
        waitJs("reload boots", "window.__wfBooted===true&&!!document.querySelector('#board-viewport')",30000);
        assertEquals(2,((Number)js("document.querySelectorAll('.board-card').length")).intValue());
        assertEquals(1,((Number)js("document.querySelectorAll('#board-lines line').length")).intValue());
        JSONObject reloaded=async("const b=(await WF.db.metaGet('boards_'+"+q(world)+"))[0];return b.cards.find(c=>c.id==="+q(first)+");",5000);
        assertEquals(dragged.getDouble("x"),reloaded.getDouble("x"),.1);
        assertEquals(dragged.getDouble("y"),reloaded.getDouble("y"),.1);
        checkpoint("board create/add/edit/drag/search/connect,persisted DB and WebView reload",persisted);
        tap(".board-card[data-id="+q(first)+"]");
        type("#board-card-text","Alpha edited after reload");
        tap("#view-boards [data-action=board-card-del]");
        waitJs("delete card and incident connection","document.querySelectorAll('.board-card').length===1&&document.querySelectorAll('#board-lines line').length===0",5000);
        JSONObject deleted=async("const b=(await WF.db.metaGet('boards_'+"+q(world)+"))[0];return {cards:b.cards.length,lines:b.connections.length,text:b.cards[0].text};",5000);
        assertEquals(1,deleted.getInt("cards"));assertEquals(0,deleted.getInt("lines"));assertEquals("Beta native card",deleted.getString("text"));
        ui(() -> {web.reload();return null;});
        waitJs("deleted state persists after second reload","window.__wfBooted===true&&document.querySelector('#view-boards').classList.contains('active')&&!!document.querySelector('#board-viewport')",30000);
        tap(".board-card");type("#board-card-text","Beta edited after reload");
        waitJs("edit persists after reload","document.querySelector('.board-card-body')?.textContent==='Beta edited after reload'",5000);
        tap("#view-boards [data-action=board-card-del]");
        waitJs("card delete after edit","document.querySelectorAll('.board-card').length===0",5000);
        JSONObject deletedAfterReload=async("const b=(await WF.db.metaGet('boards_'+"+q(world)+"))[0];return {cards:b.cards.length,lines:b.connections.length};",5000);
        assertEquals(0,deletedAfterReload.getInt("cards"));assertEquals(0,deletedAfterReload.getInt("lines"));
        checkpoint("board edit persists across reload; delete removes card and connection",deletedAfterReload);
    }

    @Test public void mapBlankCreateNativePostUseAndExport() throws Exception { map(false); }
    @Test public void mapWorkerCreateNativePostUseAndExport() throws Exception { map(true); }
    @Test public void mapWorkerGenerationLifecycle() throws Exception {
        testName="map-worker-lifecycle";seedEntries(1);navigate("map");tap("#view-map [data-action=map-auto]");
        type("#wf-dialog[open] [name=name]",run+"-worker-lifecycle");submit();
        waitJs("place hint review","!!document.querySelector('#wf-dialog[open] [data-review-cancel]')",10000);
        tap("#wf-dialog[open] button[type=submit]");
        long end=SystemClock.elapsedRealtime()+75000;boolean observed=false;
        while(SystemClock.elapsedRealtime()<end){
            JSONObject state=(JSONObject)js("({running:!!WF._mapGenWk,active:!!document.querySelector('.wf-progress.show'),progress:document.querySelector('.wf-progress.show .wf-progress-text')?.textContent||'',error:WF._mapGenError||'',dialog:!!document.querySelector('#wf-dialog[open]'),image:!!document.querySelector('.map-canvas img')&&document.querySelector('.map-canvas img').naturalWidth>0,done:!!document.querySelector('.map-canvas img')&&document.querySelector('.map-canvas img').naturalWidth>0})");
            if(state.getBoolean("running")){observed=true;checkpoint("worker lifecycle observed",state);}
            if(state.getBoolean("done")){checkpoint("worker completed to decoded map",state);return;}
            if(observed&&!state.getBoolean("running")&&!state.getBoolean("active")&&!state.optString("error").isEmpty()){checkpoint("worker terminal error",state);break;}
            SystemClock.sleep(400);
        }
        JSONObject endState=(JSONObject)js("({running:!!WF._mapGenWk,active:!!document.querySelector('.wf-progress.show'),progress:document.querySelector('.wf-progress.show .wf-progress-text')?.textContent||'',error:WF._mapGenError||'',dialog:!!document.querySelector('#wf-dialog[open]'),boot:window.__wfBootError})");
        checkpoint("worker bounded end state",endState);
        fail("Worker generation did not produce a decoded map within 75s");
    }
    /** Programmatic real-WebView algorithm probe, not native wizard/UX coverage. No DB fixtures or saves. */
    @Test public void mapWorkerProgrammaticSyntheticGeneration() throws Exception {
        final String snapshot="(()=>{const s=window.__mapProgrammaticQA;return{done:s.done,error:s.error,stage:s.stage,percent:s.percent,beats:s.beats,workerBeats:s.workerBeats,maxGapMs:s.maxGapMs,workerObserved:s.workerObserved,running:!!WF._mapGenWk,elapsedMs:Date.now()-s.started,w:s.w||0,h:s.h||0,decodedW:s.decodedW||0,decodedH:s.decodedH||0,markers:s.markers||0};})()";
        try {
            js("(()=>{const s=window.__mapProgrammaticQA={started:Date.now(),done:false,error:'',stage:'starting',percent:0,beats:0,workerBeats:0,maxGapMs:0,workerObserved:false};let last=Date.now();s.heartbeat=setInterval(()=>{const now=Date.now();s.beats++;s.maxGapMs=Math.max(s.maxGapMs,now-last);last=now;if(WF._mapGenWk){s.workerObserved=true;s.workerBeats++;}},50);s.deadline=setTimeout(()=>{s.error='programmatic generation/decode exceeded 60s';s.done=true;if(WF._mapGenAbort)WF._mapGenAbort();if(s.image)s.image.src='';clearInterval(s.heartbeat);},60000);const locations=[{name:'QA Northhaven',hint:{side:'north'}},{name:'QA Southport',hint:{side:'south'}},{name:'QA Westwood',hint:{side:'west'}},{name:'QA Eastwatch',hint:{side:'east'}}];(async()=>{try{const pending=WF.autoMapImageSmart('QA Programmatic Four Locations',locations,0,1701,[],(p,msg)=>{s.percent=p;s.stage=msg;},'parchment');s.workerObserved=WF._mapGenWk instanceof Worker;const out=await pending;if(s.done)return;if(!out)throw new Error(WF._mapGenError||'generator returned null');s.w=out.w;s.h=out.h;s.markers=out.markers.length;s.stage='decoding generated JPEG';const image=s.image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('generated JPEG decode failed'));image.src=out.image;});if(s.done)return;s.decodedW=image.naturalWidth;s.decodedH=image.naturalHeight;s.stage='decoded';}catch(e){if(!s.done)s.error=String(e.stack||e);}finally{clearInterval(s.heartbeat);clearTimeout(s.deadline);s.done=true;}})();return true;})()");
            checkpoint("PROGRAMMATIC real Worker started (not native UX)",js(snapshot));
            long end=SystemClock.elapsedRealtime()+62000,nextLog=0;String lastStage="";
            JSONObject state=null;
            while(SystemClock.elapsedRealtime()<end){
                state=(JSONObject)js(snapshot);
                if(!state.optString("stage").equals(lastStage)||SystemClock.elapsedRealtime()>=nextLog||state.getBoolean("done")){
                    checkpoint("programmatic generation checkpoint",state);lastStage=state.optString("stage");nextLog=SystemClock.elapsedRealtime()+5000;
                }
                if(state.getBoolean("done"))break;
                SystemClock.sleep(250);
            }
            assertNotNull(state);
            assertTrue("Programmatic probe must settle within 60s: "+state,state.getBoolean("done"));
            assertEquals("Real generator/decode error: "+state,"",state.getString("error"));
            assertTrue("Actual live Worker observed",state.getBoolean("workerObserved"));
            assertTrue("Main-thread heartbeat advances while Worker runs",state.getInt("workerBeats")>=2);
            assertTrue("Main thread stays responsive (<2s heartbeat gap): "+state,state.getLong("maxGapMs")<2000);
            assertTrue("Generated dimensions positive",state.getInt("w")>0&&state.getInt("h")>0);
            assertEquals("Decoded JPEG width",state.getInt("w"),state.getInt("decodedW"));
            assertEquals("Decoded JPEG height",state.getInt("h"),state.getInt("decodedH"));
            assertEquals("Four synthetic location markers",4,state.getInt("markers"));
            assertFalse("Worker released after completion",state.getBoolean("running"));
            checkpoint("PROGRAMMATIC generator+decode+heartbeat PASS (no native UX claim)",state);
        } finally {
            js("(()=>{const s=window.__mapProgrammaticQA;if(s){clearInterval(s.heartbeat);clearTimeout(s.deadline);if(s.image)s.image.src='';}if(WF._mapGenAbort)WF._mapGenAbort();delete window.__mapProgrammaticQA;return true;})()");
        }
    }
    private void map(boolean worker) throws Exception {
        testName=worker?"map-worker":"map-blank";
        if(worker)seedEntries(1);
        navigate("map");
        tap("#view-map [data-action="+(worker?"map-auto":"map-new")+"]");
        String name=run+(worker?"-worker":"-blank");
        type("#wf-dialog[open] [name=name]",name);
        submit();
        if(worker){
            waitJs("place hint review", "!!document.querySelector('#wf-dialog[open] [data-review-cancel]')",10000);
            tap("#wf-dialog[open] button[type=submit]");
            // Observe the actual live worker without overriding either generator or timers.
            waitJs("real map Worker", "typeof Worker==='function'&&WF._mapGenWk instanceof Worker",15000);
            checkpoint("actual worker observed after native generation submit",true);
        }
        waitJs("map decoded", "!!document.querySelector('.map-canvas img')&&document.querySelector('.map-canvas img').naturalWidth>0&&document.querySelector('.map-canvas').style.transform.includes('scale')",worker?75000:15000);
        checkpoint("map created/decoded "+testName,true);
        String before=String.valueOf(js("document.querySelector('.map-canvas').style.transform"));
        tap(".map-zoomctl [data-action=map-zoom][data-f='1.35']");
        assertNotEquals(before,String.valueOf(js("document.querySelector('.map-canvas').style.transform")));
        before=String.valueOf(js("document.querySelector('.map-canvas').style.transform"));
        dragElement(".map-viewport",40,25);
        assertNotEquals("Native pan changes transform",before,String.valueOf(js("document.querySelector('.map-canvas').style.transform")));
        tap(".map-zoomctl [data-action=map-fit]");
        mode("marker");mapPoint(.35,.40);form("name","Native QA Marker");
        waitJs("marker", "[...document.querySelectorAll('.marker')].some(e=>e.textContent.includes('Native QA Marker'))",5000);
        checkpoint("zoom/pan/marker native interactions",true);
        mode("region");mapPoint(.20,.55);mapPoint(.42,.55);mapPoint(.30,.75);
        tap("#map-finish");form("name","Native QA Region");
        waitJs("region", "!!document.querySelector('.map-overlay polygon[data-action=map-region-click]')",5000);
        mode("path");mapPoint(.50,.60);mapPoint(.70,.70);tap("#map-finish-path");form("name","Native QA Path");
        waitJs("path", "!!document.querySelector('.map-overlay path[data-action=map-path-click]')",5000);
        mode("label");mapPoint(.60,.42);form("text","Native QA Label");
        waitJs("label", "!!document.querySelector('.m-label')",5000);
        tap(".map-toolbar [data-action=map-panel][data-panel=draw]");
        dragElement(".map-viewport",80,-30);
        SystemClock.sleep(650);
        JSONObject saved = async("const m=(await WF.db.all('maps')).find(m=>m.worldId==="+q(world)+"&&m.name==="+q(name)+");return {id:m.id,w:m.w,h:m.h,markers:m.markers.length,regions:m.regions.length,paths:(m.paths||[]).length,labels:m.labels.length,strokes:(m.strokes||[]).length};",10000);
        checkpoint("map saved annotations",saved);
        assertTrue(saved.getInt("markers")>=1);assertEquals(1,saved.getInt("regions"));assertEquals(1,saved.getInt("paths"));assertEquals(1,saved.getInt("labels"));assertTrue("Native drawn stroke persisted",saved.getInt("strokes")>0);
        String mapId=saved.getString("id");
        async("await WF.db.metaSet('lastView','map');await WF.db.metaSet('lastWorld',"+q(world)+");return true;",5000);
        ui(() -> { web.reload();return null; });
        waitJs("reload boots and map list restored", "window.__wfBooted===true&&document.querySelector('#view-map').classList.contains('active')&&!!document.querySelector('#map-list .map-item')",30000);
        tap("#map-list .map-item[data-id="+q(mapId)+"]");
        waitJs("native map reopen decodes", "!!document.querySelector('.map-canvas img')&&document.querySelector('.map-canvas img').naturalWidth>0",30000);
        assertEquals(Boolean.TRUE,js("!!document.querySelector('.m-label')&&!!document.querySelector('[data-action=map-region-click]')&&!!document.querySelector('[data-action=map-path-click]')"));
        tap("#view-map [data-action=map-open][data-id="+q(mapId)+"]");
        waitJs("native map list selection opens saved map","!!document.querySelector('.map-canvas img')&&document.querySelector('.map-canvas img').naturalWidth>0",15000);
        checkpoint("native reopen restores label/region/path; ready for export",true);
        tap("#view-map [data-action=map-export]");
        saveExportNative();
        checkpoint("map reload restored annotations; export opened native DocumentsUI and Save clicked",true);
    }
    private void mode(String mode) throws Exception {tap(".map-toolbar [data-action=map-mode][data-mode="+mode+"]");}
    private void mapPoint(double x,double y) throws Exception {
        revealMap();
        // Image/viewport intersection excludes letterboxing. Geometry is read-only.
        JSONObject r=(JSONObject)js("(()=>{const a=document.querySelector('.map-viewport').getBoundingClientRect(),b=document.querySelector('.map-canvas img').getBoundingClientRect();let l=Math.max(0,a.left,b.left),t=Math.max(0,a.top,b.top),rr=Math.min(innerWidth,a.right,b.right),bb=Math.min(innerHeight,a.bottom,b.bottom);return{x:l+(rr-l)*"+x+",y:t+(bb-t)*"+y+"};})()");
        touch(r.getDouble("x"),r.getDouble("y"));SystemClock.sleep(200);
    }

    private void revealViewportTop(String target,String viewport) throws Exception {
        for(int i=0;i<5;i++){JSONObject r=(JSONObject)js("(()=>{const a=document.querySelector("+q(target)+").getBoundingClientRect(),b=document.querySelector("+q(viewport)+").getBoundingClientRect();return{top:a.top,vtop:b.top,bottom:b.bottom,h:innerHeight,x:Math.min(innerWidth-20,Math.max(20,a.left+a.width/2))};})()");if(r.getDouble("top")>=0)return;double y=Math.max(r.getDouble("vtop")+10,Math.min(r.getDouble("bottom")-10,r.getDouble("h")*.65));swipe(r.getDouble("x"),y,r.getDouble("x"),Math.max(8,y-150));}
    }
    private void revealMap() throws Exception {revealMapOrBoard(".map-viewport");}
    private void revealMapOrBoard(String selector) throws Exception {
        for(int i=0;i<8;i++){
            JSONObject r=(JSONObject)js("(()=>{let r=document.querySelector("+q(selector)+").getBoundingClientRect();return{top:r.top,bottom:r.bottom,h:innerHeight,w:innerWidth};})()");
            if(r.getDouble("top")<r.getDouble("h")*.35&&r.getDouble("bottom")>r.getDouble("h")*.65)return;
            double xx=r.getDouble("w")-12, h=r.getDouble("h");
            if(r.getDouble("top")>h*.35)swipe(xx,h*.85,xx,h*.25);else swipe(xx,h*.25,xx,h*.70);
        }
    }
    private void saveExportNative() throws Exception {
        long end=SystemClock.elapsedRealtime()+15000;
        while(SystemClock.elapsedRealtime()<end){
            AccessibilityNodeInfo root=ins.getUiAutomation().getRootInActiveWindow();
            try {if(clickSave(root)){SystemClock.sleep(1800);return;}}
            finally {if(root!=null)root.recycle();}
            SystemClock.sleep(150);
        }
        fail("Map export did not expose native enabled Save (direct SAF content remains unverified)");
    }
    private boolean clickSave(AccessibilityNodeInfo n){
        if(n==null)return false;
        String id=n.getViewIdResourceName();
        if(n.getPackageName()!=null&&n.getPackageName().toString().contains("documentsui")&&n.isVisibleToUser()&&n.isEnabled()
            &&((id!=null&&(id.endsWith(":id/save")||id.equals("android:id/button1")))||"保存".contentEquals(n.getText()==null?"":n.getText())||"SAVE".contentEquals(n.getText()==null?"":n.getText()))){
            return n.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        }
        for(int i=0;i<n.getChildCount();i++){AccessibilityNodeInfo c=n.getChild(i);try{if(clickSave(c))return true;}finally{if(c!=null)c.recycle();}}
        return false;
    }

    private void navigate(String view) throws Exception {
        if(Boolean.TRUE.equals(js("!!document.querySelector('#view-"+view+".active')")))return;
        if(Boolean.TRUE.equals(js("getComputedStyle(document.getElementById('nav-toggle')).display!=='none'&&!document.body.classList.contains('nav-open')")))tap("#nav-toggle");
        String nav=".nav-btn[data-view="+view+"]";
        for(int i=0;i<10;i++){JSONObject r=(JSONObject)js("(()=>{const e=document.querySelector("+q(nav)+"),r=e.getBoundingClientRect();return{top:r.top,bottom:r.bottom,h:innerHeight};})()");if(r.getDouble("top")>=0&&r.getDouble("bottom")<=r.getDouble("h"))break;double x=105,y=r.getDouble("top")<0?r.getDouble("h")*.28:r.getDouble("h")*.75;swipe(x,y,x,y+(r.getDouble("top")<0?120:-120));}
        tap(nav);
        waitJs("navigate "+view,"!!document.querySelector('#view-"+view+".active')",7000);
    }
    private void clearWikiSearch() throws Exception {
        JSONObject r=(JSONObject)js("(()=>{const e=document.querySelector('#view-wiki [data-role=wiki-search]'),r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()");
        touch(r.getDouble("x"),r.getDouble("y"));
        ui(() -> {android.view.inputmethod.EditorInfo e=new android.view.inputmethod.EditorInfo();android.view.inputmethod.InputConnection c=web.onCreateInputConnection(e);assertNotNull(c);c.performContextMenuAction(android.R.id.selectAll);c.commitText("",1);return null;});
        SystemClock.sleep(300);
        waitJs("native input clear","document.querySelector('#view-wiki [data-role=wiki-search]').value===''",5000);
    }
    private void form(String field,String value) throws Exception {type("#wf-dialog[open] [name="+field+"]",value);submit();}
    private void submit() throws Exception {tap("#wf-dialog[open] button[type=submit]");SystemClock.sleep(250);}
    private void type(String selector,String text) throws Exception {
        tap(selector);
        // Android's native input connection commits text and dispatches genuine WebView input events.
        ui(() -> {android.view.inputmethod.EditorInfo e=new android.view.inputmethod.EditorInfo();
            android.view.inputmethod.InputConnection c=web.onCreateInputConnection(e);
            assertNotNull("Native WebView input connection",c);c.performContextMenuAction(android.R.id.selectAll);c.commitText(text,1);
            ((InputMethodManager)activity.getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(web.getWindowToken(),0);return null;});
        SystemClock.sleep(400);
        assertEquals("Native text entry "+selector,text,js("document.querySelector("+q(selector)+").value"));
    }
    private void tap(String selector) throws Exception {
        waitJs("element "+selector,"!!document.querySelector("+q(selector)+")",7000);
        // Scroll exclusively through touch swipes; no scrollIntoView/click JS shortcuts.
        for(int i=0;i<16;i++){
            JSONObject r=(JSONObject)js("(()=>{const e=document.querySelector("+q(selector)+"),r=e.getBoundingClientRect();let l=Math.max(0,r.left),t=Math.max(0,r.top),rr=Math.min(innerWidth,r.right),bb=Math.min(innerHeight,r.bottom);let x=(l+rr)/2,y=(t+bb)/2;const hit=document.elementFromPoint(x,y);return{x,y,top:r.top,bottom:r.bottom,left:r.left,right:r.right,w:innerWidth,h:innerHeight,visible:rr-l>4&&bb-t>4&&!!hit&&(hit===e||e.contains(hit))};})()");
            if(r.getBoolean("visible")){touch(r.getDouble("x"),r.getDouble("y"));SystemClock.sleep(260);return;}
            double h=r.getDouble("h"),w=r.getDouble("w"),x=Math.min(w-24,Math.max(24,(r.getDouble("left")+r.getDouble("right"))/2));if(r.getDouble("top")>=h&&r.getDouble("bottom")>=h){scrollContainerFor(selector);continue;}
            if(r.getDouble("bottom")<60)swipe(x,h*.30,x,h*.72);
            else swipe(x,h*.78,x,h*.30);
        }
        fail("Not native-touch reachable: "+selector+" geometry="+js("document.querySelector("+q(selector)+").getBoundingClientRect().toJSON()"));
    }
    private void scrollContainerFor(String selector) throws Exception {
        String container=selector.contains("board-")||selector.contains(".board-card")?"#view-boards":"#view-map";
        if(Boolean.TRUE.equals(js("!!document.querySelector("+q(container)+")"))){JSONObject c=(JSONObject)js("(()=>{const r=document.querySelector("+q(container)+").getBoundingClientRect();return{x:innerWidth*.5,y:Math.min(innerHeight-30,Math.max(30,(r.top+r.bottom)/2))};})()");swipe(c.getDouble("x"),c.getDouble("y")+120,c.getDouble("x"),c.getDouble("y")-120);}
    }
    private void dragElement(String selector,double dx,double dy) throws Exception {
        JSONObject r=(JSONObject)js("(()=>{const r=document.querySelector("+q(selector)+").getBoundingClientRect();return{x:Math.max(10,Math.min(innerWidth-10,r.left+r.width*.5)),y:Math.max(10,Math.min(innerHeight-10,r.top+r.height*.55))};})()");
        swipe(r.getDouble("x"),r.getDouble("y"),r.getDouble("x")+dx,r.getDouble("y")+dy);
    }
    private void touch(double x,double y) throws Exception {gesture(x,y,x,y,false);}
    private void swipe(double x,double y,double xx,double yy) throws Exception {gesture(x,y,xx,yy,true);SystemClock.sleep(300);}
    private void gesture(double x,double y,double xx,double yy,boolean move) throws Exception {
        double cssW=((Number)js("innerWidth")).doubleValue();
        int[] loc=ui(() -> {int[] p=new int[3];web.getLocationOnScreen(p);p[2]=web.getWidth();return p;});
        float scale=(float)(loc[2]/cssW),sx=loc[0]+(float)x*scale,sy=loc[1]+(float)y*scale,ex=loc[0]+(float)xx*scale,ey=loc[1]+(float)yy*scale;
        long down=SystemClock.uptimeMillis();
        MotionEvent cancel=MotionEvent.obtain(down,down,MotionEvent.ACTION_CANCEL,sx,sy,0);cancel.setSource(InputDevice.SOURCE_TOUCHSCREEN);ins.getUiAutomation().injectInputEvent(cancel,true);cancel.recycle();
        try {
            inject(down,down,MotionEvent.ACTION_DOWN,sx,sy);
            if(move)for(int i=1;i<=18;i++){SystemClock.sleep(16);inject(down,SystemClock.uptimeMillis(),MotionEvent.ACTION_MOVE,sx+(ex-sx)*i/18,sy+(ey-sy)*i/18);}
            else SystemClock.sleep(65);
        } finally {inject(down,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,ex,ey);}
    }
    private void inject(long down,long now,int action,float x,float y){MotionEvent e=MotionEvent.obtain(down,now,action,x,y,0);e.setSource(InputDevice.SOURCE_TOUCHSCREEN);try{assertTrue("Native touch injection action="+action+" x="+x+" y="+y,ins.getUiAutomation().injectInputEvent(e,true));}finally{e.recycle();}}
    private <T>T ui(Callable<T> f)throws Exception{AtomicReference<T> out=new AtomicReference<>();AtomicReference<Throwable> err=new AtomicReference<>();ins.runOnMainSync(()->{try{out.set(f.call());}catch(Throwable t){err.set(t);}});if(err.get()!=null)throw new AssertionError(err.get());return out.get();}
    private Object js(String expression)throws Exception{
        CountDownLatch latch=new CountDownLatch(1);AtomicReference<String> raw=new AtomicReference<>();
        ui(()->{web.evaluateJavascript("(()=>{try{return JSON.stringify({ok:true,v:("+expression+")});}catch(e){return JSON.stringify({ok:false,error:String(e.stack||e)});}})()",v->{raw.set(v);latch.countDown();});return null;});
        assertTrue("WebView evaluation callback",latch.await(6,TimeUnit.SECONDS));Object decoded=new JSONTokener(raw.get()).nextValue();JSONObject o=new JSONObject(String.valueOf(decoded));assertTrue(o.optString("error"),o.getBoolean("ok"));return o.opt("v");
    }
    private JSONObject async(String body,long timeout)throws Exception{
        js("(()=>{window.__uiRepairResult={done:false};(async()=>{"+body+"})().then(v=>window.__uiRepairResult={done:true,v},e=>window.__uiRepairResult={done:true,error:String(e.stack||e)});return true;})()");
        waitJs("async fixture/read", "window.__uiRepairResult.done",timeout);JSONObject result=(JSONObject)js("window.__uiRepairResult");assertFalse(result.optString("error"),result.has("error"));Object v=result.opt("v");return v instanceof JSONObject?(JSONObject)v:new JSONObject().put("value",v);
    }
    private void waitJs(String label,String expr,long timeout)throws Exception{long end=SystemClock.elapsedRealtime()+timeout;while(SystemClock.elapsedRealtime()<end){if(Boolean.TRUE.equals(js(expr)))return;SystemClock.sleep(80);}fail(label+" timed out; state="+js("({active:document.querySelector('main.active')?.id,dialog:document.querySelector('dialog[open]')?.textContent.slice(0,200),boot:window.__wfBootError,rows:document.querySelectorAll('#wiki-list .entry-item').length,count:document.querySelector('#wiki-count')?.textContent,listText:document.querySelector('#wiki-list')?.innerText.slice(0,240)})"));}
    private String q(String s){return JSONObject.quote(s==null?"":s);}
    private void checkpoint(String label,Object value){android.util.Log.i("UiRepairQA",testName+" | "+label+" | "+value);System.out.println("QA_CHECKPOINT "+testName+" | "+label+" | "+value);}
    private void screenshot(String name){try{Bitmap bitmap=ins.getUiAutomation().takeScreenshot();if(bitmap!=null){File dir=new File(ins.getTargetContext().getExternalFilesDir(null),"ui-repair-qa");dir.mkdirs();try(FileOutputStream f=new FileOutputStream(new File(dir,name+".png"))){bitmap.compress(Bitmap.CompressFormat.PNG,100,f);}bitmap.recycle();}}catch(Exception e){android.util.Log.w("UiRepairQA","screenshot",e);}}
}
