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
        for width,height in [(390,844),(1280,820)]:
            page=browser.new_page(viewport={'width':width,'height':height},has_touch=width<600); page.set_content(html); page.wait_for_selector('.card-title')
            page.wait_for_function('document.querySelector(".card-cover img").naturalWidth>0')
            page.wait_for_function('fixture.calls.some(c=>c[0]==="source.cover")')
            assert page.evaluate('normalizeImage("//example.invalid/a.png")')=='https://example.invalid/a.png'
            assert 'img=1' in page.evaluate('px("https://example.invalid/a.png")')
            page.locator('#src-chip').click(); page.wait_for_selector('.sheet.open'); page.wait_for_timeout(250)
            assert page.locator('.sheet-body').evaluate('(e)=>e.scrollTop')>0
            assert page.locator('.source-selected').is_visible()
            if width<600:
                grip=page.locator('.sheet-grip').bounding_box();x=grip['x']+grip['width']/2;y=grip['y']+grip['height']/2;page.mouse.move(x,y);page.mouse.down();page.mouse.move(x,y+160,steps=12);page.mouse.up();page.wait_for_function('!document.querySelector(".sheet.open")');print('PASS drag dismiss',flush=True)
            else: page.locator('.sheet [data-a=close]').click()
            page.wait_for_timeout(350)
            page.locator('[data-nav=settings]:visible').click(); page.wait_for_selector('text=视频源'); assert page.locator('#page').inner_text().strip()
            page.locator('[data-nav=home]:visible').click(); page.wait_for_selector('.card-title')
            print(f'PASS {width}x{height}: home, image, source picker scroll, settings and return',flush=True)
            page.evaluate(r'''data=>{const obj=(name,type)=>URL.createObjectURL(new Blob([Uint8Array.from(atob(data[name]),c=>c.charCodeAt(0))],{type}));let list=atob(data['test.m3u8']);for(const n in data)if(n.endsWith('.ts'))list=list.replaceAll(n,obj(n,'video/mp2t'));fixture.media={hls:URL.createObjectURL(new Blob([list],{type:'application/vnd.apple.mpegurl'})),mp4:obj('test.mp4','video/mp4')};}''',media)
            page.locator('#all-cats').click(); page.get_by_text('全部分类',exact=True).last.wait_for();page.locator('.all-categories .chip').first.click();page.wait_for_timeout(350)
            page.locator('#btn-search').click();assert page.locator('#search-cats').count()==0; assert page.locator('#go').evaluate('(e)=>e.getBoundingClientRect().width>=55&&getComputedStyle(e).whiteSpace==="nowrap"');page.locator('#q').fill('fixture');assert page.locator('#search-source').inner_text()=='全部已启用视频源';page.locator('#go').click()
            page.wait_for_function('document.querySelectorAll(".search-group .card").length===120',timeout=10000)
            widths=page.locator('.search-group').first.locator('.card').evaluate_all('(xs)=>xs.map(x=>x.getBoundingClientRect().width)');assert max(widths)-min(widths)<1, widths
            page.evaluate('Router.back()');page.wait_for_selector('#all-cats');page.locator('#catalog-filters').get_by_text('2025',exact=True).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="source.catalog"&&c[1].filters&&c[1].filters.year==="2025")');print(f'PASS {width}: equal card widths {widths}, source-declared filter',flush=True);print(f'PASS {width}x{height}: category sheet and 40-source search with mocked responses',flush=True)
            page.evaluate('fixture.format="mp4";Player.open({source:"s29",drama:fixture.drama,chapters:[{id:"fixture-slow",title:"01",currentEpisode:1},{id:"fixture-fast",title:"02",currentEpisode:2}],index:0})')
            page.locator('#ep-embed .ep-btn').nth(1).click();page.wait_for_function('Player.st.chapter.id==="fixture-fast"&&pv.currentTime>0.25')
            page.wait_for_timeout(800);assert page.evaluate('Player.st.chapter.id==="fixture-fast"&&Player.st.index===1&&Player.st.mediaReady')
            page.evaluate('document.querySelector("#p-fav").click()');page.wait_for_function('fixture.favorite && document.querySelector("#p-fav").classList.contains("favorited")');page.evaluate('document.querySelector("#p-fav").click()');page.wait_for_function('!fixture.favorite && !document.querySelector("#p-fav").classList.contains("favorited")');
            page.evaluate('document.querySelector("#p-cache").click()');page.locator('.cache-choice input:checked').wait_for();assert not page.locator('.sheet.open.right').count();assert page.locator('.cache-choice input:checked').get_attribute('data-index')=='1';page.locator('.sheet #submit').click();page.wait_for_function('fixture.calls.some(c=>c[0]==="downloads.add"&&c[1].chapters[0].currentEpisode===2)');page.wait_for_timeout(400)
            page.evaluate('Player.toggleFS();document.querySelector("#p-cache").click()');modal='.sheet.open.player-anchor-v12' if width>800 else '.sheet.open.right';page.locator(modal+' .cache-choice').first.wait_for();page.wait_for_timeout(350);rect=page.locator(modal).bounding_box();assert (rect['y']+rect['height']<height-30 if width>800 else abs(rect['x']+rect['width']-width)<2 and rect['y']<2),rect;page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
            page.evaluate('document.querySelector("#c-speed").click()');page.locator(modal+' .speed-choice').first.wait_for();ys=page.locator('.speed-choice').evaluate_all('(xs)=>xs.map(x=>x.getBoundingClientRect().y)');assert len(set(ys))==len(ys),ys;page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350);page.evaluate('Player.toggleFS()');print(f'PASS {width}: fullscreen cache sheet placement, speed list',flush=True)
            # Regression: every full-screen control including lock and cursor, reset after movement.
            page.evaluate('Player.st.video.pause();Player.toggleFS()');page.wait_for_timeout(300)
            if width>800:
                assert page.evaluate('Shortcut.get("forward")==="ArrowRight" && Settings.get("playerEngine")==="web"')
                page.mouse.move(width/2,height/2);page.wait_for_timeout(3000);page.mouse.move(width/2+15,height/2);page.wait_for_timeout(2500)
                assert page.locator('#stage').evaluate('(e)=>e.classList.contains("ui-on")')
                page.wait_for_timeout(2700);assert not page.locator('#lock').is_visible();assert page.locator('#gesture').evaluate('(e)=>getComputedStyle(e).cursor')=='none'
                page.mouse.move(width/2+30,height/2);page.wait_for_function('document.querySelector("#stage").classList.contains("ui-on")');assert page.locator('#lock').is_visible()
            else:
                page.evaluate('document.querySelector("#lock").click()');assert not page.locator('#lock').is_visible();page.locator('#gesture').click(position={'x':150,'y':100});page.wait_for_function('document.querySelector("#stage").classList.contains("ui-on")');assert page.locator('#lock').is_visible();page.locator('#lock').click()
            page.evaluate('Player.toggleFS()');page.wait_for_timeout(650);assert page.locator('#pinfo').is_visible()
            if width>800: assert page.locator('#pinfo').bounding_box()['width']>=300
            print(f'PASS {width}: fullscreen lock/cursor, 5-second rearm on desktop, exit layout, default shortcuts',flush=True)
            if width<600:
                page.evaluate('Player.st.video.pause();Settings.set("seekPreview",true);Settings.set("gestureSeek",true)');box=page.locator('#gesture').bounding_box();x=box['x']+box['width']*.38;y=box['y']+box['height']*.5
                session=page.context.new_cdp_session(page)
                session.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]});session.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+65,'y':y}]});page.wait_for_timeout(350);assert page.locator('#pill-seek').evaluate('(e)=>e.classList.contains("show")');session.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});page.wait_for_timeout(500);print('PASS touch horizontal gesture (Chromium CDP)',flush=True)
            # Preview is an actual progressive video frame when available, and disappears when disabled.
            page.evaluate('Player.st.video.pause();Settings.set("seekPreview",true)');bar=page.locator('#bar').bounding_box();page.mouse.move(bar['x']+bar['width']*.35,bar['y']+bar['height']/2);page.mouse.down();page.wait_for_function('document.querySelector(".seek-preview").classList.contains("has-frame")',timeout=5000);assert page.locator('.seek-preview canvas').is_visible();page.mouse.up();page.wait_for_timeout(1500);page.evaluate('Settings.set("seekPreview",false)');page.mouse.click(bar['x']+bar['width']*.5,bar['y']+bar['height']/2);assert not page.locator('.seek-preview').is_visible();print(f'PASS {width}: decoded MP4 seek preview and disabled setting',flush=True)
            # Simulated receiver, no real television or LAN requests.
            page.evaluate('Cast.open({source:"s29",drama:fixture.drama,chapters:[{id:"fixture-fast",title:"01"}],index:0,media:{url:"https://example.invalid/movie.mp4",headers:{Referer:"https://example.invalid/"}}})');page.get_by_text('Fixture TV',exact=True).click();page.locator('#cast-progress').wait_for();assert page.evaluate('fixture.calls.some(c=>c[0]==="cast.load"&&c[1].relay===true)');page.wait_for_function('document.querySelector("#cast-dur").textContent==="01:00"');page.locator('#cast-play').click();page.wait_for_function('fixture.cast.state==="PAUSED_PLAYBACK"');page.wait_for_timeout(350);page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350);page.evaluate('Cast.open()');page.locator('#cast-progress').wait_for();assert page.locator('#cast-device-name').inner_text()=='Fixture TV';page.wait_for_timeout(350);page.locator('#cast-stop').click();page.get_by_text('投屏已结束',exact=True).wait_for();page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350);print(f'PASS {width}: DLNA UI discovery, progress, pause, reopen, stop (mock receiver)',flush=True)
            assert page.locator('#p-title .title-expand').count()==1;page.evaluate('document.querySelector("#p-title").click()');page.locator('.player-detail-sheet .row-cover').wait_for();page.locator('.sheet [data-a=close]').click();page.wait_for_timeout(350)
            page.evaluate('document.querySelector("#p-more").click()');page.locator('.category-filter').wait_for();page.locator('.category-filter').get_by_text('解码',exact=True).click();assert page.get_by_text('解码方式',exact=True).is_visible();page.locator('.category-filter').get_by_text('音效',exact=True).click();assert page.get_by_text('音效预设',exact=True).is_visible();page.locator('.category-filter').get_by_text('操作',exact=True).click();page.get_by_text('查看影视详情',exact=True).click();page.wait_for_selector('#eps .ep-btn');print(f'PASS {width}x{height}: late resolver, favorite, cache episode, title detail, categorized menu',flush=True)
            page.wait_for_timeout(350);page.evaluate('Router.reset("settings")');page.locator('#page').get_by_text('播放设置',exact=True).click();page.locator('.category-filter').get_by_text('音效',exact=True).click();assert page.get_by_text('音效预设',exact=True).is_visible();page.locator('.category-panel:visible .custom-select').first.click();page.locator('.choice-option').get_by_text('人声',exact=True).click();page.wait_for_timeout(350);assert page.evaluate('Settings.get("audioPreset","off")')=='voice';assert page.locator('select:visible').count()==0;page.evaluate('Router.back()');page.get_by_text('进入视频缓存中心',exact=True).click();page.locator('.cache-group .row-cover').wait_for();assert '4.0 KB' in page.locator('#cache-summary').inner_text();assert not page.locator('.cache-library-details').is_visible();page.locator('.cache-library-toggle').click();assert page.locator('.cache-library-details').is_visible();page.locator('.cache-library-toggle').click();assert not page.locator('.cache-library-details').is_visible();assert ' / ' in page.locator('.cache-group .row-sub').inner_text();page.get_by_text('Local fixture',exact=True).click();page.get_by_text('已暂停',exact=False).wait_for();assert page.locator('.cache-row progress').get_attribute('value')=='45';page.evaluate('Router.back()');page.locator('.cache-group').wait_for();assert page.locator('#cache-summary').is_visible();print(f'PASS {width}x{height}: cache group, episode and progress UI (mock only)',flush=True)
            page.evaluate('fixture.downloads=[2,1,3].map(i=>({id:"offline-"+i,source:"s29",drama:fixture.drama,chapter:{id:"offline-episode-"+i,title:"第"+i+"集",currentEpisode:i},status:"completed",bytes:4096,total:4096,progress:100}));')
            page.locator('#completed').click();page.wait_for_function('document.querySelector(".cache-group .row-sub")?.textContent.includes("3 集")');page.locator('.cache-group').click();page.locator('.cache-offline-item').nth(1).click();page.wait_for_function('Player.st.chapter.offlineCacheId==="offline-2"&&Player.st.mediaReady');assert page.locator('#ep-embed .ep-btn').count()==3
            page.locator('#ep-embed .ep-btn').nth(2).click();page.wait_for_function('fixture.calls.some(c=>c[0]==="downloads.play"&&c[1].id==="offline-3")&&Player.st.mediaReady');assert page.evaluate('Player.st.index===2');assert page.locator('#p-cast').is_visible()==(width>800);assert page.locator('[data-control=p-cast]').is_visible()==(width<600)
            page.locator('#p-cast' if width>800 else '[data-control=p-cast]').click();page.get_by_text('Fixture TV',exact=True).click();page.locator('#cast-progress').wait_for();assert page.evaluate('fixture.calls.some(c=>c[0]==="cast.load"&&c[1].cacheId==="offline-3")');page.locator('#cast-prev').click();page.wait_for_function('fixture.calls.some(c=>c[0]==="cast.load"&&c[1].cacheId==="offline-2")');page.wait_for_timeout(350);page.locator('#cast-stop').click();page.get_by_text('投屏已结束',exact=True).wait_for();page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350);page.evaluate('Player.handleBack()');page.locator('.cache-offline-item').first.wait_for();assert page.locator('#page').evaluate('(e)=>e.classList.contains("cache-center-v7")');row=page.locator('.cache-offline-item').first;rect=row.bounding_box();page.mouse.move(rect['x']+25,rect['y']+20);page.mouse.down();page.wait_for_timeout(650);page.mouse.up();page.get_by_text('删除缓存',exact=True).wait_for();page.evaluate('closeTopOverlay()');page.wait_for_timeout(350);assert page.locator('#cache-delete-all').is_visible();print(f'PASS {width}: offline collection order, per-episode file ID, cached cast & long-press delete confirmation',flush=True)
            page.evaluate('fixture.detailDelay=1200;Router.reset("history");resumePlay({source:"s29",sourceId:"1",dramaId:"s29:1",title:"Local fixture",chapterId:"s29:1:1"})');page.locator('.history-loading').wait_for(timeout=700);page.wait_for_selector('#pv',timeout=5000);assert page.evaluate('Player.active');assert page.evaluate('el(coverImg("","","很长的影视名称")).textContent')=='很';print(f'PASS {width}x{height}: immediate history navigation and one-character cover fallback',flush=True)
            page.evaluate('(()=>{const l=document.createElement("div");l.id="drag-fixture";l.style.cssText="position:fixed;top:100px;left:20px;z-index:10000;background:white;width:150px";document.body.appendChild(l);window.dragResult=null;["a","b","c"].forEach(id=>{const r=document.createElement("div");r.style.cssText="height:40px;color:black";r.textContent=id;l.appendChild(r);bindLongReorder(r,id,l,(a,b)=>dragResult=[a,b]);});})()')
            a=page.locator('#drag-fixture [data-sort-id=a]').bounding_box();b=page.locator('#drag-fixture [data-sort-id=c]').bounding_box();page.mouse.move(a['x']+10,a['y']+15);page.mouse.down();page.wait_for_timeout(500);page.mouse.move(b['x']+10,b['y']+15,steps=5);page.mouse.up();assert page.evaluate('dragResult')==['a','c'];print(f'PASS {width}x{height}: long press drag (mouse)',flush=True)
            page.close()
        browser.close()
