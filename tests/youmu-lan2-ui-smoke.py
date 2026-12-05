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
        case 'lan.start':fixture.lan={phase:'idle',session:'idle'};d={...fixture.lan,deviceName:'优幕 · 本机',addresses:['192.168.1.2']};break;
        case 'lan.discover':d=[{id:'peer',name:'优幕 · 另一设备',address:'192.168.1.3'}];break;
        case 'lan.send':fixture.lan={phase:'verify',session:'send1',direction:'send',kind:p.kind,peer:'另一设备',count:p.ids.length,code:'12345678'};d={...fixture.lan,deviceName:'优幕 · 本机',addresses:['192.168.1.2']};break;
        case 'lan.status':d={...fixture.lan,deviceName:'优幕 · 本机',addresses:['192.168.1.2']};break;
        case 'lan.confirm':fixture.lan={...fixture.lan,phase:'done',message:'已确认保存'};break;
        case 'lan.action':{let t=fixture.lan;if(p.action==='pause')t.paused=true;if(p.action==='resume')t.paused=false;if(p.action==='stop')t.phase='cancelled';if(p.action==='delete')fixture.lan={phase:'idle',tasks:[]};d={...fixture.lan,deviceName:'优幕 · 本机',addresses:['192.168.1.2']};break;}
        case 'lan.stop':fixture.lan={phase:'idle'};break;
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
            page.get_by_text('我知道了',exact=True).click();page.get_by_text('稍后再说',exact=True).click();page.wait_for_selector('.remote-dialog',state='detached')
            page.locator('[data-nav=settings]:visible').click();page.get_by_text('下载管理',exact=True).wait_for()
            assert page.get_by_text('下载管理',exact=True).locator('xpath=ancestor::*[contains(@class,"set-item")]').locator('svg[data-icon=download]').count()==1
            page.get_by_text('赞助软件',exact=True).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="device.openExternal"&&c[1].url==="https://afdian.com/a/uaoan")')
            page.get_by_text('关于',exact=True).click();page.get_by_text('赞助软件',exact=True).click();page.wait_for_function('fixture.calls.filter(c=>c[0]==="device.openExternal"&&c[1].url==="https://afdian.com/a/uaoan").length===2');page.evaluate('Router.back()')
            page.get_by_text('数据管理',exact=True).click();page.get_by_text('局域网导出',exact=True).click();page.locator('.lan-peer').wait_for();page.locator('.lan-peer').click();page.locator('.lan-code').wait_for();assert page.locator('.lan-code').inner_text()=='1234 5678';page.get_by_text('配对码一致，确认',exact=True).click();page.get_by_text('传输完成',exact=True).first.wait_for();assert page.evaluate('fixture.calls.some(c=>c[0]==="lan.send"&&c[1].kind==="viewing")');page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
            page.get_by_text('局域网导入',exact=True).click();page.locator('.lan-peer').wait_for();page.evaluate('fixture.lan={phase:"verify",session:"receive1",direction:"receive",kind:"viewing",peer:"另一台优幕",code:"12345678"}');page.locator('.lan-code').wait_for();page.locator('.lan-confirm-option input').check();page.get_by_text('配对码一致，确认',exact=True).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="lan.confirm"&&c[1].replace===true)');page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
            page.evaluate('fixture.downloads=[{id:"one",source:"s29",drama:fixture.drama,chapter:fixture.chapters[0],status:"completed",bytes:4000,index:1},{id:"two",source:"s29",drama:fixture.drama,chapter:{title:"02"},status:"completed",bytes:5000,index:2},{id:"other",source:"s1",drama:{id:"s1:2",title:"Other fixture"},chapter:{title:"01"},status:"completed",bytes:6000,index:1}];Router.reset("settings");Router.push("downloads")');page.locator('[aria-label="局域网复制与迁移"]').click();page.locator('.lan-cache-group').first.wait_for();assert page.locator('.lan-cache-group').count()==2
            page.locator('#lan-all').click();assert '3 集' in page.locator('#lan-selected').inner_text();page.locator('#lan-none').click();page.locator('.lan-cache-group summary').first.click();page.locator('.lan-episode input').first.check();assert '1 集' in page.locator('#lan-selected').inner_text();page.locator('#lan-copy').click();page.locator('.lan-peer').wait_for();page.locator('.lan-peer').click();page.locator('.lan-code').wait_for();page.get_by_text('配对码一致，确认',exact=True).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="lan.send"&&c[1].kind==="cache"&&c[1].ids.length===1&&c[1].migrate===false)');page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
            page.locator('[aria-label="局域网复制与迁移"]').click();page.locator('#lan-all').click();page.locator('#lan-move').click();page.locator('[data-a=ok]').click();page.locator('.lan-peer').wait_for();page.locator('.lan-peer').click();page.wait_for_function('fixture.calls.some(c=>c[0]==="lan.send"&&c[1].kind==="cache"&&c[1].ids.length===3&&c[1].migrate===true)');page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
            # Compact list measurement and real custom progress rendering (mock bridge only).
            page.locator('[aria-label="局域网复制与迁移"]').click();page.locator('.lan-cache-group summary').first.wait_for()
            h=page.locator('.lan-cache-group summary').first.bounding_box()['height'];assert 40<=h<=62,h
            page.locator('.lan-cache-group summary').first.click();eh=page.locator('.lan-episode').first.bounding_box()['height'];assert 35<=eh<=48,eh
            page.locator('#lan-all').click();page.locator('#lan-copy').click();page.locator('.lan-peer').wait_for();ph=page.locator('.lan-peer').first.bounding_box()['height'];assert 36<=ph<=62,ph
            page.locator('.lan-peer').click();page.locator('.lan-code').wait_for();page.get_by_text('配对码一致，确认',exact=True).click()
            page.evaluate('fixture.lan={phase:"transfer",session:"cache-progress",direction:"send",kind:"cache",peer:"另一设备",count:3,bytes:10485760,received:5242880,speed:2097152,episodes:1,paused:false}')
            page.wait_for_function('document.querySelector(".lan-task .lan-progress-meta b")?.textContent==="50.0%"');assert page.locator('.lan-task .lan-progress-meta b').inner_text()=='50.0%';assert '2.0 MB/s' in page.locator('.lan-task .lan-progress-meta span').inner_text();assert page.locator('.lan-task .lan-progress-fill').evaluate('(e)=>e.style.width')=='50%';assert page.locator('.lan-panel progress').count()==0
            page.locator('.lan-task-actions').get_by_text('暂停',exact=True).click();page.locator('.lan-task-actions').get_by_text('继续',exact=True).wait_for();page.locator('.lan-task-actions').get_by_text('继续',exact=True).click();page.locator('.lan-task-actions').get_by_text('暂停',exact=True).wait_for()
            page.locator('.lan-task-tools').get_by_text('全部暂停',exact=True).click();page.locator('.lan-task-actions').get_by_text('继续',exact=True).wait_for();page.locator('.lan-task-tools').get_by_text('全部继续',exact=True).click();page.locator('.lan-task-actions').get_by_text('暂停',exact=True).wait_for()
            page.locator('.lan-task-actions').get_by_text('停止',exact=True).click();page.locator('[data-a=ok]').click();page.wait_for_function('fixture.lan.phase==="cancelled"');page.locator('.lan-task-tools').get_by_text('全部删除',exact=True).click();page.locator('[data-a=ok]').click();page.locator('.lan-task').wait_for(state='detached')
            assert page.evaluate('fixture.calls.some(c=>c[0]==="lan.action"&&c[1].all&&c[1].action==="delete")')
            print(f'PASS {width}x{height}: compact peer={ph}px group={h}px episode={eh}px; custom 50%/2 MB/s; pause/resume/stop and bulk actions (mock bridge)',flush=True)
            page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
            page.locator('[aria-label="局域网复制与迁移"]').click();page.locator('#lan-recv').click();page.locator('.lan-peer').wait_for();assert page.locator('.lan-segment button[data-mode=receive]').evaluate('(e)=>e.classList.contains("active")');page.locator('.sheet.open [data-a=close]').click();page.wait_for_function('fixture.calls.some(c=>c[0]==="lan.stop")');print(f'PASS {width}x{height}: renamed download entry/icon, both sponsor links, LAN export/import pairing, replace mode, all/group/episode selection, copy/move/receive and stop (mock bridge)',flush=True)
            page.close()
        browser.close()
