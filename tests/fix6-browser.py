"""Neutral offline fixtures: test actual DOM, native route selection, save bridge, live source switching."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import ast,re,json,base64
from urllib.parse import parse_qs,urlparse
R=Path(__file__).resolve().parents[1]
mock=next(ast.literal_eval(n.value) for n in ast.parse((R/'tests/revision-kernel-ui.py').read_text()).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='mock' for t in n.targets))
mock=mock.replace("case 'source.catalog':d={items:[{id:'fixture:1',sourceId:'1',title:'Test'}]};break;", "case 'source.catalog':d={items:[{id:'fixture:1',sourceId:'1',title:'Test',cover:'http://127.0.0.1:7788/img?u='+encodeURIComponent('https://poster.example.invalid/a.jpg?x=a+b')+'&r='+encodeURIComponent('https://source.example.invalid/')}],hasMore:false};break;")
# intercept net.request only for live data; normal host mock continues for all existing settings/player calls.
mock=mock.replace('switch(m){', '''switch(m){case 'net.request':if(p.url.includes('live_url.json'))d={status:200,body:'{"list":[{"type":"live","name":"地方频道","url":"https://fixture.invalid/a.m3u"},{"type":"live","name":"各平台直播","url":"https://fixture.invalid/b.m3u"},]}'};else if(p.url.includes('/a.m3u'))d={status:200,body:'#EXTM3U\\n#EXTINF:-1 tvg-logo="https://poster.example.invalid/logo.png" group-title="新闻",新闻频道\\nhttps://fixture.invalid/news.m3u8\\n#EXTINF:-1 group-title="音乐",音乐频道\\nhttps://fixture.invalid/music.m3u8'};else d={status:200,body:'#EXTM3U\\n#EXTINF:-1,平台直播\\nhttps://fixture.invalid/platform.m3u8'};break;case 'device.savePoster':d=true;break;''',1)
html=(R/'ui/index.html').read_text().replace('<link rel="stylesheet" href="app.css">','<style>'+ (R/'ui/app.css').read_text()+'</style>')
html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+ (R/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html).replace('<script>\n(function waitBridge',mock+'<script>\n(function waitBridge')
GIF=base64.b64decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for platform,width in [('windows',1200),('android',390)]:
  pg=b.new_page(viewport={'width':width,'height':800},has_touch=platform=='android');pg.set_default_timeout(8000);errs=[];seen=[];pg.on('pageerror',lambda e:errs.append(str(e)))
  def route(r):
   u=urlparse(r.request.url);q=parse_qs(u.query)
   if u.path=='/fixture.html':r.fulfill(status=200,content_type='text/html',body=html.replace('<head>','<head><script>window.testPlatform='+json.dumps(platform)+'</script>',1));return
   if 'img' in q and 'u' in q:
    x=q['u'][0];ref=q.get('r',[''])[0];seen.append((base64.urlsafe_b64decode(x+'='*((-len(x))%4)).decode(),q.get('nativePoster',[''])[0]));r.fulfill(status=200,content_type='image/gif',headers={'Access-Control-Allow-Origin':'*'},body=GIF);return
   if u.path.endswith('/cover-default.svg') or u.path.endswith('/youmu.svg'):r.fulfill(status=200,content_type='image/svg+xml',body=(R/'ui'/u.path.split('/')[-1]).read_text());return
   r.abort()
  pg.route('http**/*',route);pg.set_content(html.replace('<head>','<head><script>window.testPlatform='+json.dumps(platform)+'</script>',1),wait_until='domcontentloaded');pg.wait_for_function('App.ready&&document.querySelector(".card-cover img")?.naturalWidth===1');assert ('7788' in seen[0][0]) if platform=='windows' else (seen[0][1]=='1' and 'x=a+b' in seen[0][0]);print('PASS',platform,'cover route with original query',flush=True)
  pg.evaluate('Router.push("playback")');pg.get_by_role('tab',name='手势',exact=True).click();slider=pg.locator('.set-slider').filter(has_text='手势提示不透明度').locator('input');slider.evaluate('(e)=>{e.value=43;e.dispatchEvent(new Event("input",{bubbles:true}));}');assert pg.evaluate('Settings.get("gestureHudOpacity")')==43;assert pg.evaluate('document.documentElement.style.getPropertyValue("--gesture-hud-opacity")')=='0.43';print('PASS',platform,'global gesture opacity setting',flush=True)
  pg.evaluate('void RemoteApp.showNotice({enable:true,content:"示例【https://poster.example.invalid/notice.gif**50dp】结束"});');pg.wait_for_function('document.querySelector(".remote-image img")?.naturalWidth===1');img=pg.locator('.remote-image img');assert img.evaluate('(e)=>e.style.width')=='50px';(img.dispatch_event('contextmenu') if platform=='windows' else img.dispatch_event('pointerdown',{'button':0,'pointerType':'touch','clientX':100,'clientY':200}));pg.wait_for_selector('.remote-image-menu.open');pg.get_by_text('保存图片',exact=True).click();pg.wait_for_function('requests.some(x=>x[0]==="device.savePoster"&&x[1].png.startsWith("iVBOR"))');print('PASS',platform,'notice image width, context menu, real canvas PNG sent to save bridge',flush=True)
  pg.get_by_text('我知道了',exact=True).click();pg.wait_for_timeout(320)
  pg.evaluate('void RemoteApp.showUpdate({newer:true,update:{title:"新版",version:"2.0",updateContent:["【https://poster.example.invalid/update.gif*80dp】"]},url:"https://fixture.invalid/download",direct:false})');pg.wait_for_function('document.querySelector(".remote-image img")?.naturalWidth===1');assert pg.locator('.remote-image img').evaluate('(e)=>e.style.width')=='80px';pg.get_by_text('稍后再说',exact=True).click();print('PASS',platform,'update image and single-star syntax',flush=True)
  if platform=='windows':
   pg.evaluate('Router.reset("home")');pg.locator('#sidebar [data-nav="live"]').click()
  else:
   pg.evaluate('Router.reset("home")');pg.locator('#tabbar [data-nav="category"]').click();pg.locator('.live-discover-tab').click()
  pg.wait_for_function('document.querySelectorAll(".live-card").length===2');assert pg.locator('#live-source').evaluate('(e)=>e.tagName')=='BUTTON';assert pg.locator('.live-card .no-cover').count()==2
  pg.locator('#live-search').fill('音乐');assert pg.locator('.live-card').count()==1;pg.locator('#live-source').click();pg.locator('.live-source-option .live-pick').nth(1).click();pg.wait_for_function('document.querySelector(".live-card .card-title")?.textContent==="平台直播"');pg.locator('.live-card').click();pg.wait_for_function('Router.current.page==="player"&&Player.st?.mediaKind==="live"');assert pg.evaluate('Router.current.params.liveMedia.url')=='https://fixture.invalid/platform.m3u8';assert not pg.evaluate('requests.some(x=>x[0]==="source.resolve"&&x[1].source==="live")');print('PASS',platform,'live source switching, current-source search, direct player route',flush=True)
  pg.locator('#p-more').click(force=True);pg.get_by_role('tab',name='播放',exact=True).click();sl=pg.locator('.player-settings-v8 .set-slider').filter(has_text='手势提示不透明度').locator('input');assert sl.input_value()=='43';sl.evaluate('(e)=>{e.value=66;e.dispatchEvent(new Event("input",{bubbles:true}));}');assert pg.evaluate('Settings.get("gestureHudOpacity")')==66
  pg.evaluate('document.querySelector("#pill-vol").classList.add("show")');assert pg.locator('#pill-vol').evaluate('(e)=>getComputedStyle(e).opacity')=='0.66';print('PASS',platform,'in-player shared opacity and computed style',flush=True)
  assert not errs,errs;pg.close()
 b.close()
