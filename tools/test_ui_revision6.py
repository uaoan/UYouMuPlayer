"""Offline only: synthetic media, no live source rules or network calls."""
from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
 for desktop in (False,True):
  page=b.new_page(viewport={'width':1200 if desktop else 390,'height':680 if desktop else 844},has_touch=not desktop,is_mobile=not desktop)
  page.set_default_timeout(4000);page.route('**/*',lambda r:r.abort())
  page.set_content('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="app"><nav id="sidebar" class="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar" class="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div></body></html>')
  page.add_style_tag(path=str(base/'app.css'))
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  for f in ['core.js','player.js','pages.js']:page.add_script_tag(path=str(base/f))
  page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';window.writes=[];window.progress={};window.tasks=Array.from({length:90},(_,i)=>({id:'cache'+i,status:'completed',source:'fixture',drama:{id:'movie',title:'测试电影'},chapter:{id:'ep'+i,title:'第 '+(i+1)+' 集',currentEpisode:i+1},bytes:100000}));window.call=(m,v)=>{if(m==='downloads.list')return Promise.resolve(tasks);if(m==='progress.all')return Promise.resolve(progress);if(m==='downloads.path')return Promise.resolve('fixture');if(m==='settings.set')writes.push(v);if(m==='device.exit')writes.push(m);return Promise.resolve({});};Pages.player=r=>{r.textContent='模拟播放';};Router.reset('settings');Router.push('danmakuSettings');}''',desktop)
  assert page.locator('.dm-type.active').all_text_contents()==['滚动弹幕','顶部弹幕']
  assert page.locator('text=弹弹play 匹配').count()==0
  page.locator('.dm-type',has_text='底部弹幕').click();assert page.locator('.dm-type.active').count()==3
  slider=page.locator('.dm-slider').filter(has_text='字体粗细').locator('input')
  page.evaluate('writes=[]');slider.evaluate('e=>{for(let i=100;i<=900;i+=100){e.value=i;e.dispatchEvent(new Event("input"));}}');assert page.evaluate('writes.length')==0
  slider.dispatch_event('change');assert page.evaluate('writes.length')==1
  # Measure rendered pixels instead of checking only state.
  page.evaluate('''()=>{Settings.data={danmakuArea:.25,danmakuFont:18,danmakuWeight:600,danmakuStroke:false,danmakuColor:true,danmakuTop:true,danmakuBottom:true};window.cv=document.createElement('canvas');window.clock={currentTime:1,paused:true};window.dm=DanmakuEngine(cv,clock);dm.resize(320,240,2);dm.setItems([{t:0,text:'RED',mode:5,color:16711680},{t:.5,text:'BLUE',mode:4,color:'#0000ff'},{t:0,text:'GREEN',mode:1,color:'65280'}]);dm.start();window.pixels=()=>{let d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data,c={red:0,blue:0,green:0,white:0,outside:0};for(let i=0;i<d.length;i+=4){if(!d[i+3])continue;let y=Math.floor(i/4/cv.width);if(y>=cv.height*Settings.data.danmakuArea)c.outside++;if(d[i]>160&&d[i+1]<80&&d[i+2]<80)c.red++;if(d[i+2]>160&&d[i]<80)c.blue++;if(d[i+1]>160&&d[i]<80&&d[i+2]<80)c.green++;if(d[i]>160&&d[i+1]>160&&d[i+2]>160)c.white++;}return c;};}''')
  page.wait_for_timeout(350);counts=page.evaluate('pixels()');assert counts['red']>0 and counts['blue']>0 and counts['green']>0 and counts['outside']==0,counts
  page.evaluate('Settings.data.danmakuColor=false;dm.updateOpts()');page.wait_for_timeout(100);counts=page.evaluate('pixels()');assert counts['white']>0 and counts['red']==0 and counts['blue']==0,counts
  page.evaluate('Settings.data.danmakuTop=false;Settings.data.danmakuBottom=false;Settings.data.danmakuScroll=false;dm.updateOpts()');page.wait_for_timeout(250);assert page.evaluate('pixels().white')==0
  page.evaluate('dm.stop();Router.push("downloads")');page.wait_for_timeout(250);page.locator('#completed').click();page.locator('.cache-group').first.click();page.wait_for_timeout(200)
  page.locator('#page').evaluate('e=>e.scrollTop=2000');page.wait_for_timeout(100)
  row=page.locator('[data-cache-id=cache35]');row.scroll_into_view_if_needed();page.wait_for_timeout(100);before=row.evaluate('e=>e.getBoundingClientRect().top-document.getElementById("page").getBoundingClientRect().top');row.click();page.wait_for_timeout(100)
  page.evaluate('progress[episodeProgressKey("fixture",tasks[35].drama,tasks[35].chapter,tasks[35].id)]={position:10,duration:100};Router.back()');page.wait_for_timeout(450)
  assert page.locator('#completed.active').count()==1 and row.count()==1
  after=row.evaluate('e=>e.getBoundingClientRect().top-document.getElementById("page").getBoundingClientRect().top');assert abs(before-after)<5,(before,after)
  if desktop:
   page.evaluate('Router.reset("settings");writes=[];handleBack();handleBack()');assert page.evaluate('writes.indexOf("device.exit")')==-1
  assert not errors,errors
  print(('Windows' if desktop else 'Android')+': PASS settings, mode defaults, commit-on-change, actual canvas colors and area, download return anchor, no JS errors',flush=True);page.close()
 b.close()
