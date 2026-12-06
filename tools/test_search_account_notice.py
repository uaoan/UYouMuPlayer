"""Offline regression, with fictitious ordinary film sources; no network or credentials."""
from pathlib import Path
from playwright.sync_api import sync_playwright
BASE=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    for desktop in (False,True):
        page=b.new_page(viewport={'width':1200 if desktop else 390,'height':760},has_touch=not desktop,is_mobile=not desktop)
        page.set_default_timeout(5000)
        page.route('**/*',lambda r:r.abort())
        page.set_content('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"><nav id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div></body></html>')
        page.add_style_tag(path=str(BASE/'app.css'))
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        for f in ('core.js','pages.js'):page.add_script_tag(path=str(BASE/f))
        page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';window.calls={};window.events=0;Events.on('loginRequired',()=>events++);window.__nativePost=(m,json,id)=>{let v=JSON.parse(json),res={ok:true,data:[]};if(m==='modules.list')res.data=[{id:'blocked',name:'测试来源甲',enabled:true},{id:'public',name:'测试来源乙',enabled:true},{id:'failed',name:'测试来源丙',enabled:true}];if(m==='source.search'){calls[v.source]=(calls[v.source]||0)+1;if(v.source==='blocked')res={ok:false,loginRequired:true,error:'需要账号'};else if(v.source==='failed')res={ok:false,error:'网络错误'};else res.data={items:[{id:'test-film',title:'普通测试影片'}],hasMore:false};}setTimeout(()=>window.__resolve(id,res),10);};Router.reset('search',{scope:'all',query:'普通测试影片'});}''',desktop)
        page.locator('.search-account-blocked:visible').wait_for()
        page.locator('.card-title:visible').filter(has_text='普通测试影片').wait_for()
        page.locator('.search-status:visible').filter(has_text='搜索失败：网络错误').wait_for()
        assert page.evaluate('events')==0
        assert page.locator('.sheet.open').count()==0
        blocked=page.locator('.search-group:visible').filter(has_text='测试来源甲')
        assert not blocked.locator('.search-more').is_visible()
        assert page.locator('.search-group:visible').filter(has_text='测试来源丙').locator('.search-more').is_visible()
        page.locator('.scope-tab').nth(1).click();page.wait_for_timeout(350)
        assert page.locator('.search-result-pane[aria-hidden=false] .search-account-blocked').count()==1
        page.locator('.scope-tab').nth(0).click();page.wait_for_timeout(350)
        assert page.evaluate('calls.blocked')==1
        assert page.evaluate('events')==0
        assert not errors,errors
        print(('Windows' if desktop else 'Android')+': PASS no unsolicited auth modal; source notice; normal results and network retry; no automatic retry')
        page.close()
    b.close()
