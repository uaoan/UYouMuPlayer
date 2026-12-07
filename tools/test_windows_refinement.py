"""Windows UI mock + actual Chromium compositor animation, simulated 240Hz pacing."""
from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=b.new_page(viewport={'width':1536,'height':984}); page.set_default_timeout(5000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('<div id="app"><nav id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
    page.add_style_tag(path=str(base/'app.css'))
    for name in ['core.js','player.js','pages.js']:page.add_script_tag(path=str(base/name))
    page.evaluate(r'''()=>{App.platform='windows';App.ready=true;document.body.className='desktop-shell platform-windows';window.dest='C:\\Videos';window.ms={phase:'idle',finished:true,remaining:1,destination:dest};window.calls=[];window.call=(m,v)=>{calls.push([m,v]);if(m==='downloads.path')return Promise.resolve(dest);if(m==='device.chooseDownloadFolder'){dest='D:\\Videos';ms.destination=dest;return Promise.resolve(dest);}if(m==='downloads.migration.status')return Promise.resolve({...ms});if(m==='downloads.list')return Promise.resolve([]);if(m==='progress.all')return Promise.resolve({});return Promise.resolve({});};Router.reset('settings');}''')
    page.get_by_text('软件帧率',exact=True).click();assert page.locator('[data-fps="0"]').get_attribute('aria-pressed')=='true'
    assert page.locator('[data-fps]').count()==8
    page.locator('[data-fps="240"]').click();assert page.evaluate('softwareFrameRate()')==240;assert page.evaluate('calls.some(c=>c[0]==="settings.set"&&c[1].key==="softwareFrameRate"&&c[1].value===240)')
    page.locator('#back').click();assert page.get_by_text('240 FPS',exact=True).count()==1
    page.evaluate('Router.push("downloads")');page.wait_for_timeout(500)
    assert page.locator('.migration-inline').is_hidden()
    page.locator('#threads').click();menu=page.locator('.sheet.open.app-anchor-menu');menu.wait_for();assert menu.locator('.app-menu-option').count()==2;assert menu.evaluate('(e)=>getComputedStyle(e,"::after").content')!='none'
    menu.get_by_text('下载线程',exact=False).click();page.locator('.sheet.open').get_by_text('4 个',exact=True).click();assert page.evaluate('Settings.get("downloadThreads",2)')==4
    page.wait_for_timeout(350);page.locator('#threads').click();page.locator('.sheet.open').get_by_text('下载位置更改',exact=True).click();page.locator('.dialog [data-a=cancel]').click();assert 'D:' in page.locator('.cache-path').inner_text();assert page.locator('.migration-inline').is_hidden()
    page.evaluate('ms={phase:"copying",finished:false,remaining:1,destination:dest,target:dest,copied:5,total:10,done:0,count:1}');page.locator('.migration-inline').wait_for(state='visible')
    rects=page.evaluate('''()=>[...document.querySelectorAll('.migration-inline,.cache-switch')].map(e=>{let r=e.getBoundingClientRect();return [r.left,r.right]})''');assert all(abs(a-b)<1 for a,b in zip(*rects)),rects
    print('PASS settings FPS persistence call, all 8 options, 2-option arrow menu, thread setting, directory change, hidden idle migration and exact horizontal alignment',flush=True)
    result=page.evaluate('''async()=>{
      Settings.data.softwareFrameRate=0;const c=document.createElement('canvas');Object.assign(c.style,{position:'absolute',left:'0px',top:'0px',width:'800px',height:'300px'});document.body.append(c);const v=new EventTarget();let raw=1,t0=performance.now();v.paused=false;v.seeking=false;v.playbackRate=1;v.duration=100;Object.defineProperty(v,'currentTime',{get:()=>v.paused?raw:raw+(performance.now()-t0)/1000});const dm=DanmakuEngine(c,v);dm.resize(800,300,1);dm.setItems([{t:0,text:'smooth compositor',mode:1,color:16777215}]);dm.start();await new Promise(r=>setTimeout(r,250));const layer=c.nextSibling,node=layer.querySelector('.danmaku-sprite');let a=node.getAnimations()[0],x1=Number(a.currentTime);await new Promise(r=>setTimeout(r,150));let x2=Number(a.currentTime);raw=v.currentTime;v.paused=true;v.dispatchEvent(new Event('pause'));await new Promise(r=>setTimeout(r,100));let x3=Number(a.currentTime);await new Promise(r=>setTimeout(r,120));let x4=Number(a.currentTime);dm.seek();dm.stop();let removed=!layer.isConnected;c.remove();return {moving:x2-x1>80,paused:Math.abs(x4-x3)<1,removed,animation:!!a};}''')
    assert all(result.values()),result
    print('PASS real Chromium Web Animations compositor, advancing time, pause, and cleanup',result,flush=True)
    result=page.evaluate('''async()=>{const old=requestAnimationFrame,oldc=cancelAnimationFrame;let cb;window.requestAnimationFrame=f=>(cb=f,1);window.cancelAnimationFrame=()=>{};const values={};for(let cap of [0,20,30,60,90,120,180,240]){Settings.data.softwareFrameRate=cap;const c=document.createElement('canvas'),ctx=c.getContext('2d');let n=0;const draw=ctx.drawImage.bind(ctx);ctx.drawImage=(...a)=>{n++;draw(...a)};const v={currentTime:1,paused:false,playbackRate:1,duration:100};const dm=DanmakuEngine(c,v);dm.resize(800,300,1);dm.setItems([{t:0,text:'moving',mode:1}]);dm.start();await new Promise(r=>setTimeout(r,50));for(let i=0;i<240;i++){v.currentTime=1+i/240;cb(1000+i*1000/240);}dm.stop();values[cap]=n;}window.requestAnimationFrame=old;window.cancelAnimationFrame=oldc;return values;}''')
    for cap,count in result.items():assert abs(count-(int(cap) or 240))<=1,result
    print('PASS simulated 240 Hz pacing for all options:',result,flush=True)
    assert not errors,errors;b.close()
