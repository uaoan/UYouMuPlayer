"""Browser UI only: mocked native bridge, no remote media or native compilation."""
from pathlib import Path
import shutil, re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
BRIDGE=r'''window.fixture={calls:[],revision:1,delay:10,fail:false,installed:{test:"1.0.2"},actualVersion:"1.0.2"};
window.__bridge={post(m,p,id){p=JSON.parse(p);fixture.calls.push([m,p]);let data=true,err=null,delay=5;
const module=(id,name,version)=>({id,name,version,description:'Synthetic fixture',installed:!!fixture.installed[id],installedVersion:fixture.installed[id],hasUpdate:false,needsDowngrade:fixture.installed[id]>version});
switch(m){
case 'app.info':data={version:'1.0.0',platform:innerWidth>800?'windows':'android'};break;
case 'settings.all':data={};break;
case 'app.remoteConfig':data={notice:{enable:false},newer:false};break;
case 'modules.list':data=[];break;
case 'modules.checkUpdates':data=[];break;
case 'index.list':delay=fixture.delay;if(fixture.fail)err='HTTP 503（未使用旧缓存）';else data=[module('test','仓库版本'+fixture.revision,'1.0.0'),module('wrong','错误模块','1.0.0')];break;
case 'modules.installIndex':case 'modules.reinstallIndex':if(p.id==='wrong')err='模块 ID 不一致：索引 wrong，清单 other';else if(fixture.actualVersion!==p.version)err='版本不一致：索引 v'+p.version+'，实际 manifest.json v'+fixture.actualVersion;else{fixture.installed[p.id]=p.version;data={id:p.id,version:p.version};}break;
case 'source.categories':data=[];break;
case 'history.list':case 'fav.list':data=[];break;
}setTimeout(()=>window.__resolve(id,JSON.stringify(err?{ok:false,error:err}:{ok:true,data})),delay);}};'''
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox'])
    for w,h in [(390,844),(1280,820)]:
        page=browser.new_page(viewport={'width':w,'height':h},has_touch=w<600)
        page.set_default_timeout(6000)
        html=(ROOT/'ui'/'index.html').read_text()
        html=html.replace('<link rel="stylesheet" href="app.css">','<style>'+(ROOT/'ui'/'app.css').read_text()+'</style>')
        html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+ (ROOT/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html)
        html=html.replace('<script>\n(function waitBridge','<script>'+BRIDGE+'</script><script>\n(function waitBridge')
        page.set_content(html)
        page.wait_for_function('window.App && App.ready')
        page.evaluate('Router.push("sources")')
        def open_repo():
            page.locator('#page #add').click()
            page.locator('.sheet.open').wait_for()
        def close_repo():
            page.locator('.sheet.open [data-a=close]').click()
            page.wait_for_selector('.sheet',state='detached')
        open_repo();page.get_by_text('仓库版本1',exact=False).wait_for();close_repo()
        page.evaluate('fixture.revision=2');open_repo();page.get_by_text('仓库版本2',exact=False).wait_for()
        assert page.get_by_text('仓库版本1',exact=False).count()==0
        page.evaluate('fixture.revision=3');page.get_by_text('刷新在线仓库',exact=True).click();page.get_by_text('仓库版本3',exact=False).wait_for()
        def row(): return page.get_by_text('仓库版本3',exact=False).locator('xpath=ancestor::div[contains(@class,"store-item")]')
        row().get_by_role('button',name='按索引重装',exact=True).click()
        page.get_by_role('button',name='取消',exact=True).click()
        assert page.evaluate('fixture.calls.filter(c=>c[0]==="modules.reinstallIndex").length')==0
        row().get_by_role('button',name='按索引重装',exact=True).click()
        page.get_by_role('button',name='确认重装',exact=True).click()
        page.get_by_text('版本不一致：索引 v1.0.0，实际 manifest.json v1.0.2',exact=True).wait_for()
        assert page.evaluate('fixture.installed.test')=='1.0.2'
        page.evaluate('fixture.actualVersion="1.0.0";HomeCache.cats=[{}];HomeCache.data={old:{items:[{}]}}')
        row().get_by_role('button',name='按索引重装',exact=True).click()
        page.get_by_role('button',name='确认重装',exact=True).click()
        row().get_by_role('button',name='重装',exact=True).wait_for()
        assert page.evaluate('fixture.installed.test')=='1.0.0'
        assert page.evaluate('HomeCache.cats===null && Object.keys(HomeCache.data).length===0')
        row().get_by_role('button',name='重装',exact=True).click()
        page.get_by_role('button',name='确认重装',exact=True).click()
        page.wait_for_function('fixture.calls.filter(c=>c[0]==="modules.reinstallIndex").length===3')
        row().get_by_role('button',name='重装',exact=True).wait_for()
        page.get_by_text('错误模块',exact=True).locator('xpath=ancestor::div[contains(@class,"store-item")]').get_by_role('button',name='安装',exact=True).click()
        page.get_by_text('模块 ID 不一致：索引 wrong，清单 other',exact=True).wait_for()
        close_repo();page.evaluate('fixture.fail=true');open_repo();page.get_by_text('仓库加载失败',exact=False).wait_for();assert page.locator('.sheet .store-item').count()==0
        page.evaluate('fixture.fail=false;fixture.revision=4');page.get_by_role('button',name='重试',exact=True).click();page.get_by_text('仓库版本4',exact=False).wait_for()
        page.evaluate('fixture.delay=800;fixture.revision=5');page.get_by_text('刷新在线仓库',exact=True).click();page.get_by_text('手动输入',exact=True).click();page.wait_for_timeout(1000);assert page.get_by_text('仓库版本5',exact=False).count()==0
        assert page.locator('.sheet textarea').count()>=1
        page.evaluate('fixture.delay=10;fixture.revision=6');page.get_by_text('在线仓库',exact=True).click();page.get_by_text('仓库版本6',exact=False).wait_for()
        calls=page.evaluate('fixture.calls.filter(c=>c[0]==="index.list")');assert len(calls)==7 and all(c[1]['force'] is True for c in calls),calls
        print(f'PASS {w}x{h}: {len(calls)} fresh index requests; reopening, manual refresh, explicit reinstall/downgrade, version mismatch preserves old module, inline ID error, network error/retry, obsolete response ignored',flush=True)
        page.close()
    browser.close()
