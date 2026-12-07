"""Offline Chromium regression for playback settings, export, poster and collection back."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import tempfile,subprocess
base=Path(__file__).resolve().parents[1]/'ui'
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as p:
 clip=Path(tmp)/'fixture.webm'
 subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:r=30','-t','12','-c:v','libvpx','-an',str(clip)],check=True)
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
 for desktop in (False,True):
  page=b.new_page(viewport={'width':1200 if desktop else 390,'height':720 if desktop else 844},has_touch=not desktop,is_mobile=not desktop);page.set_default_timeout(5000)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.route('https://fixture.invalid/**',lambda r:r.fulfill(status=200,content_type='video/webm',headers={'Access-Control-Allow-Origin':'*'},body=clip.read_bytes()))
  page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"><nav id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
  page.add_style_tag(path=str(base/'app.css'))
  for f in ['core.js','player.js','pages.js','category.js','anime4k.js']:page.add_script_tag(path=str(base/f))
  page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';Settings.data={danmakuOn:false,playerEngine:'web'};window.calls=[];window.tasks=Array.from({length:45},(_,i)=>({id:'cache'+i,status:'completed',source:'fixture',drama:{id:'movie'+i,title:'测试合集 '+i},chapter:{id:'ep'+i,title:'第 1 集'},bytes:1000}));window.mods=[{id:'a',name:'A',adult:false,enabled:true},{id:'b',name:'B',adult:true,enabled:true},{id:'c',name:'C',enabled:true}];window.call=(m,v)=>{calls.push([m,v]);if(m==='downloads.list')return Promise.resolve(tasks);if(m==='progress.all')return Promise.resolve({});if(m==='downloads.path')return Promise.resolve('fixture');if(m==='modules.list')return Promise.resolve(mods);if(m==='modules.checkUpdates')return Promise.resolve([]);if(m==='downloads.play'||m==='source.resolve')return Promise.resolve({url:'https://fixture.invalid/test.webm',hls:false});if(m==='progress.get')return Promise.resolve(null);if(m==='danmaku.fetch')return Promise.resolve([]);return Promise.resolve({});};Router.reset('downloads');}''',desktop)
  page.locator('#completed').click();row=page.locator('.cache-group').nth(43);row.scroll_into_view_if_needed();page.wait_for_timeout(150)
  before=row.evaluate('e=>({offset:e.getBoundingClientRect().top-e.closest(".page").getBoundingClientRect().top,scroll:e.closest(".page").scrollTop})');assert before['scroll']>0
  row.click();page.locator('.cache-offline-item').wait_for();assert page.locator('#page').evaluate('e=>e.scrollTop')==0
  page.locator('#back').click();page.wait_for_timeout(650);after=row.evaluate('e=>({offset:e.getBoundingClientRect().top-e.closest(".page").getBoundingClientRect().top,scroll:e.closest(".page").scrollTop})');assert abs(before['offset']-after['offset'])<5,(before,after)
  row.click();page.locator('.cache-offline-item').click();page.wait_for_function('Player.st && Player.st.mediaReady');assert page.locator('#pv').evaluate('e=>getComputedStyle(e).filter')=='none';assert page.locator('#pv').evaluate('e=>getComputedStyle(e).transform')=='none'
  for engine in ('web','exo'):
   page.evaluate('''engine=>{Settings.data.playerEngine=engine;document.getElementById('p-more').click()}''',engine)
   sh=page.locator('.sheet.open.player-settings-v8');sh.wait_for()
   for name in ('操作','播放','解码','画质','音效','弹幕'):
    sh.get_by_role('tab',name=name,exact=True).click();page.wait_for_timeout(50)
    n=sh.locator('.ps-label',has_text='画质增强 · Anime4K').filter(visible=True).count()
    assert n==(1 if name=='画质' and (desktop or engine=='web') else 0),(engine,name,n)
   sh.locator('.dm-effect-trigger').click();panel=page.locator('.sheet.open').filter(has=page.locator('.dm-effect-settings'));panel.wait_for();assert panel.locator('[data-effect]').count()==10;assert not panel.evaluate('e=>e.classList.contains("app-anchor-menu")||e.classList.contains("player-anchor-v12")');panel.locator('[data-a=close]').click();sh.locator('[data-a=close]').click();page.wait_for_timeout(250)
  page.evaluate('Player.destroy();Router.reset("settings");Router.push("sources")');page.locator('.store-item').first.wait_for()
  page.get_by_role('button',name='批量管理视频源').click();page.get_by_role('button',name='全选',exact=True).click();page.get_by_role('button',name='导出所选 ZIP (3)',exact=True).click();assert page.evaluate('calls.filter(c=>c[0]==="device.exportModules").at(-1)[1].ids')==['a','b','c']
  result=page.evaluate('''async()=>{let c=document.createElement('canvas');c.width=12;c.height=12;c.getContext('2d').fillRect(0,0,12,12);let img=new Image();img.src=c.toDataURL();await img.decode();await saveDisplayedPoster(img,{title:'未分级测试封面'});return calls.filter(c=>c[0]==='device.savePoster').at(-1)[1].png.length>20;}''');assert result
  assert not errors,errors
  print(('Windows' if desktop else 'Android')+': PASS collection return, neutral video filter/transform, settings tabs, unanchored animation modal, all-source export payload, unrated image save payload',flush=True);page.close()
 b.close()
