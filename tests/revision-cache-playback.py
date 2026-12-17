"""Real HLS decoding/seek in Linux Chromium with generated media and mocked desktop bridge.
Not a Windows WebView2 or Kotlin file-server performance benchmark.
"""
from pathlib import Path
import base64,json,re,subprocess,tempfile,time
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
html=(R/'ui/index.html').read_text()
html=re.sub(r'<link rel="stylesheet" href="app.css">',lambda _: '<style>'+ (R/'ui/app.css').read_text()+'</style>',html)
html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+ (R/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html)
mock='''<script>window.__bridge={post(m,p,id){let d=true;switch(m){case 'app.info':d={platform:'windows',proxyBase:"https://umovie.test",proxyToken:'fixture'};break;case 'settings.all':d={danmakuOn:false,autoNext:false,seekPreview:false};break;case 'downloads.play':d={url:window.fixtureMedia,hls:true,partial:false};break;case 'progress.get':d=null;break;case 'modules.list':case 'modules.checkUpdates':case 'downloads.list':case 'history.list':case 'fav.list':case 'danmaku.fetch':d=[];break;case 'progress.all':d={};break;}setTimeout(()=>window.__resolve(id,JSON.stringify({ok:true,data:d})),2);}};</script>'''
html=html.replace('<script>\n(function waitBridge',mock+'<script>\n(function waitBridge')
with tempfile.TemporaryDirectory() as d:
    d=Path(d)
    subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-t','16','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-g','48','-f','hls','-hls_time','2','-hls_list_size','0',str(d/'index.m3u8')],check=True)
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required']);pg=b.new_page(viewport={'width':1200,'height':780});pg.set_default_timeout(5000);errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
        pg.set_content(html);pg.wait_for_function('App.ready');pg.evaluate("""data=>{const obj=(name,type)=>URL.createObjectURL(new Blob([Uint8Array.from(atob(data[name]),c=>c.charCodeAt(0))],{type}));let list=atob(data['index.m3u8']);for(const n in data)if(n.endsWith('.ts'))list=list.replaceAll(n,obj(n,'video/mp2t'));window.fixtureMedia=URL.createObjectURL(new Blob([list],{type:'application/vnd.apple.mpegurl'}));}""",{f.name:base64.b64encode(f.read_bytes()).decode() for f in d.iterdir()});pg.evaluate('Player.open({source:"fixture",drama:{id:"fixture:1",title:"Generated test"},chapters:[{id:"c1",title:"1",offlineCacheId:"local"}],index:0,cached:true})');pg.wait_for_function('Player.st?.mediaReady&&Player.st.video.currentTime>0.15',timeout=8000)
        assert pg.evaluate('Player.st.mediaKind')=='video';assert pg.evaluate('Player.st.hls.config.backBufferLength')==100
        print('PASS real generated local HLS playback and VOD classification in Chromium',flush=True)
        for pos in [11,3]:
            start=time.monotonic();pg.evaluate('(pos)=>Player.st.video.currentTime=pos',pos);pg.wait_for_function('(pos)=>!Player.st.video.seeking&&Math.abs(Player.st.video.currentTime-pos)<1.5&&Player.st.video.readyState>=2',arg=pos,timeout=5000);print('PASS local HLS seek to %ss (Chromium blob fixture: %.2fs)'%(pos,time.monotonic()-start),flush=True)
        assert not errors,errors;b.close()
