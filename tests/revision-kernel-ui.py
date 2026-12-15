"""Chromium mock-bridge regression; no actual third-party source or downloaded executable is used."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re, json
R=Path(__file__).resolve().parents[1]
html=(R/'ui/index.html').read_text()
html=re.sub(r'<link rel="stylesheet" href="app.css">',lambda _: '<style id="preview-test-css">'+(R/'ui/app.css').read_text()+'</style>',html)
html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+ (R/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html)
mock='''<script>window.requests=[];window.installed=false;window.__bridge={post(m,p,id){p=JSON.parse(p);requests.push([m,p]);let d=true;switch(m){case 'app.info':d={platform:window.testPlatform,proxyBase:'http://127.0.0.1:33333',proxyToken:'test'};break;case 'settings.all':d={appearance:'studio',playerEngine:'exo',danmakuOn:false,autoNext:false,windowsKernel:'hls'};break;case 'modules.list':d=[{id:'fixture',name:'Fixture',enabled:true}];break;case 'modules.probe':d={catalogOk:true,reachable:true,http:200,latencyMs:23,bytesPerSecond:1024000,bytes:262144,catalogMs:120,catalogCount:2};break;case 'source.categories':d=[{id:'a',name:'All'}];break;case 'source.catalog':d={items:[{id:'fixture:1',sourceId:'1',title:'Test'}]};break;case 'source.resolve':d={url:'https://example.invalid/live.m3u8',hls:true};break;case 'proxy.prepare':d={url:'http://127.0.0.1:33333/p/stream.m3u8',hls:true};break;case 'kernels.list':d=[{id:'hls',name:'hls.js',installed:true},{id:'dash',name:'dash.js',installed:false},{id:'shaka',name:'Shaka-Player',installed:false}];break;case 'progress.get':d=null;break;case 'downloads.list':case 'modules.checkUpdates':case 'history.list':case 'fav.list':case 'danmaku.fetch':d=[];break;case 'progress.all':d={};break;}setTimeout(()=>window.__resolve(id,JSON.stringify({ok:true,data:d})),2);}};</script>'''
html=html.replace('<script>\n(function waitBridge',mock+'<script>\n(function waitBridge')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    for platform,width in [('windows',1200),('android',390)]:
        pg=b.new_page(viewport={'width':width,'height':800});pg.set_default_timeout(3500);errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));pg.route('http**/*',lambda r:r.abort())
        pg.set_content(html.replace('<head>','<head><script>window.testPlatform='+json.dumps(platform)+'</script>',1),wait_until='domcontentloaded');pg.wait_for_function('App.ready')
        pg.evaluate('Router.push("sources")');pg.wait_for_selector('text=Fixture');pg.locator('[title="视频源设置"]').click();pg.get_by_text('一键测速',exact=True).click();pg.wait_for_function('document.querySelector(".probe-state")?.textContent==="接口正常"');assert '23 ms' in pg.locator('.probe-metrics').inner_text();print('PASS',platform,'测速入口、接口结果、延迟及速度展示',flush=True)
        pg.evaluate('while(Overlays.length)closeTopOverlay();Router.reset("settings");Router.push("appearance")');pg.wait_for_selector('.appearance-choice');assert pg.locator('.appearance-choice').count()==15
        sig=[]
        for t in ['silk','orbit','prism','canvas','zenith']:
            pg.evaluate('(t)=>{Settings.data.appearance=t;applyTheme()}',t);sig.append(pg.evaluate('getComputedStyle(document.body).getPropertyValue("--bg")'));assert pg.evaluate('(t)=>document.body.classList.contains("appearance-"+t)',t)
        assert len(set(sig))==5;print('PASS',platform,'15 套主题及五套独立样式',flush=True)
        px=pg.evaluate('px("http://127.0.0.1:7788/img?u="+encodeURIComponent("https://example.invalid/poster.jpg")+"&r="+encodeURIComponent("https://example.invalid/"))');assert '33333/p?' in px;print('PASS',platform,'旧封面描述映射动态代理',flush=True)
        if platform=='windows':
            pg.evaluate('Router.reset("settings");Router.push("playback")');pg.get_by_role('tab',name='解码',exact=True).click();pg.wait_for_selector('.kernel-card');assert pg.locator('.kernel-card').count()==4;pg.get_by_text('恢复原 WebView 播放器及默认解码',exact=True).click();pg.wait_for_function('Settings.data.windowsKernel==="default"&&Settings.data.decoderMode==="auto"');print('PASS Windows 内核列表及恢复默认设置（模拟桥接）',flush=True)
        else:
            pg.evaluate('Player.open({source:"fixture",drama:{id:"fixture:1",title:"Fixture"},chapters:[{id:"c1",title:"1"}],index:0})');pg.wait_for_function('requests.some(x=>x[0]==="device.nativePlayback"&&x[1].action==="open")');pg.evaluate('(()=>{var g=requests.find(x=>x[0]==="device.nativePlayback"&&x[1].action==="open")[1].generation;window.__emit("nativePlayback",JSON.stringify({generation:g,state:3,playing:true,paused:false,duration:0,position:10,buffered:15,width:640,height:360,live:true,timelineKnown:true}));})()');pg.wait_for_function('Player.st.mediaReady&&Player.st.mediaKind==="live"');assert pg.locator('#media-kind').inner_text()=='直播';assert pg.evaluate('!document.querySelector("#p-error").classList.contains("show")');print('PASS Android 无固定时长直播确认就绪（模拟原生事件）',flush=True)
        assert not errors,errors;pg.close()
    b.close()
