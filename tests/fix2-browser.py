"""Local synthetic image, UI and bridge regression; no external source access."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse, parse_qs
import base64
R=Path(__file__).resolve().parents[1]
GIF=base64.b64decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for platform,w in [('windows',1200),('android',390)]:
  pg=b.new_page(viewport={'width':w,'height':800});pg.set_default_timeout(5000);errors=[];pg.on('pageerror',lambda e:errors.append(str(e)));requests=[]
  def route(r):
   p=parse_qs(urlparse(r.request.url).query)
   if 'u' in p:
    v=p['u'][0];url=base64.urlsafe_b64decode(v+'='*((-len(v))%4)).decode();requests.append(url)
    # Exercise the original path first on Windows, then fallback on failure. On Android direct succeeds.
    if '7788' in url:r.fulfill(status=502,body='relay unavailable')
    else:r.fulfill(status=200,content_type='image/gif',body=GIF)
   elif '/kernel/' in r.request.url:r.fulfill(status=200,content_type='application/javascript',body='window.dashjs={MediaPlayer:function(){}};')
   else:r.abort()
  pg.route('http://127.0.0.1:33333/**',route)
  pg.set_content('<div id="app"><nav id="sidebar" class="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar" class="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
  pg.add_style_tag(path=str(R/'ui/app.css'))
  for f in ['core.js','pages.js']:pg.add_script_tag(path=str(R/'ui'/f))
  pg.evaluate('''platform=>{App.ready=true;App.platform=platform;App.proxyBase='http://127.0.0.1:33333';App.info={proxyToken:'test'};document.body.className='platform-'+platform;Settings.data={};window.calls=[];window.installing=false;window.installed=false;window.call=(m,p={})=>{calls.push([m,p]);switch(m){case 'kernels.list':return Promise.resolve([{id:'dash',name:'dash.js',installed:installed}]);case 'kernels.status':return Promise.resolve(installing?{id:'dash',phase:'downloading',bytes:5242880,total:10485760,speed:2097152,busy:true}:installed?{id:'dash',phase:'done',bytes:10485760,total:10485760,busy:false}:{phase:'idle',busy:false});case 'kernels.install':installing=true;return new Promise(r=>setTimeout(()=>{installing=false;installed=true;r({installed:true});},1800));case 'kernels.url':return Promise.resolve(App.proxyBase+'/kernel/test/dash.js');case 'history.list':return Promise.resolve([{source:'fixture',sourceId:'1',dramaId:'fixture:1',title:'Example film'}]);case 'fav.list':return Promise.resolve([]);default:return Promise.resolve(true);}};window.relay='http://127.0.0.1:7788/img?u='+encodeURIComponent('https://example.invalid/poster.jpg')+'&r='+encodeURIComponent('https://example.invalid/');document.querySelector('#page').innerHTML=coverImg(relay,'','Test');}''',platform)
  pg.wait_for_function('document.querySelector("#page img").naturalWidth===1');assert requests and ('7788' in requests[0])==(platform=='windows'),requests;assert requests[-1]=='https://example.invalid/poster.jpg';print('PASS',platform,'real image element loaded via synthetic proxy; correct route order and fallback',flush=True)
  pg.evaluate('Pages.playback(document.querySelector("#page"))');pg.get_by_text('默认片头',exact=True).locator('xpath=../..').locator('input').fill('35');pg.wait_for_function('skipSettingValue("fixture",{id:"fixture:1"},"intro")===35');pg.get_by_text('管理单部影视片头片尾',exact=True).click();pg.get_by_text('Example film',exact=True).click();pg.locator('.skip-manage-card input').first.fill('0');assert pg.evaluate('skipSettingValue("fixture",{id:"fixture:1"},"intro")')==0;pg.get_by_text('恢复此影视默认值').click();assert pg.evaluate('skipSettingValue("fixture",{id:"fixture:1"},"intro")')==35;pg.evaluate('closeTopOverlay()');print('PASS',platform,'global intro, title override zero, restore inherited value',flush=True)
  if platform=='windows':
   pg.get_by_role('tab',name='解码',exact=True).click();pg.get_by_text('下载并启用',exact=True).click();pg.get_by_text('确定',exact=True).click();pg.wait_for_function('document.querySelector(".kernel-percent").textContent==="50%"');assert '2.00 MB/s' in pg.locator('.kernel-download-detail').inner_text();pg.wait_for_function('Settings.data.windowsKernel==="dash"');pg.get_by_text('恢复原 WebView 播放器及默认解码',exact=True).click();pg.wait_for_function('Settings.data.windowsKernel==="default"');print('PASS Windows progress, bytes, speed, activation and default restore (mock bridge)',flush=True)
  assert not errors,errors;pg.close()
 b.close()
