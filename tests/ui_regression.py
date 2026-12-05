"""Browser integration regression with a deterministic mock host; no live video/source calls.
Run: python -m pip install playwright; python tests/ui_regression.py
Requires Chromium (CHROMIUM_PATH can override /usr/bin/chromium).
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
MOCK=r'''() => {
  window.requests=[]; window.persist={currentSource:'b',theme:'dark',appearance:'classic'}; window.failC=true; window.historyItems=['光影','电影'];
  window.__bridge={post(m,p,id){p=JSON.parse(p);requests.push([m,p]);let data=null,ok=true,error='';
    const modules=[{id:'a',name:'来源 A',enabled:true,capabilities:[]},{id:'b',name:'当前来源 B',enabled:true,capabilities:[]},{id:'c',name:'来源 C',enabled:true,capabilities:[]},{id:'disabled',name:'禁用',enabled:false}];
    if(m==='app.info')data={platform:window.testPlatform||'windows',version:'1.0.1'};
    else if(m==='settings.all')data=persist;
    else if(m==='settings.set'){persist[p.key]=p.value;data=true;}
    else if(m==='layout.import'){persist.uiLayoutV1=p.data;data=true;}
    else if(m==='layout.export')data=persist.uiLayoutV1||{format:'youmu-layout',schema:1,groups:{},buttons:{}};
    else if(m==='modules.list')data=modules;
    else if(m==='source.search'){if(p.source==='c'&&failC){failC=false;ok=false;error='模拟错误';}else data={items:Array.from({length:6},(_,i)=>({id:p.source+':'+p.page+'-'+i,sourceId:p.page+'-'+i,title:p.source+' '+p.query+' '+p.page+'-'+i})),hasMore:p.page<3};}
    else if(m==='source.detail')data={drama:{id:'b:1',sourceId:'1',title:'远山来信',desc:'示例简介',tags:['剧情']},chapters:[{id:'1',title:'第1集'},{id:'2',title:'第2集'}]};
    else if(m==='source.categories')data=[{id:'one',name:'推荐'},{id:'two',name:'电影'},{id:'three',name:'剧集'}];
    else if(m==='source.catalog'||m==='source.catalogPage')data={items:Array.from({length:30},(_,i)=>({id:'cat'+i,title:'超长的影视标题应该只显示一行并且完整的显示字体 '+i})),hasMore:false};
    else if(m==='searchHistory.list')data=historyItems.slice();
    else if(m==='searchHistory.remove'){historyItems=historyItems.filter(x=>x!==p.query);data=true;}
    else if(m==='downloads.list')data=Array.from({length:7},(_,i)=>({id:'d'+i,status:'completed',source:'b',drama:{id:'series',title:'七集测试'},chapter:{title:'第'+(i+1)+'集'},index:i,bytes:2000}));
    else if(m==='source.resolve'){return;} // keep media loading, test UI without decoding
    else if(m==='device.volume'||m==='device.brightness')data={value:.6};
    else if(m==='fav.contains')data=false;
    else if(m==='modules.checkUpdates')data=[];
    setTimeout(()=>window.__resolve(id,JSON.stringify({ok,data,error})),m==='source.search'?40:0);
  }};
}'''

def check(cond,label):
    assert cond,label
    print('PASS',label,flush=True)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--allow-file-access-from-files'])
    page=browser.new_page(viewport={'width':1100,'height':720});page.set_default_timeout(5000)
    page.add_init_script('('+MOCK+')()')
    # Avoid contacting the project's real update endpoint in mocked tests.
    page.route('http**/*',lambda r:r.abort())
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    # Inline local assets to work in restricted browser environments.
    import re
    html=(ROOT/'ui'/'index.html').read_text()
    html=html.replace('<link rel="stylesheet" href="app.css">','<style id="preview-test-css">'+(ROOT/'ui'/'app.css').read_text()+'</style>')
    html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+ (ROOT/'ui'/m.group(1)).read_text().replace('</script','<\\/script')+'</script>',html)
    html=html.replace('<head>','<head><script>('+MOCK+')()</script>',1)
    page.set_content(html,wait_until='domcontentloaded')
    page.wait_for_function('App.ready')
    page.evaluate('Router.push("search")')
    page.wait_for_selector('.scope-tab.active')
    check(page.locator('.scope-tab').all_text_contents()==['全部','当前来源 B','来源 A','来源 C'],'current source second; disabled excluded')
    check(page.locator('.scope-tab.active').inner_text()=='当前来源 B','default current source')
    page.fill('#q','光影');page.click('#go');page.wait_for_selector('#scope-pane-1 .card')
    check(page.evaluate('requests.filter(x=>x[0]==="source.search").map(x=>x[1].source)')==['b'],'default searches only B')
    page.click('#scope-0');page.wait_for_selector('#scope-pane-0 .search-more:text("重试")')
    page.wait_for_function('document.querySelectorAll("#scope-pane-0 .card").length===12')
    check(page.locator('#scope-pane-0 .card').count()==12,'all reuses B and independently fetches A/C')
    check(page.evaluate('requests.filter(x=>x[0]==="source.search"&&x[1].source==="b"&&x[1].page===1).length')==1,'no duplicate first page')
    page.locator('#scope-pane-0 .search-more:text("重试")').evaluate("b=>b.click()");page.wait_for_function('document.querySelectorAll("#scope-pane-0 .card").length===18')
    page.locator('#scope-pane-0 .search-all-more').evaluate("b=>b.click()");page.wait_for_function('document.querySelectorAll("#scope-pane-0 .card").length===36')
    check(page.locator('#scope-pane-0 .card').count()==36,'all pagination appends independent page 2')
    page.evaluate('document.querySelector("#scope-pane-0").scrollTop=999999');page.wait_for_function('document.querySelectorAll("#scope-pane-0 .card").length===54')
    check(page.locator('#scope-pane-0 .search-all-more').is_hidden(),'scroll loads last page and clears more button')
    page.click('#scope-1');page.wait_for_timeout(300)
    check(page.locator('#scope-pane-1 .card').count()==18,'cached per-source results preserved')
    r=page.locator('.search-pager').bounding_box();page.mouse.move(r['x']+r['width']*.75,r['y']+50);page.mouse.down();page.mouse.move(r['x']+r['width']*.28,r['y']+50,steps=8);page.mouse.up();page.wait_for_timeout(350)
    check(page.locator('.scope-tab.active').inner_text()=='来源 A','mouse drag switches tab')
    page.evaluate('Router.reset("settings");Router.push("appearance")');page.wait_for_selector('.appearance-frame')
    page.click('[data-appearance=studio]');page.wait_for_timeout(350)
    check(page.frame_locator('iframe').locator('body').evaluate('(b)=>getComputedStyle(b).getPropertyValue("--primary").trim()')=='#d9ab67','preview actual stylesheet renders Studio')
    for view in ['search','detail','player','settings','library']:
        page.click(f'[data-preview={view}]');page.wait_for_timeout(70)
        check(page.frame_locator('iframe').locator('.preview-page').count()==1,'preview '+view)
    page.click('#appearance-apply');page.wait_for_function('document.body.classList.contains("appearance-studio")')
    check(page.evaluate('persist.appearance')=='studio','appearance persisted')
    page.evaluate('Router.back()');check(page.locator('.set-item').filter(has_text='外观主题').inner_text().find('映室')>=0,'settings updated on return')
    page.evaluate('Router.push("detail",{source:"b",sourceId:"1",drama:{title:"远山来信"}})');page.wait_for_selector('.detail-content .ep-btn')
    check(page.locator('.detail-content .ep-btn').count()==2,'detail actual data and episode buttons')
    page.evaluate('Router.push("player",{source:"b",drama:{id:"b:1",sourceId:"1",title:"远山来信"},chapters:[{id:"1",title:"第1集"},{id:"2",title:"第2集"}],index:0})');page.wait_for_selector('#c-volume')
    page.click('#c-speed');page.wait_for_selector('.sheet.player-anchor-v12.open');box=page.locator('.sheet.player-anchor-v12.open').bounding_box()
    check(box['x']>=0 and box['y']>=0 and box['x']+box['width']<=1100 and box['y']+box['height']<=720,'windowed anchored menu stays on screen')
    page.evaluate('closeTopOverlay()');page.wait_for_timeout(300);page.hover('#c-volume');page.mouse.wheel(0,100);page.wait_for_selector('#pill-vol.show')
    check('95%' in page.locator('#pill-vol .level-head strong').inner_text().replace('\n',''),'volume wheel percentage visible')
    page.wait_for_timeout(500);page.mouse.wheel(0,100);page.wait_for_timeout(550);check(page.locator('#pill-vol').is_visible(),'repeated wheel resets hide timer');page.wait_for_timeout(500);check(page.locator('#pill-vol').is_hidden(),'volume HUD auto hides')
    page.evaluate('Player.toggleFS()');page.wait_for_timeout(300);page.click('#c-speed');page.wait_for_selector('.sheet.player-anchor-v12.open');check(page.locator('.sheet.player-anchor-v12.open').count()==1,'fullscreen uses same anchored menu')
    page.evaluate('closeTopOverlay();Player.toggleFS()');page.wait_for_timeout(300)
    check(not errors,'no uncaught JS errors: '+str(errors))
    # New Windows checks.
    page.evaluate('closeTopOverlay();Router.reset("home");Settings.set("appearance","studio");applyTheme()')
    page.wait_for_selector('#catalog .card')
    check(page.locator('#catalog .card-title').first.evaluate("n=>getComputedStyle(n).whiteSpace==='nowrap' && n.clientHeight>=parseFloat(getComputedStyle(n).lineHeight)"),'home title single line and fully visible')
    page.click('#all-cats');page.wait_for_selector('.app-anchor-menu.open');check(page.locator('.category-menu-grid .app-menu-option').count()==3,'home anchored category grid')
    page.locator('.category-menu-grid .app-menu-option').nth(1).click();page.wait_for_timeout(350);check(page.locator('#cats .tab.active').inner_text()=='电影','category selection')
    page.evaluate('document.getElementById("page").scrollTop=500');page.wait_for_selector('#back-to-top');page.click('#back-to-top');page.wait_for_function('document.getElementById("page").scrollTop<=1');check(page.locator('#back-to-top').is_hidden(),'home return to top hides')
    page.evaluate('Router.push("search")');page.wait_for_selector('.history-delete');page.locator('.history-delete').first.click();page.wait_for_function('historyItems.length===1 && document.querySelectorAll(".history-chip").length===1');check(page.locator('.history-chip').count()==1,'individual history deletion')
    page.click('.scope-expand');page.wait_for_selector('.app-anchor-menu.open');check(page.locator('.scope-menu-list .app-menu-option').count()==4,'desktop expanded source menu')
    page.locator('.scope-menu-list .app-menu-option').nth(1).click();page.wait_for_timeout(350);page.fill('#q','很长的影视名称测试影视名称测试');page.click('#go');page.wait_for_selector('#scope-pane-1 .card')
    check(page.locator('#scope-pane-1 .card-title').first.evaluate("n=>getComputedStyle(n).whiteSpace==='nowrap' && parseFloat(getComputedStyle(n).fontSize)<=12"),'compact search item label')
    page.click('#scope-0');page.wait_for_selector('#scope-pane-0 .card');page.wait_for_timeout(350);page.click('#scope-0');page.wait_for_selector('.app-anchor-menu.open');check(page.locator('.scope-menu-list .app-menu-option').count()==3,'reselected all opens source jump')
    page.locator('.scope-menu-list .app-menu-option').last.click();page.wait_for_function('document.querySelector("#scope-pane-0").scrollTop>0');page.wait_for_selector('#back-to-top');page.click('#back-to-top');page.wait_for_function('document.querySelector("#scope-pane-0").scrollTop<=1');check(page.locator('#back-to-top').is_hidden(),'search return to top tracks active pane')
    # Compact touch viewport, real Chromium touch input (not pointer event simulation).
    mobile=browser.new_page(viewport={'width':390,'height':740},has_touch=True,is_mobile=True);mobile.set_default_timeout(5000);mobile.route('http**/*',lambda r:r.abort());mobile_errors=[];mobile.on('pageerror',lambda e:mobile_errors.append(str(e)))
    mobile.set_content(html.replace("window.testPlatform||'windows'","'android'").replace("appearance:'classic'",""),wait_until='domcontentloaded');mobile.wait_for_function('App.ready');mobile.wait_for_selector('#catalog .card')
    check(mobile.evaluate('document.body.classList.contains("appearance-studio")'),'new installation defaults Studio')
    check(mobile.evaluate('requests.some(x=>x[0]==="device.systemBars"&&x[1].background==="#161713")'),'Android native status bar matches Studio background')
    check(mobile.locator('#tabbar').is_visible(),'Android home nav visible');mobile.click('#tabbar [data-nav=history]');mobile.wait_for_function('Router.current.page==="history"');check(mobile.locator('#tabbar').is_visible(),'Android history nav visible');mobile.click('#tabbar [data-nav=home]');mobile.wait_for_selector('#tabbar:visible');check(mobile.evaluate('Router.current.page')=='home' and mobile.evaluate('Router.stack.length')==1,'Android main tabs switch without pushing')
    mobile.evaluate('Router.push("search")');mobile.wait_for_selector('.scope-tab.active');mobile.fill('#q','测试影视标题');mobile.click('#go');mobile.wait_for_selector('#scope-pane-1 .card');mobile.wait_for_timeout(400)
    cdp=mobile.context.new_cdp_session(mobile);r=mobile.locator('.search-pager').bounding_box();x=r['x']+r['width']*.78;y=r['y']+100
    cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
    for i in range(1,13):
        cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x-r['width']*.55*i/12,'y':y}]});mobile.wait_for_timeout(15)
    cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});mobile.wait_for_timeout(400)
    check(mobile.locator('.scope-tab.active').inner_text()=='来源 A','real touch swipe transfers pointer capture and switches')
    mobile.evaluate('Settings.set("predictiveBack",true);Events.fire("backStarted",{edge:0});Events.fire("backProgressed",{progress:.5})');check(mobile.locator('.predictive-preview').count()==1,'predictive back shows previous page');mobile.evaluate('Events.fire("backCancelled",{})');check(mobile.locator('.predictive-preview').count()==0,'cancel returns current page');mobile.evaluate('Events.fire("backStarted",{edge:1});Events.fire("backProgressed",{progress:.8});Events.fire("back",{})');mobile.wait_for_selector('#tabbar:visible');check(mobile.evaluate('Router.current.page')=='home','predictive back commit')
    mobile.evaluate('selectLanCache([],function(){})');mobile.wait_for_selector('.lan-picker-sheet.open');mobile.locator('.lan-cache-group summary').click();mobile.wait_for_timeout(100)
    check(mobile.locator('.lan-episode').count()==7,'all seven cache episodes exist');mobile.locator('.lan-episode').last.scroll_into_view_if_needed();check(mobile.locator('.lan-episode').last.is_visible(),'last cache episode scrolls into view');mobile.locator('#lan-recv').scroll_into_view_if_needed();check(mobile.locator('#lan-recv').is_visible() and mobile.locator('#lan-copy').is_visible() and mobile.locator('#lan-move').is_visible(),'all cache actions accessible')
    mobile.evaluate('closeTopOverlay();Router.push("search")');mobile.wait_for_selector('#scope-0');check(mobile.locator('#scope-0 .scope-all-arrow').is_hidden(),'all arrow hidden when inactive');mobile.click('#scope-0');check(mobile.locator('#scope-0 .scope-all-arrow').is_visible(),'all arrow visible when selected');mobile.evaluate('Router.reset("home")');mobile.wait_for_selector('#catalog .card');check(mobile.locator('.no-cover').first.evaluate("n=>getComputedStyle(n).backgroundImage.includes('cover-default.svg') && n.textContent===''"),'fallback uses designed poster')
    check(mobile.evaluate("identifyModulePair([{name:'strange.a',text:'module.exports = {}'},{name:'any.b',text:JSON.stringify({id:'x',version:'1',name:'X'})}]).main==='module.exports = {}'"),'content identifies pair in either order')
    mobile.evaluate('Router.reset("settings");Router.push("layoutEditor")');mobile.click('#layout-live');mobile.wait_for_selector('.layout-editor-bar');mobile.click('[data-pick]');mobile.locator('#tabbar [data-nav=settings]').click();mobile.click('[data-move=up]');mobile.wait_for_function('persist.uiLayoutV1 && persist.uiLayoutV1.groups.nav');check(mobile.evaluate("getComputedStyle(document.querySelector('#tabbar [data-nav=settings]')).order==='2'"),'layout editor reorders real navigation');mobile.click('[data-layout-mode-select]');mobile.click('.layout-editor-dropdown [data-value=text]');mobile.fill('[data-layout-label-input]','我的设置');mobile.click('[data-style-apply]');mobile.wait_for_selector('#tabbar [data-nav=settings] .layout-presentation');check(mobile.locator('#tabbar [data-nav=settings] .layout-presentation').inner_text()=='我的设置','live button conversion');mobile.click('[data-done]');mobile.wait_for_timeout(300);check(mobile.evaluate('Object.keys(persist.uiLayoutV1.buttons).length===1'),'layout persisted')
    mobile.evaluate('Router.push("player",{source:"b",drama:{id:"b:1",title:"测试"},chapters:Array.from({length:35},(_,i)=>({id:String(i),title:"第"+(i+1)+"集",currentEpisode:i+1})),index:0})');mobile.wait_for_selector('#ep-embed .ep-btn');mobile.locator('#ep-embed .episode-order').evaluate('n=>n.click()');check(mobile.locator('#ep-embed .rt').first.inner_text()=='35-6','episode reverse range order');check(mobile.locator('#ep-embed .ep-btn').last.inner_text()=='1','reversal preserves original episode index');mobile.evaluate('Player.toggleFS();cacheEpisodeSheet("b",{id:"b:1"},[{id:"1",title:"第一集"},{id:"2",title:"第二集"}],0)');mobile.wait_for_selector('.episode-side-v3.open');check(mobile.locator('.episode-side-v3.open').evaluate('n=>n.classList.contains("right")'),'fullscreen cache side panel');mobile.locator('.episode-side-v3.open .episode-order').evaluate('n=>n.click()');check(mobile.locator('.cache-choice').first.inner_text()=='第二集','cache reversal preserves choices');check(mobile.locator('.cache-choice').last.locator('input').is_checked(),'cache selected episode unchanged')
    check(not mobile_errors,'no mobile JS errors: '+str(mobile_errors))
    browser.close()

