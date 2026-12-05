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
      window.fixture={drama,chapters,copied:'',format:'hls',calls:[]};
      window.__bridge={post(m,p,id){p=JSON.parse(p);fixture.calls.push([m,p]);let d=true;
        switch(m){case 'app.info':d={platform:window.innerWidth>800?'windows':'android',proxyBase:'https://umovie.test',proxyToken:'fixture'};break;
        case 'settings.all':d={currentSource:'s29',danmakuOn:false,autoNext:false};break;
        case 'modules.list':d=sources;break;case 'modules.checkUpdates':d=[];break;
        case 'source.categories':d=[{id:'all',name:'All'}];break;
        case 'source.catalog':d={items:[drama],hasMore:false};break;
        case 'source.detail':d={drama,chapters};break;
        case 'source.cover':d=IMAGE_FIXTURE;break;
        case 'danmaku.fetch':d=fixture.format==='hls'?[{t:1,text:'fixture comment',mode:1,color:16777215}]:[];break;
        case 'source.resolve':d={url:'https://umovie.test/media/test.'+(fixture.format==='hls'?'m3u8':'mp4'),credentials:{referer:'https://example.invalid/',userAgent:'fixture',cookie:'fixture=ok'}};break;
        case 'proxy.prepare':d={url:fixture.media[fixture.format],hls:fixture.format==='hls'};break;
        case 'progress.get':d=null;break;case 'progress.all':d={};break;case 'history.list':case 'fav.list':d=[];break;case 'device.copy':fixture.copied=p.text;break;
        }setTimeout(()=>window.__resolve(id,JSON.stringify({ok:true,data:d})),5);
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
            page=browser.new_page(viewport={'width':width,'height':height}); page.set_content(html); page.wait_for_selector('.card-title')
            page.wait_for_function('document.querySelector(".card-cover img").naturalWidth>0')
            page.wait_for_function('fixture.calls.some(c=>c[0]==="source.cover")')
            assert page.evaluate('normalizeImage("//example.invalid/a.png")')=='https://example.invalid/a.png'
            assert 'img=1' in page.evaluate('px("https://example.invalid/a.png")')
            page.locator('#src-chip').click(); page.wait_for_selector('.sheet.open'); page.wait_for_timeout(250)
            assert page.locator('.sheet-body').evaluate('(e)=>e.scrollTop')>0
            assert page.locator('.source-selected').is_visible()
            page.locator('.sheet [data-a=close]').click(); page.wait_for_timeout(300)
            page.locator('[data-nav=settings]:visible').click(); page.wait_for_selector('text=视频源'); assert page.locator('#page').inner_text().strip()
            page.locator('[data-nav=home]:visible').click(); page.wait_for_selector('.card-title')
            print(f'PASS {width}x{height}: home, image, source picker scroll, settings and return',flush=True)
            page.evaluate(r'''data=>{const obj=(name,type)=>URL.createObjectURL(new Blob([Uint8Array.from(atob(data[name]),c=>c.charCodeAt(0))],{type}));let list=atob(data['test.m3u8']);for(const n in data)if(n.endsWith('.ts'))list=list.replaceAll(n,obj(n,'video/mp2t'));fixture.media={hls:URL.createObjectURL(new Blob([list],{type:'application/vnd.apple.mpegurl'})),mp4:obj('test.mp4','video/mp4')};}''',media)
            # Exercise the real route path, cache identity and network calls, not just direct Player.open.
            page.locator('.card').first.click(); page.wait_for_selector('#eps .ep-btn');
            page.evaluate('window.cachedDetail=document.querySelector("#page");window.detailCalls=fixture.calls.filter(x=>x[0]==="source.detail").length')
            page.locator('#eps .ep-btn').first.click();
            page.wait_for_function('document.querySelector("#pv") && document.querySelector("#pv").currentTime > 0.25')
            page.evaluate('Player.handleBack()'); page.wait_for_selector('#eps .ep-btn')
            assert page.evaluate('cachedDetail===document.querySelector("#page") && detailCalls===fixture.calls.filter(x=>x[0]==="source.detail").length')
            page.evaluate('Router.back()'); page.wait_for_selector('.card-title')
            print(f'PASS {width}x{height}: detail DOM restored without reloading source.detail',flush=True)
            for fmt in ['mp4','hls']:
                page.evaluate('fmt=>{fixture.format=fmt; Player.open({source:"s29",drama:fixture.drama,chapters:fixture.chapters,index:0})}',fmt)
                page.wait_for_function('document.querySelector("#pv") && document.querySelector("#pv").currentTime > 0.25',timeout=12000)
                assert page.evaluate('fixture.calls.filter(c=>c[0]==="proxy.prepare").slice(-1)[0][1].headers.Cookie')=='fixture=ok'
                page.wait_for_function('Player.st.dmRequest===Player.st.requestId')
                page.wait_for_timeout(120)
                assert page.evaluate('document.querySelector("#c-dm").hidden')==(fmt!='hls')
                if fmt=='mp4':
                    # Aspect selection changes the measured video box, independent of CSS aspect-ratio support.
                    page.evaluate('document.querySelector("#p-more").click()')
                    page.get_by_text('4:3',exact=True).click()
                    assert abs(page.evaluate('pv.offsetWidth/pv.offsetHeight')-4/3)<.03
                    assert page.evaluate('document.querySelector(".player-dm-settings").hidden')
                    page.evaluate('closeTopOverlay()'); page.wait_for_timeout(310)
                    if width<800:
                        page.evaluate('document.querySelector("#c-speed").click()'); assert not page.locator('.sheet.open').evaluate('(e)=>e.classList.contains("right")')
                        page.evaluate('closeTopOverlay(); Player.toggleFS()'); page.wait_for_timeout(320)
                        page.evaluate('document.querySelector("#c-speed").click()'); assert page.locator('.sheet.open').evaluate('(e)=>e.classList.contains("right")')
                        page.evaluate('closeTopOverlay(); Player.toggleFS()');page.wait_for_timeout(320)
                        # Actual pointer hold then move, no seek/volume/brightness transition.
                        rect=page.locator('#gesture').bounding_box(); x=rect['x']+rect['width']*.5;y=rect['y']+rect['height']*.55
                        page.mouse.move(x,y);page.mouse.down();page.wait_for_timeout(550)
                        assert page.evaluate('Player.st.boosted&&pv.playbackRate===2')
                        page.evaluate('window.heldVolume=Player.st.volume;window.heldBright=Player.st.brightness')
                        page.mouse.move(x+rect['width']*.3,y-rect['height']*.3,steps=5)
                        assert page.evaluate('Player.st.boosted&&Player.st.volume===heldVolume&&Player.st.brightness===heldBright')
                        page.mouse.up();assert page.evaluate('!Player.st.boosted&&pv.playbackRate===Player.st.speed')
                    else:
                        page.keyboard.press('Space');page.wait_for_function('pv.paused');page.keyboard.press('Space');page.wait_for_function('!pv.paused')
                        page.keyboard.down('Numpad6');page.wait_for_timeout(550);assert page.evaluate('Player.st.boosted&&pv.playbackRate===2');page.keyboard.up('Numpad6');assert page.evaluate('!Player.st.boosted')
                        page.keyboard.press('F11');assert page.evaluate('Player.st.fs');page.keyboard.press('F11');assert not page.evaluate('Player.st.fs')
                    # Real video frame -> WebGL canvas. Use paused frame and compare the actual framebuffer before/after changing sharpen intensity.
                    page.evaluate('pv.pause(); document.querySelector("#p-more").click()')
                    page.locator('#sh-v').evaluate('(e)=>{let slider=e.parentElement.parentElement.querySelector("input");slider.value=20;slider.dispatchEvent(new Event("input"));}')
                    page.wait_for_function('document.querySelector("#wrap").classList.contains("gl-active")',timeout=6000)
                    # Force two passes on same frame and sample the drawing buffer inside the draw callback.
                    hashes=page.evaluate(r'''async()=>{let st=Player.st, cpu=Anime4K.backend==='cpu',cv=document.getElementById(cpu?'soft-canvas':'gl-canvas'),gl=cpu?null:cv.getContext('webgl');function sample(v){return new Promise(resolve=>{let done=Anime4K.onFrame;Anime4K.onFrame=function(){let pixels;if(cpu)pixels=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;else{pixels=new Uint8Array(cv.width*cv.height*4);gl.readPixels(0,0,cv.width,cv.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);}let h=0;for(let i=0;i<pixels.length;i+=17)h=(Math.imul(h,31)+pixels[i])>>>0;Anime4K.onFrame=done;resolve(h);};Anime4K.setOptions('A',2,false,v);});}return [await sample(20),await sample(90)];}''')
                    assert hashes[0]!=hashes[1],hashes
                    print('Enhancement backend:',page.evaluate('Anime4K.backend'),flush=True)
                    page.locator('#sh-v').evaluate('(e)=>{let slider=e.parentElement.parentElement.querySelector("input");slider.value=0;slider.dispatchEvent(new Event("input"));}')
                    page.evaluate('closeTopOverlay();pv.play()'); page.wait_for_timeout(310)
                    print(f'PASS {width}x{height}: aspect, gesture/keyboard, actual sharpen pixel difference',flush=True)
                page.evaluate('document.querySelector("#p-more").click()'); page.get_by_text('复制当前播放链接',exact=True).click(); page.wait_for_function('fixture.copied.includes("/media/test.")'); page.evaluate('closeTopOverlay(); Player.handleBack()'); page.wait_for_selector('.card-title')
                print(f'PASS {width}x{height}: {fmt} decoded and playback clock advanced; credentials and copy',flush=True)
            page.close()
        browser.close()
