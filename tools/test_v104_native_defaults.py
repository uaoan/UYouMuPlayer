"""Chromium integration for default choices, removed detail browser button and WebView loss recovery.
Native playback events here are mocks, not an Android device or real Media3 decoder.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]/'ui'
with TemporaryDirectory() as tmp,sync_playwright() as p:
    clip=Path(tmp)/'test.webm'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=s=320x180:r=30','-t','24','-c:v','libvpx','-an',str(clip)],check=True)
    b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
    for desktop in (False,True):
        page=b.new_page(viewport={'width':1200 if desktop else 390,'height':720 if desktop else 844},has_touch=not desktop,is_mobile=not desktop)
        page.set_default_timeout(6000); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('https://fixture.invalid/**',lambda r:r.fulfill(status=200,content_type='video/webm',headers={'Access-Control-Allow-Origin':'*'},body=clip.read_bytes()))
        page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"><nav id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
        page.add_style_tag(path=str(base/'app.css'))
        for f in ['core.js','player.js','pages.js','category.js','anime4k.js']:page.add_script_tag(path=str(base/f))
        page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';Settings.data={};window.calls=[];SourceInfo.fixture={baseUrl:'https://example.test/'};window.fixture={source:'fixture',sourceId:'123',drama:{id:'show',title:'测试影视'},chapters:[{id:'ep',title:'第1集'}],cached:'cache1'};window.detailResponse={drama:{id:'show',title:'测试影视',detailUrl:'/detail/123'},chapters:fixture.chapters};window.call=(m,v)=>{calls.push([m,v]);if(m==='source.detail')return Promise.resolve(detailResponse);if(m==='downloads.play')return Promise.resolve({url:'https://fixture.invalid/test.webm',hls:false});if(m==='progress.get')return Promise.resolve(null);if(m==='danmaku.fetch'||m==='history.list')return Promise.resolve([]);if(m==='progress.all')return Promise.resolve({});if(m==='fav.contains')return Promise.resolve(false);if(m==='device.nativePlayback'&&v.action==='open'){let gen=v.generation;setTimeout(()=>Events.fire('nativePlayback',{generation:gen,duration:24,position:0,buffered:24,width:320,height:180,playing:true,paused:false,state:3,error:''}),25);}return Promise.resolve({});};Router.reset('detail',fixture);}''',desktop)
        page.wait_for_function('document.querySelector("#eps .ep-btn")')
        assert page.locator('#detail-browser').count()==0
        page.evaluate('Router.reset("playback")')
        row=page.locator('.set-item').filter(has_text='进度画面预览');assert not row.locator('.switch').evaluate('e=>e.classList.contains("on")')
        assert page.evaluate('preferredPlayerEngine()')==('web' if desktop else 'exo')
        assert page.evaluate('preferredDecoderMode()')=='software'
        if not desktop:
            page.get_by_role('tab',name='解码',exact=True).click()
            assert page.locator('.set-item').filter(has_text='播放内核').inner_text().find('原生 ExoPlayer')>=0
            assert '软件' in page.locator('.set-item').filter(has_text='ExoPlayer 解码方式').inner_text()
        page.evaluate('Router.reset("player",fixture)')
        page.wait_for_function('Player.st && Player.st.mediaReady')
        if desktop:
            for button,label in [('c-ep','选集'),('p-cache','缓存'),('p-more','设置'),('p-cast','投屏')]:
                control=page.locator('#'+button)
                assert control.locator('.desktop-control-label').text_content()==label
                assert control.locator('svg').count()==1 and control.locator('svg').evaluate('e=>getComputedStyle(e).display')=='none'
                assert control.locator('svg').get_attribute('data-icon')
            print('Windows text controls retain SVG for layout editing: PASS',flush=True)
        if not desktop:
            assert page.evaluate('calls.filter(c=>c[0]==="device.nativePlayback"&&c[1].action==="open").at(-1)[1].decoder')=='software'
            page.evaluate('Player.destroy();Settings.data={playerEngine:"web",danmakuOn:false};window.capturedCheck=null;window.originalInterval=window.setInterval;window.setInterval=(f,ms,...args)=>{if(ms===2000 && f.name==="checkWebPlayback"){window.capturedCheck=f;return 0;}return originalInterval(f,ms,...args);};Router.reset("player",fixture);')
        else:
            assert not page.evaluate('calls.some(c=>c[0]==="device.nativePlayback"&&c[1].action==="open")')
        page.wait_for_function('Player.st && Player.st.mediaReady && Player.st.video.currentTime>0.6')
        assert page.locator('.seek-preview').evaluate('e=>e.hidden')
        if not desktop:
            assert page.locator('body').evaluate('e=>e.classList.contains("android-web-video")')
            # Real Chromium video is playing; inject counter samples to exercise protection deterministically.
            page.evaluate('''()=>{let v=Player.st.video;window.frameCount=0;window.dropCount=0;v.getVideoPlaybackQuality=()=>({totalVideoFrames:frameCount,droppedVideoFrames:dropCount});capturedCheck();}''')
            for i in range(3):
                page.wait_for_timeout(420);page.evaluate('frameCount+=60;dropCount+=30;capturedCheck()')
            page.wait_for_function('calls.filter(c=>c[0]==="device.nativePlayback"&&c[1].action==="open").length===2 && Player.st.mediaReady')
            assert page.evaluate('Settings.get("playerEngine")')=='web'
            assert page.evaluate('calls.filter(c=>c[0]==="device.nativePlayback"&&c[1].action==="seek").at(-1)[1].value')>1
            assert page.evaluate('document.body.classList.contains("native-video") && !document.body.classList.contains("android-web-video")')
        page.evaluate('Player.destroy()')
        assert not errors,errors
        print(('Windows' if desktop else 'Android')+': PASS detail browser button removed, defaults, playback, preview off'+(' and simulated dropped-frame fallback with resume' if not desktop else ''),flush=True)
        page.close()
    b.close()
