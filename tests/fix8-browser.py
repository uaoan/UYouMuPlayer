"""Chromium UI with mocked bridge; no actual streaming endpoints or system brightness changes."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import ast,re,json,base64
R=Path(__file__).resolve().parents[1]
mock=next(ast.literal_eval(n.value) for n in ast.parse((R/'tests/revision-kernel-ui.py').read_text()).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='mock' for t in n.targets))
mock=mock.replace('switch(m){', '''switch(m){case 'noticeImage.read':d=window.noticeCache[p.slot]?.url===p.url?{png:window.noticeCache[p.slot].png}:{};break;case 'noticeImage.write':window.noticeCache[p.slot]=p;break;case 'liveSources.list':d=[{id:'user:1',name:'Long source',url:'https://fixture.invalid/'+('verylongsegment'.repeat(40))}];break;case 'net.request':d={status:200,body:'{"list":[{"name":"Default","url":"https://fixture.invalid/live.m3u"}]}'};break;case 'device.brightness':d={value:.17};break;''',1).replace(')),2);',")),m==='net.request'?500:2);")
html=(R/'ui/index.html').read_text().replace('<link rel="stylesheet" href="app.css">','<style>'+ (R/'ui/app.css').read_text()+'</style>')
html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+ (R/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html).replace('<script>\n(function waitBridge',mock+'<script>\n(function waitBridge')
GIF=base64.b64decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for platform,width in [('windows',1200),('android',390)]:
  pg=b.new_page(viewport={'width':width,'height':800},color_scheme='light');pg.set_default_timeout(7000);errors=[];seen=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   if '/p?' in r.request.url and 'img=1' in r.request.url:seen.append(r.request.url);r.fulfill(status=200,content_type='image/gif',headers={'Access-Control-Allow-Origin':'*'},body=GIF)
   else:r.abort()
  pg.route('http**/*',route);pg.set_content(html.replace('<head>','<head><script>window.testPlatform='+json.dumps(platform)+';window.noticeCache={}</script>',1),wait_until='domcontentloaded');pg.wait_for_function('App.ready')
  assert pg.evaluate('document.body.classList.contains("light")');pg.emulate_media(color_scheme='dark');pg.wait_for_function('!document.body.classList.contains("light")');pg.emulate_media(color_scheme='light');pg.wait_for_function('document.body.classList.contains("light")');print('PASS',platform,'default system appearance follows OS changes',flush=True)
  pg.evaluate('Router.push("liveSources")');pg.wait_for_selector('.live-manage-skeleton');assert pg.locator('.live-manage-skeleton').count()==6;assert pg.locator('.live-manage-list .sk-cover').count()==0;pg.wait_for_selector('.live-manage-row:not(.live-manage-skeleton) small');row=pg.locator('.live-manage-row').filter(has_text='Long source');assert row.locator('small').evaluate('e=>e.scrollWidth>e.clientWidth&&getComputedStyle(e).whiteSpace==="nowrap"&&getComputedStyle(e).textOverflow==="ellipsis"');print('PASS',platform,'row skeleton and long URL ellipsis',flush=True)
  def show(url):
   pg.evaluate('(u)=>{void RemoteApp.showNotice({enable:true,content:"【"+u+"**50dp】"});}',url);pg.wait_for_function('document.querySelector(".remote-image img")?.naturalWidth===1')
  a='https://fixture.invalid/a.gif';c='https://fixture.invalid/b.gif';show(a);pg.wait_for_function('window.noticeCache[0]?.url.endsWith("a.gif")');pg.get_by_role('button',name='我知道了',exact=True).click();n=len(seen);show(a);assert len(seen)==n;assert pg.locator('.remote-image img').evaluate('e=>e.src.startsWith("data:image/png;base64,")');pg.get_by_role('button',name='我知道了',exact=True).click();show(c);pg.wait_for_function('window.noticeCache[0]?.url.endsWith("b.gif")');assert len(seen)>n;pg.get_by_role('button',name='我知道了',exact=True).click();print('PASS',platform,'announcement same URL bypasses network; new URL replaces PNG',flush=True)
  pg.evaluate('Player.open({source:"fixture",drama:{id:"fixture:1",title:"Fixture"},chapters:[{id:"c1",title:"1"}],index:0,liveMedia:{url:"https://fixture.invalid/live.m3u8",hls:true}})');pg.wait_for_function('Player.st?.mediaKind==="live"');assert not pg.locator('#c-speed').is_visible() and not pg.locator('#c-dm').is_visible();pg.locator('#p-more').click(force=True);assert pg.get_by_role('tab',name='弹幕',exact=True).count()==0;pg.get_by_role('tab',name='播放',exact=True).click();assert pg.locator('.ps-label').filter(has_text=re.compile('^倍速$')).count()==0;pg.evaluate('closeTopOverlay()');pg.evaluate('Player.st.toggleFS()');pg.wait_for_function('document.body.classList.contains("fullscreen-player")')
  for t in pg.evaluate('APPEARANCES.map(a=>a.id)'):
   pg.evaluate('(t)=>{Settings.data.appearance=t;applyTheme()}',t);assert pg.locator('.video-wrap').evaluate('e=>getComputedStyle(e).backgroundColor===(document.body.classList.contains("native-video")?"rgba(0, 0, 0, 0)":"rgb(0, 0, 0)")'),(platform,t)
  print('PASS',platform,'live controls removed; all 15 fullscreen themes black or native transparent',flush=True)
  if platform=='android':
   pg.evaluate('window.__emit("appPaused","{}");window.__emit("appResumed","{}");');pg.wait_for_function('requests.filter(x=>x[0]==="device.brightness"&&x[1].value===-1).length>=2');assert not pg.evaluate('requests.some(x=>x[0]==="device.brightness"&&x[1].value>=0)');pg.evaluate('Player.destroy()');pg.wait_for_function('requests.some(x=>x[0]==="device.brightness"&&x[1].reset===true)');print('PASS Android pause/resume only queries brightness; destroy resets override',flush=True)
  assert not errors,errors;pg.close()
 b.close()
