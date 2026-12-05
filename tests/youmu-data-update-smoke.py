"""Linux Chromium test of shared HTML UI with mocked Kotlin bridge and local test media.
Not a test of Android WebView, Windows SWT/WebView2, external sites, or Kotlin proxy.
Requires Python playwright, Chromium and ffmpeg installed locally; no external internet.
"""
from pathlib import Path
import base64, json, shutil, subprocess, tempfile
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as temp:
    work=Path(temp)
    shutil.copytree(ROOT/'ui', work/'ui')
    # Original generated fixture, no third party video.
    (work/'media').mkdir()
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-t','6','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-g','48','-f','hls','-hls_time','2','-hls_list_size','0',str(work/'media'/'test.m3u8')],check=True)
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(work/'media'/'test.m3u8'),'-c','copy',str(work/'media'/'test.mp4')],check=True)
    # In-memory fixture: no external URLs or actual network requests.
    base='https://umovie.test'
    img='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgS0AAAAASUVORK5CYII='
    media={p.name:base64.b64encode(p.read_bytes()).decode() for p in (work/'media').iterdir()}
    bridge=r'''(() => {
      const sources=Array.from({length:40},(_,i)=>({id:'s'+i,name:'Source '+i,enabled:true,capabilities:i===29?['cover']:[]}));
      const drama={id:'s29:1',sourceId:'1',title:'Local fixture',cover:IMAGE_FIXTURE};
      const chapters=[{id:'s29:1:1',title:'01',currentEpisode:1}];
      window.fixture={drama,chapters,copied:'',format:'hls',calls:[],favorite:false,detailDelay:5};
      window.__bridge={post(m,p,id){p=JSON.parse(p);fixture.calls.push([m,p]);let d=true;
        switch(m){case 'app.info':d={version:'1.0.0',platform:window.innerWidth>800?'windows':'android',proxyBase:'https://umovie.test',proxyToken:'fixture'};break;
        case 'settings.all':d={currentSource:'s29',danmakuOn:false,autoNext:false,playerEngine:window.innerWidth>800?'mpv':'web','shortcut:forward':'Numpad6'};break;
        case 'app.remoteConfig': d=fixture.remote||{notice:{enable:true,content:'欢迎使用优幕 https://example.com/help'},update:{title:'v1.2.0 功能优化版本',version:'1.2.0',updateTime:'2026-12-05',forceUpdate:false,updateContent:['修复部分场景下崩溃bug','优化界面加载速度','新增导出功能','调整部分交互逻辑']},newer:true,currentVersion:'1.0.0',url:window.innerWidth>800?'https://example.com/app.exe':'https://example.com/app.apk',direct:true};break;
        case 'data.export':d={format:'youmu-viewing-backup',schema:1,history:[{dramaId:'s29:1',title:'Local fixture',position:30}],favorites:[{dramaId:'s29:1'}],progress:{'s29:1|1':{position:30,duration:60,updatedAt:1}}};fixture.backup=d;break;
        case 'data.fetch':d=JSON.stringify(fixture.backup);break;case 'data.import':fixture.imported=p;d={history:1,favorites:1,progress:1};break;case 'data.backups':d=[{name:'viewing-1.json',time:100,size:123}];break;case 'data.readBackup':d=JSON.stringify(fixture.backup);break;
        case 'device.pickFile':setTimeout(()=>window.__emit('filePicked',JSON.stringify({text:JSON.stringify(fixture.backup),name:'backup.json'})),100);break;
        case 'device.downloadUpdate':setTimeout(()=>window.__emit('updateProgress',JSON.stringify({received:512,total:1024})),100);setTimeout(()=>window.__emit('updateFinished',JSON.stringify({ok:true,path:'update.apk'})),250);break;
        case 'modules.list':d=sources;break;case 'modules.checkUpdates':d=[];break;
        case 'source.categories':d=[{id:'all',name:'All',filters:[{key:'year',name:'年份',options:[{value:'2025',label:'2025'}]}]}];break;
        case 'source.catalog':d={items:[drama],hasMore:false};break;case 'source.search':d={items:[drama,{...drama,id:'long',sourceId:'2',title:'A'.repeat(180)},{...drama,id:'medium',sourceId:'3',title:'中等标题'}],hasMore:false};break;
        case 'searchHistory.list':d=['fixture'];break;
        case 'downloads.play':d={url:fixture.media.mp4,hls:false};break;case 'downloads.list':d=fixture.downloads||[{id:'cache1',source:'s29',drama,chapter:chapters[0],status:'paused',progress:45,bytes:4096,total:9000,speed:0}];break;
        case 'source.detail':d={drama,chapters};break;case 'fav.contains':d=fixture.favorite;break;case 'fav.add':fixture.favorite=true;break;case 'fav.remove':fixture.favorite=false;break;case 'downloads.add':d={added:1};break;
        case 'source.cover':d=IMAGE_FIXTURE;break;
        case 'danmaku.fetch':d=fixture.format==='hls'?[{t:1,text:'fixture comment',mode:1,color:16777215}]:[];break;
        case 'cast.discover':d=[{id:'tv',name:'Fixture TV',volume:true}];break;case 'cast.load':fixture.cast={active:true,device:'Fixture TV',deviceId:'tv',title:p.title,position:2,duration:60,state:'PLAYING',volume:40,volumeSupported:true,rate:'1'};d=fixture.cast;break;case 'cast.status':d=fixture.cast||{active:false};break;case 'cast.command':if(p.action==='pause')fixture.cast.state='PAUSED_PLAYBACK';if(p.action==='play')fixture.cast.state='PLAYING';if(p.action==='seek')fixture.cast.position=p.value;if(p.action==='rate')fixture.cast.rate=p.value;if(p.action==='volume')fixture.cast.volume=p.value;if(p.action==='stop')fixture.cast.active=false;break;case 'source.resolve':d={url:'https://umovie.test/media/test.'+(fixture.format==='hls'?'m3u8':'mp4'),credentials:{referer:'https://example.invalid/',userAgent:'fixture',cookie:'fixture=ok'}};break;
        case 'proxy.prepare':d={url:fixture.media[fixture.format],hls:fixture.format==='hls'};break;
        case 'progress.get':d=null;break;case 'progress.all':d={};break;case 'history.list':case 'fav.list':d=[];break;case 'device.copy':fixture.copied=p.text;break;
        }setTimeout(()=>window.__resolve(id,JSON.stringify({ok:true,data:d})),m==='source.detail'?fixture.detailDelay:(m==='source.resolve'&&p.chapter.id==='fixture-slow'?600:5));
      }};
    })();'''
    import re
    html=(work/'ui'/'index.html').read_text()
    html=re.sub(r'<link rel="stylesheet" href="app.css">',lambda _: '<style>'+ (work/'ui'/'app.css').read_text()+'</style>',html)
    html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+ (work/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html)
    html=html.replace('<script>\n(function waitBridge','<script>'+bridge.replace('IMAGE_FIXTURE',json.dumps(img))+'</script><script>\n(function waitBridge')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        for width,height in [(390,844),(1280,820)]:
            import os
            if os.getenv("YOUMU_WIDTH") and width!=int(os.getenv("YOUMU_WIDTH")):continue
            page=browser.new_page(viewport={'width':width,'height':height},has_touch=width<600)
            page.set_default_timeout(7000);page.set_content(html)
            page.locator('.remote-dialog').wait_for()
            assert page.locator('.remote-notice-text a').inner_text()=='https://example.com/help'
            page.locator('.remote-notice-text a').click();page.wait_for_function('fixture.calls.some(c=>c[0]==="device.openExternal")')
            page.get_by_text('我知道了',exact=True).click();page.locator('.remote-changes').wait_for()
            assert page.locator('.remote-change').count()==4
            assert page.locator('.remote-link a').inner_text().endswith('.exe' if width>800 else '.apk')
            page.get_by_text('复制更新内容',exact=True).click();page.wait_for_function('fixture.copied.includes("新增导出功能")')
            page.get_by_text('下载更新',exact=True).click();page.get_by_text('安装更新',exact=True).wait_for();page.get_by_text('安装更新',exact=True).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="device.installUpdate")')
            page.get_by_text('稍后再说',exact=True).click();page.wait_for_selector('.remote-dialog',state='detached')
            page.locator('[data-nav=settings]:visible').click();page.get_by_text('数据管理',exact=True).click();page.wait_for_function('document.querySelector("#transfer-p").textContent==="1"')
            page.get_by_text('创建本地备份',exact=True).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="data.backup")')
            page.get_by_text('导出文本',exact=True).click();page.locator('.transfer-text').wait_for();assert 'youmu-viewing-backup' in page.locator('.transfer-text').input_value();page.get_by_text('复制全部文本',exact=True).click();page.wait_for_function('fixture.copied.includes("youmu-viewing-backup")');page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
            page.get_by_text('导出文件',exact=True).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="device.saveBackup"&&c[1].text.includes("position"))')
            page.get_by_text('导入文本',exact=True).click();page.locator('.transfer-text').fill(page.evaluate('JSON.stringify(fixture.backup)'));page.get_by_text('读取并导入',exact=True).click();page.locator('.sheet.open button').filter(has_text='确认导入').click();page.wait_for_function('fixture.imported && fixture.imported.replace===false');page.wait_for_timeout(400)
            page.get_by_text('导入文件',exact=True).click();page.get_by_text('覆盖（替换所有观看数据）',exact=True).click();page.locator('.sheet.open button').filter(has_text='确认导入').click();page.wait_for_function('fixture.imported.replace===true');page.wait_for_timeout(400)
            page.get_by_text('网络直链导入',exact=True).click();page.locator('.sheet.open input[type=url]').fill('https://example.com/backup.json');page.get_by_text('读取网络备份',exact=True).click();page.locator('.sheet.open button').filter(has_text='确认导入').click();page.wait_for_function('fixture.calls.filter(c=>c[0]==="data.import").length===3');page.wait_for_timeout(400)
            print(f'PASS {width}x{height}: startup announcement, update lines/links/copy/download/install bridge; backup text/file/network import and export bridge',flush=True)
            if width>800:
                page.evaluate('Router.reset("home");Player.open({source:"s29",drama:fixture.drama,chapters:fixture.chapters,index:0})');page.locator('#c-volume').wait_for()
                page.evaluate('document.querySelector("#pill-vol").classList.add("show");document.querySelector("#c-volume").dispatchEvent(new WheelEvent("wheel",{deltaY:100,bubbles:true,cancelable:true}))');assert not page.locator('#pill-vol').evaluate('(e)=>e.classList.contains("show")')
                page.locator('#gesture').click(button='right',position={'x':35,'y':35},force=True);page.locator('.sheet.open .sheet-title').wait_for();assert '播放设置' in page.locator('.sheet.open .sheet-title').inner_text();page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
                print('PASS Windows-sized: volume wheel immediately hides overlay, right click opens player settings',flush=True)
            page.evaluate('void RemoteApp.showUpdate({newer:true,currentVersion:"1.0.0",direct:false,url:"https://example.com/release.zip",update:{title:"必须更新",version:"1.2.0",forceUpdate:true,updateContent:["测试"]}})');page.locator('.remote-dialog').wait_for();assert not page.locator('.remote-close').is_visible();page.keyboard.press('Escape');page.evaluate('handleBack()');page.locator('.remote-mask').click(position={'x':4,'y':4});assert page.locator('.remote-dialog').is_visible();page.get_by_text('前往下载',exact=True).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="device.openExternal"&&c[1].url.endsWith("release.zip"))');print(f'PASS {width}: forced update blocks Escape/back/outside click; non-direct link opens browser bridge',flush=True)
            page.close()
        browser.close()
