"""Offline regression: synthetic comments, ordinary age-rated poster, delayed cache response; no network."""
from pathlib import Path
import base64, io
from PIL import Image
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
 for desktop in (False,True):
  page=b.new_page(viewport={'width':1200 if desktop else 390,'height':680 if desktop else 844},has_touch=not desktop,is_mobile=not desktop)
  page.set_default_timeout(4000);page.route('**/*',lambda r:r.abort())
  page.set_content('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="app"><nav id="sidebar" class="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar" class="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div></body></html>')
  page.add_style_tag(path=str(base/'app.css'));errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  for f in ['core.js','player.js','pages.js','category.js']:page.add_script_tag(path=str(base/f))
  page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';window.calls=[];window.delay=0;window.progress={};window.tasks=Array.from({length:100},(_,i)=>({id:'cache'+i,status:'completed',source:'fixture',drama:{id:'movie',title:'测试电影'},chapter:{id:'ep'+i,title:'第 '+(i+1)+' 集',currentEpisode:i+1},bytes:100000}));window.call=(m,v)=>{calls.push([m,v]);if(m==='downloads.list')return new Promise(resolve=>setTimeout(()=>resolve(tasks),delay));if(m==='progress.all')return Promise.resolve(progress);if(m==='downloads.path')return Promise.resolve('fixture');return Promise.resolve(true);};Pages.player=r=>{r.innerHTML='<div class="player-page">模拟播放</div>';};Router.reset('settings');}''',desktop)
  # Test the same mounted engine, change slider with a paused clock and check output pixel extent.
  page.evaluate('''()=>{Settings.data={danmakuArea:100,danmakuFont:18,danmakuWeight:600,danmakuStroke:false,danmakuColor:true,danmakuTop:true,danmakuBottom:true};window.cv=document.createElement('canvas');window.clock={currentTime:1,paused:true};window.dm=DanmakuEngine(cv,clock);dm.resize(320,240,1);dm.setItems([{t:0,text:'TOP',mode:5,color:16711680},{t:0,text:'BOTTOM',mode:4,color:'#0000ff'},...Array.from({length:400},(_,i)=>({t:65+i,text:'测试弹幕 '+i+' '+('单行内容'.repeat(30)),mode:1,color:16777215}))]);dm.start();window.panel=danmakuPlayerPanel(dm,()=>dm.updateOpts());document.getElementById('page').replaceChildren(panel.root);window.extent=()=>{let d=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data,max=-1,blue=0;for(let i=0;i<d.length;i+=4)if(d[i+3]){max=Math.max(max,Math.floor(i/4/cv.width));if(d[i+2]>150&&d[i]<80)blue++;}return {max,blue};};}''')
  page.wait_for_timeout(300);first=page.evaluate('extent()');assert first['max']>190 and first['blue']>0,first
  slider=page.locator('.dm-slider').filter(has_text='显示区域').locator('input');slider.evaluate('e=>{e.value=.25;e.dispatchEvent(new Event("input"));e.dispatchEvent(new Event("change"));}')
  page.wait_for_timeout(300);second=page.evaluate('extent()');assert 24<second['max']<60 and second['blue']>0,second;assert page.locator('.dm-area-band').inner_text()=='25%'
  slider.evaluate('e=>{e.value=.75;e.dispatchEvent(new Event("input"));e.dispatchEvent(new Event("change"));}');page.wait_for_timeout(300);third=page.evaluate('extent()');assert 130<third['max']<180,third
  page.locator('.dm-subtabs button').nth(1).click();assert page.locator('.dm-list-row').count()==150;assert '402' in page.locator('.dm-list-summary').inner_text();page.locator('.dm-list-more').click();page.locator('.dm-list-more').click();assert page.locator('.dm-list-row').count()==402
  page.locator('.dm-list-panel input').fill('01:05');page.wait_for_timeout(150);assert page.locator('.dm-list-row').count()==1;assert page.locator('.dm-list-row time').inner_text()=='01:05';assert page.locator('.dm-list-text').evaluate('e=>getComputedStyle(e).textOverflow')=='ellipsis';assert page.locator('.dm-list-text').evaluate('e=>getComputedStyle(e).whiteSpace')=='nowrap'
  page.locator('.dm-list-panel input').fill('BOTTOM');page.wait_for_timeout(150);assert page.locator('.dm-list-row').count()==1;assert page.locator('.dm-list-text').inner_text()=='BOTTOM'
  # Save a PNG from a previously decoded ordinary synthetic poster; inspect the actual bridge bytes.
  page.evaluate('''()=>{dm.stop();var c=document.createElement('canvas');c.width=20;c.height=30;var x=c.getContext('2d');x.fillStyle='#2377cc';x.fillRect(0,0,20,30);window.fixture={title:'普通测试电影',ageRating:'PG',cover:c.toDataURL()};var card=dramaCard(fixture,'fixture');document.getElementById('page').replaceChildren(card);card.style.width='110px';}''')
  page.wait_for_timeout(200);cover=page.locator('.card-cover');assert cover.locator('img').evaluate('e=>e.complete&&e.naturalWidth===20')
  if desktop:cover.click(button='right')
  else:
   cover.dispatch_event('pointerdown',{'pointerType':'touch','button':0,'pointerId':1,'clientX':10,'clientY':20});page.wait_for_timeout(600);cover.dispatch_event('pointerup',{'pointerType':'touch','button':0,'pointerId':1})
  page.wait_for_timeout(350);assert page.locator('.sheet.open.app-anchor-menu').count()==1
  page.locator('.sheet.open button',has_text='保存图片').click();page.wait_for_timeout(200)
  png=page.evaluate('calls.filter(x=>x[0]==="device.savePoster").at(-1)[1].png');im=Image.open(io.BytesIO(base64.b64decode(png)));assert im.size==(20,30) and im.getpixel((5,5))[:3]==(35,119,204)
  page.evaluate('posterMenu(document.querySelector(".card-cover"),fixture)');page.wait_for_timeout(350);page.locator('.sheet.open button',has_text='复制名称').click();assert page.evaluate('calls.filter(x=>x[0]==="device.copy").at(-1)[1].text')=='普通测试电影'
  page.evaluate('''()=>{var title=el('<div>测试详情</div>');document.getElementById('page').replaceChildren(title);bindTitleCopy(title,'测试详情');title.click();}''');assert page.evaluate('calls.filter(x=>x[0]==="device.copy").at(-1)[1].text')=='测试详情'
  assert page.evaluate('saveDisplayedPoster(document.createElement("div"),{title:"未知分级"}).then(()=>false,()=>true)')
  # Re-enter after a delayed refresh and a changed viewport size; restore the same item/offset.
  page.wait_for_timeout(400);page.evaluate('Router.push("downloads")');page.wait_for_timeout(250);page.locator('#completed').click();page.locator('.cache-group').first.click();page.wait_for_timeout(150)
  row=page.locator('[data-cache-id=cache55]');row.scroll_into_view_if_needed();page.wait_for_timeout(150)
  before=row.evaluate('e=>e.getBoundingClientRect().top-document.getElementById("page").getBoundingClientRect().top');row.click();page.wait_for_timeout(100)
  page.evaluate('''()=>{delay=850;progress[episodeProgressKey("fixture",tasks[55].drama,tasks[55].chapter,tasks[55].id)]={position:10,duration:100};Router.back();}''');page.wait_for_timeout(200)
  page.set_viewport_size({'width':1210 if desktop else 410,'height':700 if desktop else 860});page.wait_for_timeout(1250)
  after=row.evaluate('e=>e.getBoundingClientRect().top-document.getElementById("page").getBoundingClientRect().top');assert abs(before-after)<5,(before,after)
  assert not errors,errors
  print(('Windows' if desktop else 'Android')+': PASS live canvas area at 100/25/75%, 402 comments, text/time search, ellipsis, anchored menu, real PNG payload, name copy, delayed download refresh',flush=True);page.close()
 b.close()
