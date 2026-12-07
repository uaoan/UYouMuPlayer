"""Offline regression: both folder entry points, cancel, and simulated high refresh rates."""
from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1280,'height':800})
    page.set_content('<div id="app"><nav id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div>')
    page.add_style_tag(path=str(base/'app.css'))
    for name in ['core.js','player.js','pages.js']:page.add_script_tag(path=str(base/name))
    page.evaluate(r'''()=>{App.platform='windows';App.ready=true;document.body.className='desktop-shell platform-windows';window.dest='C:\\Videos';window.nextDest='D:\\影片';window.calls=[];window.call=(m)=>{calls.push(m);if(m==='downloads.path')return Promise.resolve(dest);if(m==='device.chooseDownloadFolder'){if(nextDest)dest=nextDest;return Promise.resolve(nextDest);}if(m==='downloads.list')return Promise.resolve([]);return Promise.resolve({});};Router.reset('settings');}''')
    page.locator('.download-folder-setting').click();page.wait_for_timeout(100)
    assert 'D:' in page.locator('.download-folder-setting').inner_text()
    page.evaluate('Router.push("downloads")');page.wait_for_timeout(100)
    assert 'D:' in page.locator('.cache-path').inner_text()
    page.evaluate(r"nextDest='E:\\Anime'");page.locator('.cache-change-folder').click();page.wait_for_timeout(100)
    assert 'E:' in page.locator('.cache-path').inner_text()
    page.evaluate('nextDest=null');page.locator('.cache-change-folder').click();page.wait_for_timeout(100)
    assert 'E:' in page.locator('.cache-path').inner_text()
    page.evaluate('Router.back()');page.wait_for_timeout(100)
    assert 'E:' in page.locator('.download-folder-setting').inner_text()
    print('PASS Windows settings/downloads folder synchronization, cancellation')
    result=page.evaluate('''async()=>{
      Settings.data={danmakuFont:22,danmakuArea:100,danmakuStroke:true};
      const oldRaf=window.requestAnimationFrame,oldCancel=window.cancelAnimationFrame;
      let cb=null;window.requestAnimationFrame=f=>(cb=f,1);window.cancelAnimationFrame=()=>{cb=null;};
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),coords=[];let directText=0;
      const draw=ctx.drawImage.bind(ctx);ctx.drawImage=(...args)=>{coords.push(args[1]);draw(...args);};ctx.fillText=()=>{directText++;};ctx.strokeText=()=>{directText++;};
      const video={currentTime:1,paused:false,playbackRate:1,duration:100};const dm=DanmakuEngine(canvas,video);dm.resize(800,300,1);dm.setItems([{t:0,text:'smooth scrolling',mode:1,color:16777215}]);dm.start();await new Promise(r=>setTimeout(r,100));
      // Simulate a 144 Hz monitor with coarse 50 ms media-clock samples.
      for(let i=0;i<144;i++){video.currentTime=1+Math.floor(i*1000/144/50)*.05;cb(1000+i*1000/144);}
      const moving=coords.length,distinct=new Set(coords).size,monotonic=coords.every((x,i)=>i===0||x<coords[i-1]);
      video.paused=true;cb(2000);let before=coords.length;cb(2007);cb(2014);let paused=coords.length===before;
      video.currentTime=4;dm.seek();cb(2021);let sought=coords.length===before+1&&coords.at(-1)<coords[before-1];dm.stop();window.requestAnimationFrame=oldRaf;window.cancelAnimationFrame=oldCancel;
      return {moving,distinct,monotonic,paused,sought,directText};
    }''')
    assert result=={'moving':144,'distinct':144,'monotonic':True,'paused':True,'sought':True,'directText':0},result
    print('PASS simulated 144 Hz, 144 distinct positions, cached text, pause and seek:',result)
    browser.close()
