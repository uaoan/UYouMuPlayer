"""Headless Windows UI regression: live migration controls and entire offline library."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]/'ui'
with TemporaryDirectory() as tmp, sync_playwright() as p:
    clip=Path(tmp)/'test.webm'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=160x90:r=15','-t','4','-c:v','libvpx','-an',str(clip)],check=True)
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
    page=browser.new_page(viewport={'width':1280,'height':800});page.set_default_timeout(5000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('https://fixture.invalid/**',lambda r:r.fulfill(status=200,content_type='video/webm',headers={'Access-Control-Allow-Origin':'*'},body=clip.read_bytes()))
    page.set_content('<div id="app"><nav id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
    page.add_style_tag(path=str(base/'app.css'))
    for name in ['core.js','player.js','pages.js']:page.add_script_tag(path=str(base/name))
    page.evaluate(r'''()=>{App.platform='windows';App.ready=true;document.body.className='desktop-shell platform-windows';window.dest='C:\Videos';window.tasks=[];for(let g=0;g<10;g++){for(let ep=1;ep<=(g===9?35:3);ep++)tasks.push({id:`g${g}e${ep}`,source:`source${g%2}`,drama:{id:'show'+g,title:'电视剧 '+g,cover:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII='},chapter:{id:'ep'+ep,title:'第 '+ep+' 集',currentEpisode:ep},status:'completed',storageRoot:dest,bytes:1000});}tasks.push({...tasks[0],id:'unfinished',status:'downloading'});window.ms={phase:'idle',finished:true,remaining:62,destination:dest};window.calls=[];window.call=(m,v)=>{calls.push([m,v]);if(m==='downloads.path')return Promise.resolve(dest);if(m==='device.chooseDownloadFolder'){dest='D:\Videos';ms.destination=dest;return Promise.resolve(dest);}if(m==='downloads.migration.status')return Promise.resolve({...ms});if(m==='downloads.migration.start'){ms={phase:'copying',finished:false,remaining:62,destination:dest,target:dest,copied:5000,total:62000,done:5,count:62,current:'电视剧 1'};return Promise.resolve({...ms});}if(m==='downloads.migration.action'){ms.phase={pause:'paused',resume:'copying',cancel:'cancelled'}[v.action];ms.finished=v.action==='cancel';return Promise.resolve({...ms});}if(m==='downloads.list')return Promise.resolve(tasks);if(m==='downloads.play')return Promise.resolve({url:'https://fixture.invalid/'+v.id+'.webm',hls:false});if(m==='progress.all')return Promise.resolve({});if(m==='progress.get')return Promise.resolve(null);if(m==='danmaku.fetch')return Promise.resolve([]);return Promise.resolve({});};Router.reset('settings');}''')
    page.locator('.download-folder-setting').click();page.locator('.dialog [data-a=ok]').click();page.locator('.sheet.open .migration-phase').wait_for();page.wait_for_timeout(500)
    assert '迁移 / 校验中' in page.locator('.sheet.open .migration-phase').inner_text()
    page.evaluate('ms.copied=20000;ms.done=20');page.wait_for_timeout(500);assert '20 / 62' in page.locator('.sheet.open .migration-detail').inner_text()
    page.locator('.sheet.open [data-m=pause]').click();page.wait_for_timeout(200);assert page.locator('.sheet.open .migration-phase').inner_text()=='已暂停'
    page.locator('.sheet.open [data-m=resume]').click();page.wait_for_timeout(200);assert '迁移 / 校验中' in page.locator('.sheet.open .migration-phase').inner_text()
    page.locator('.sheet.open [data-m=cancel]').click();page.locator('.dialog [data-a=ok]').click();page.wait_for_timeout(250);assert page.locator('.sheet.open .migration-phase').inner_text()=='已取消'
    page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350);page.evaluate('Router.push("downloads")');page.wait_for_timeout(350);assert '已取消' in page.locator('.page .migration-phase').inner_text();assert 'D:' in page.locator('.cache-path').inner_text()
    print('PASS migration prompt, live polling, pause/resume/cancel, settings/download status synchronization',flush=True)
    page.locator('#completed').click();page.locator('.cache-group').first.click();page.locator('[data-cache-id=g0e2] .offline-poster img').wait_for();page.locator('[data-cache-id=g0e2]').click();page.wait_for_function('Player.st && Player.st.mediaReady');
    assert page.evaluate('Player.st.collections.length')==10
    assert page.evaluate('Player.st.collections.reduce((n,g)=>n+g.chapters.length,0)')==62
    assert page.evaluate('Player.st.chapter.offlineCacheId')=='g0e2'
    page.locator('#ep-embed .offline-collection-toggle').click();assert page.locator('#ep-embed .offline-collection-option').count()==10;assert page.locator('#ep-embed .offline-collection-option img').count()==10;assert page.locator('#pi-cover img').count()==1
    page.locator('#ep-embed [data-collection="9"]').click();assert page.locator('#ep-embed .ep-btn').count()==30;assert page.evaluate('Player.st.chapter.offlineCacheId')=='g0e2'
    page.locator('#ep-embed .rt').last.click();assert page.locator('#ep-embed .ep-btn').count()==5;page.locator('#ep-embed .ep-btn').last.click();page.wait_for_function('Player.st.mediaReady && Player.st.chapter.offlineCacheId==="g9e35"');assert '电视剧 9' in page.locator('#pi-title').inner_text()
    page.evaluate('document.getElementById("c-ep").click()');page.locator('.sheet.open .offline-collection-toggle').click();page.locator('.sheet.open [data-collection="4"]').click();page.locator('.sheet.open .ep-btn').nth(1).click();page.wait_for_function('Player.st.mediaReady && Player.st.chapter.offlineCacheId==="g4e2"');assert page.evaluate('Player.st.source')=='source0';assert page.locator('.sheet.open .ep-btn.active').count()==1
    assert not errors,errors
    print('PASS all 10 collections / 62 completed episodes, exact initial episode, browsing without interruption, last page episode, overlay cross-collection playback, actual video media readiness',flush=True)
    browser.close()
