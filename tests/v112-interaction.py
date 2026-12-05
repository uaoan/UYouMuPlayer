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
        switch(m){case 'app.info':d={platform:window.innerWidth>800?'windows':'android',proxyBase:'https://umovie.test',proxyToken:'fixture'};break;
        case 'settings.all':d={currentSource:'s29',danmakuOn:false,autoNext:false,playerEngine:window.innerWidth>800?'mpv':'web','shortcut:forward':'Numpad6'};break;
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
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required','--enable-unsafe-swiftshader','--use-angle=swiftshader'])
        page=browser.new_page(viewport={'width':1280,'height':820});page.set_content(html);page.wait_for_selector('.card-title')
        page.evaluate('Router.push("shortcuts")');page.wait_for_selector('.shortcut-dual');assert page.locator('.shortcut-dual').count()==10
        page.locator('.shortcut-dual').first.locator('button').nth(1).click();page.locator('.shortcut-capture').click(button='middle');page.wait_for_function('Settings.get("shortcut2:play", "")==="Mouse1"');assert page.evaluate('Shortcut.matches("play","Space")&&Shortcut.matches("play","Mouse1")');print('PASS dual shortcut capture including mouse middle button',flush=True)
        page.wait_for_timeout(350);page.keyboard.press('Escape');page.wait_for_selector('.card-title');page.evaluate('Router.push("sources")');page.wait_for_selector('[title="批量删除视频源"]');page.locator('[title="批量删除视频源"]').click();page.locator('.source-bulk').get_by_text('全选',exact=True).click();assert page.locator('.source-selecting input:checked').count()==40;page.locator('.source-bulk').get_by_text('删除所选 (40)',exact=True).click();page.locator('[data-a=ok]').click();page.wait_for_function('fixture.calls.filter(x=>x[0]==="modules.uninstall").length===40');print('PASS bulk source deletion dispatch (mock bridge)',flush=True)
        page.evaluate('Router.reset("settings")');page.get_by_text('播放设置',exact=True).click();page.wait_for_selector('.category-filter');page.evaluate('(()=>{let r=Array.from(document.querySelectorAll("input[type=range]")).find(e=>e.parentElement.classList.contains("custom-range"));if(!r)throw Error("no custom range");})()');page.locator('.custom-range:visible').first.wait_for();slider=page.locator('.custom-range:visible').first;box=slider.bounding_box();before=slider.locator('input').input_value();page.mouse.click(box['x']+box['width']*.82,box['y']+box['height']/2);after=slider.locator('input').input_value();assert before!=after,(before,after);assert slider.evaluate('(e)=>!!e.style.getPropertyValue("--range-pct")');print('PASS custom range pointer and value feedback',flush=True)
        page.evaluate('Router.reset("home")');page.wait_for_selector('.card-title');page.locator('.card').first.click();page.wait_for_selector('.detail-cover');assert page.locator('#page .detail-cover').count()==1;print('PASS shared cover transition navigation',flush=True)
        page.evaluate('Router.reset("settings");Router.push("downloads");fixture.downloads=[{id:"offline-1",source:"s29",drama:fixture.drama,chapter:fixture.chapters[0],status:"completed",bytes:4096,total:4096,progress:100}]');page.locator('#completed').click();page.locator('.cache-group').wait_for();page.locator('.cache-group').click(button='right');page.get_by_text('删除缓存',exact=True).wait_for();page.locator('[data-a=cancel]').click();print('PASS completed collection deletion confirmation',flush=True)
        browser.close()
