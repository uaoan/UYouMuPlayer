"""Verify real external asset requests against the native host's allowlist/CSP.
Playwright routes HTTP responses using the exact ProxyServer.kt resource policy;
no inlined app scripts, no source execution, no device dependencies.
"""
import ast, os, re, json
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
proxy=(ROOT/'shared/src/main/kotlin/com/umovie/core/ProxyServer.kt').read_text()
allow=dict(re.findall(r'"([\w./-]+)" to "([\w/+-]+)"',re.search(r'private val uiTypes = mapOf\(([^\n]+)\)',proxy).group(1)))
csp=re.search(r'Content-Security-Policy: ([^\\]+)\\r',proxy).group(1)
mock=next(ast.literal_eval(n.value) for n in ast.parse((ROOT/'tests/ui_regression.py').read_text()).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='MOCK' for t in n.targets))
mock=mock.replace("else if(m==='modules.list')data=modules;", "else if(m==='modules.list')data=modules; else if(m==='index.list')data=[{id:'fixture',name:'测试仓库',version:'1.1',repositoryWarnings:['第 11 项 ID 或版本无效，已跳过']},{id:'other',name:'另一模块',version:'1.0'}];")
BASE='http://youmu.test/ui/test/'
# Restricted runners may block all HTTP/file navigations; use allowlisted external Blob scripts instead.
BLOB_FIXTURE=os.environ.get('YOUMU_BLOB_FIXTURE')=='1'
html=(ROOT/'ui/index.html').read_text()
scripts=re.findall(r'<script src="([^"]+)"></script>',html)
assert all(name in allow and (ROOT/'ui'/name).is_file() for name in scripts+['app.css','youmu.svg','cover-default.svg','enhance.wasm'])
assert allow['enhance.wasm']=='application/wasm' and allow['cover-default.svg']=='image/svg+xml'
print('PASS all HTML scripts and new media assets present in host allowlist',flush=True)
def check(c,label):
    assert c,label
    print('PASS',label,flush=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for platform in ['windows','android']:
        page=browser.new_page(viewport={'width':390 if platform=='android' else 1100,'height':740},has_touch=platform=='android',is_mobile=platform=='android');page.set_default_timeout(5000)
        page.add_init_script('window.testPlatform='+repr(platform)+';('+mock+')()')
        failures=[];loaded=set();errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        def serve(route):
            url=route.request.url
            if not url.startswith(BASE):return route.abort()
            name=url[len(BASE):].split('?')[0]
            if name not in allow or not (ROOT/'ui'/name).is_file():
                failures.append(name);return route.fulfill(status=404,body='')
            loaded.add(name);route.fulfill(status=200,content_type=allow[name],headers={'Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'},body=(ROOT/'ui'/name).read_bytes())
        if BLOB_FIXTURE:
            # No script source is inserted inline: blobs are loaded as separate script resources.
            text=html.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="'+csp+'"><script>window.testPlatform='+repr(platform)+';('+mock+')()</script>',1)
            text=text.replace('<link rel="stylesheet" href="app.css">','<style>'+(ROOT/'ui/app.css').read_text()+'</style>').replace('<link rel="icon" href="youmu.svg" type="image/svg+xml">','')
            text=re.sub(r'<script src="([^"]+)"></script>','',text)
            start=text.index('<script>\n(function waitBridge');end=text.index('</script>',start)+len('</script>');text=text[:start]+text[end:]
            payload=[[name,(ROOT/'ui'/name).read_text()] for name in scripts]
            loader='<script>window.fixtureLoaded=[]; (async function(){for(var pair of '+json.dumps(payload).replace('</','<\\/')+'){await new Promise(function(ok,bad){var s=document.createElement("script");s.src=URL.createObjectURL(new Blob([pair[1]],{type:"application/javascript"}));s.onload=function(){fixtureLoaded.push(pair[0]);ok();};s.onerror=bad;document.head.appendChild(s);});}window.fixtureWasm=await WebAssembly.instantiate(Uint8Array.from(atob(EnhanceWasmBytes),c=>c.charCodeAt(0))).then(r=>typeof r.instance.exports.enhance===\"function\",()=>false);startUi();})().catch(function(e){console.error(e);});</script>'
            page.set_content(text.replace('</body>',loader+'</body>'),wait_until='domcontentloaded');page.wait_for_selector('#catalog .card');loaded.update(page.evaluate('fixtureLoaded'))
        else:
            page.route('**/*',serve);page.goto(BASE+'index.html')
        page.wait_for_selector('#catalog .card')
        check(not failures and set(scripts).issubset(loaded),platform+(' host allowlist/Blob fixture loads external scripts' if BLOB_FIXTURE else ' host policy serves all new assets'))
        check(page.evaluate('typeof Pages.layoutEditor==="function" && !!window.LayoutEditor'),platform+' layout editor registered')
        check(page.evaluate('fixtureWasm') if BLOB_FIXTURE else page.evaluate('WebAssembly.instantiate(Uint8Array.from(atob(EnhanceWasmBytes),c=>c.charCodeAt(0))).then(r=>typeof r.instance.exports.enhance==="function")'),platform+' host CSP permits local WASM')
        page.evaluate('Router.reset("settings")');page.locator('.set-item').filter(has_text='调整界面').click();page.wait_for_selector('#layout-live');check(page.locator('#layout-tools .set-item').count()==7,platform+' real settings link opens layout tools');page.click('#layout-live');page.wait_for_selector('.layout-editor-bar');page.click('[data-done]')
        page.evaluate('Router.push("sources")');page.wait_for_selector('#add');page.click('#add');page.wait_for_selector('.sheet.open .store-item');check(page.locator('.sheet.open .store-item').count()==2 and page.locator('.repo-index-warning').count()==1,platform+' valid repository rows with skipped-row warning');page.evaluate('closeTopOverlay()');page.wait_for_timeout(300)
        if platform=='android':
            page.evaluate('Settings.set("predictiveBack",true);Router.reset("home");switchMainTab("history");Events.fire("backStarted",{edge:0});Events.fire("backProgressed",{edge:0,progress:.5})');check(page.locator('.predictive-preview').count()==1 and page.locator('#page.predictive-current').count()==1,'Android primary tab back follows gesture');page.evaluate('Events.fire("back",{})');check(page.evaluate('Router.current.page')=='home','Android primary tab back returns home');page.wait_for_timeout(400)
            for route in ['search','sources','downloads','appearance','layoutEditor','playback']:
                page.evaluate('(r)=>{Router.push(r);Events.fire("backProgressed",{edge:1,progress:.65})}',route);check(page.locator('#page.predictive-current').count()==1 and page.evaluate('parseFloat(Router.current.root.style.getPropertyValue("--back-x"))<0'),route+' progress recovers missing start event');page.evaluate('Events.fire("backCancelled",{})');check(page.locator('.predictive-preview').count()==0,route+' cancel clears preview');page.evaluate('Events.fire("backStarted",{edge:0});Events.fire("backProgressed",{progress:.5});Events.fire("back",{})');check(page.evaluate('Router.current.page')=='home' and page.locator('.route-exit-v4').count()>=1,route+' commit animates outgoing page');page.wait_for_timeout(400)
            page.evaluate('sheet({title:"测试弹窗",body:"测试"});');page.wait_for_selector('.sheet.open');page.evaluate('Events.fire("backStarted",{edge:1});Events.fire("backProgressed",{progress:.6})');check(page.locator('.predictive-overlay-v4').count()==1,'Android modal follows gesture');page.evaluate('Events.fire("back",{})');page.wait_for_timeout(350);check(page.locator('.sheet.open').count()==0,'Android modal commits close')
        page.evaluate('Router.push("player",{source:"b",drama:{id:"b:1",title:"测试"},chapters:[{id:"1",title:"第一集"}],index:0})');page.wait_for_selector('#p-timer',state='attached');page.evaluate('document.querySelector("#p-timer").click()');page.wait_for_selector('.timer-sheet-v4.open');check(page.locator('.timer-option-v4').count()==6 and page.locator('.timer-option-arrow svg').first.evaluate('n=>getComputedStyle(n).width')=='9px',platform+' timer arrows 9px and all six options');page.locator('.timer-option-v4').filter(has_text='30 分钟').click();page.wait_for_timeout(350);page.evaluate('document.querySelector("#p-timer").click()');page.wait_for_selector('.timer-sheet-v4.open');check('30 分钟' in page.locator('.timer-option-v4.active').inner_text(),platform+' selected timer persists in menu');page.evaluate('closeTopOverlay()');page.wait_for_timeout(350)
        if platform=='android':
            page.evaluate('Player.toggleFS();document.querySelector("#p-timer").click()');page.wait_for_selector('.timer-sheet-v4.open');check(page.locator('.timer-sheet-v4.open').evaluate('n=>n.classList.contains("right")'),'Android fullscreen timer uses right panel');page.evaluate('closeTopOverlay()');page.wait_for_timeout(350);page.evaluate('Events.fire("backStarted",{edge:0});Events.fire("backProgressed",{progress:.5})');check(page.locator('#page.predictive-current').count()==1,'Android fullscreen exit follows gesture');page.evaluate('Events.fire("back",{})');check(page.evaluate('!Player.st.fs'),'Android fullscreen back exits fullscreen')
        check(not errors and not failures,platform+' no missing assets or uncaught JS errors: '+str(errors)+str(failures));page.close()
    browser.close()
