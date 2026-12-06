"""Offline Chromium test: synthetic non-adult media and source records only."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright
BASE=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
 for desktop in ((True,) if "--desktop" in sys.argv else (False,) if "--android" in sys.argv else (False,True)):
  page=b.new_page(viewport={'width':1200 if desktop else 390,'height':680 if desktop else 844},has_touch=not desktop,is_mobile=not desktop)
  page.set_default_timeout(5000)
  page.route('**/*',lambda r:r.abort())
  page.set_content('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="app"><nav id="sidebar" class="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar" class="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div></body></html>')
  page.add_style_tag(path=str(BASE/'app.css'))
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  for f in ['core.js','pages.js','category.js']:page.add_script_tag(path=str(BASE/f))
  page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';window.call=(m,v)=>{if(m==='category.list'){window.listCalls=(window.listCalls||0)+1;return Promise.resolve({items:Array.from({length:72},(_,i)=>({id:v.type+i,title:'测试影片 '+i,rate:['5.0125','6.327500000000001','5.906666666666666','0','8.99',null,'无评分'][i%7]})),hasMore:false})}if(m==='category.filters')return Promise.resolve({countries:['中国大陆','美国','日本'],styles:['动作'],years:['2026']});if(m==='history.list'||m==='fav.list')return Promise.resolve(Array.from({length:60},(_,i)=>({dramaId:'t'+i,title:'普通影片 '+i,source:'fixture',updatedAt:Date.now(),addedAt:Date.now(),duration:100,position:10})));if(m==='modules.list')return Promise.resolve(Array.from({length:40},(_,i)=>({id:'fixture'+i,name:'测试来源 '+i,enabled:true})));if(m==='index.list')return Promise.resolve([]);return Promise.resolve([]);};Pages.home=r=>{r.innerHTML='<div>首页测试</div>'};Router.reset('home');}''',desktop)
  nav=lambda x: page.locator(('#sidebar' if desktop else '#tabbar')+' [data-nav='+x+']').click()
  nav('category');page.wait_for_timeout(350)
  assert page.locator('.category-filter-controls.horizontal').count()==0
  assert page.locator('.category-expand:visible').count()>0
  assert page.locator('.category-card .card-badge').all_text_contents()[:5]==['5','6','5','0','8']
  assert page.locator('.category-card').nth(5).locator('.card-badge').count()==0
  assert page.locator('.category-card').nth(6).locator('.card-badge').count()==0
  nav('settings');setting=page.locator('.set-item').filter(has_text='横向列表显示');assert setting.locator('.switch.on').count()==0;setting.locator('.switch').click();nav('category');page.wait_for_timeout(350)
  assert page.locator('.category-filter-controls.horizontal').count()>0
  assert page.locator('.category-expand:visible').count()==0
  chips=page.locator('.category-inline .category-filter-row .chips').first
  assert chips.evaluate('(e)=>e.scrollWidth>e.clientWidth')
  if desktop:
   row=page.locator('.category-inline .category-filter-row').first
   for appearance in ('classic','studio','glass','bloom','mono'):
    page.evaluate('(a)=>{Settings.data.appearance=a;applyTheme()}',appearance)
    page.wait_for_timeout(60)
    chips.evaluate('(e)=>e.scrollLeft=0'); row.locator('strong').hover();page.mouse.wheel(0,320);page.wait_for_timeout(100);assert chips.evaluate('(e)=>e.scrollLeft')>0,appearance
    chips.hover();page.mouse.wheel(0,-1200);page.wait_for_timeout(100);assert chips.evaluate('(e)=>e.scrollLeft')==0,appearance
    chips.hover();page.mouse.wheel(180,0);page.wait_for_timeout(100);assert chips.evaluate('(e)=>e.scrollLeft')>0,appearance
   page.evaluate('Settings.data.appearance="studio";applyTheme()')
  else:
   chips.evaluate('(e)=>e.scrollLeft=180');page.wait_for_timeout(100);assert chips.evaluate('(e)=>e.scrollLeft')>0
  page.locator('.category-type-tabs .tab').nth(1).click();page.wait_for_timeout(350)
  page.evaluate('document.getElementById("page").scrollTop=750');page.wait_for_timeout(100)
  y=page.locator('#page').evaluate('(e)=>e.scrollTop'); assert y>0
  calls=page.evaluate('listCalls');nav('home');nav('category');page.wait_for_timeout(400)
  assert page.locator('.category-type-tabs .active').inner_text()=='电视剧'
  assert abs(page.locator('#page').evaluate('(e)=>e.scrollTop')-y)<3
  assert page.evaluate('listCalls')==calls
  # The actual settings switch changes both inline and popup modes without resetting the category tab.
  nav('settings');setting=page.locator('.set-item').filter(has_text='横向列表显示');assert setting.locator('.switch.on').count()==1;setting.locator('.switch').click();nav('category');page.wait_for_timeout(350)
  assert page.locator('.category-filter-controls.horizontal').count()==0
  assert page.locator('.category-type-tabs .active').inner_text()=='电视剧'
  page.locator('#category-popup').click();page.wait_for_timeout(350);assert page.locator('.sheet.open .category-expand:visible').count()>0
  page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(300)
  nav('settings');page.locator('.set-item').filter(has_text='横向列表显示').locator('.switch').click();nav('category');page.wait_for_timeout(350)
  page.locator('#category-popup').click();page.wait_for_timeout(350);assert page.locator('.sheet.open .category-filter-controls.horizontal').count()>0
  if desktop:
   popupchips=page.locator('.sheet.open .category-filter-row .chips').filter(has=page.locator('.chip',has_text='剧情')).first
   assert popupchips.evaluate('(e)=>e.scrollWidth>e.clientWidth')
   popupchips.hover();page.mouse.wheel(0,300);page.wait_for_timeout(150);assert popupchips.evaluate('(e)=>e.scrollLeft')>0
   popupchips.hover();page.mouse.wheel(0,-3000);page.wait_for_timeout(150);assert popupchips.evaluate('(e)=>e.scrollLeft')==0
  page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(300)
  if desktop:
   for kind in ('history','favorites'):
    nav(kind);page.wait_for_timeout(250);page.locator('#page').evaluate('(e)=>e.scrollTop=630');page.wait_for_timeout(100);nav('home');nav(kind);page.wait_for_timeout(300);assert abs(page.locator('#page').evaluate('(e)=>e.scrollTop')-630)<3,kind
  else:
   nav('library');page.wait_for_timeout(350)
   active=page.locator('.library-merged-content[aria-hidden=false]');active.evaluate('(e)=>e.scrollTop=640');page.locator('.library-merged-tabs [data-t=favorites]').click();page.wait_for_timeout(350);active.evaluate('(e)=>e.scrollTop=960');page.wait_for_timeout(100);nav('home');nav('library');page.wait_for_timeout(350)
   assert page.locator('.library-merged-tabs .active').inner_text()=='收藏'
   assert abs(active.evaluate('(e)=>e.scrollTop')-960)<3
   page.locator('.library-merged-tabs [data-t=history]').click();page.wait_for_timeout(350);assert abs(active.evaluate('(e)=>e.scrollTop')-640)<3
  nav('settings');page.locator('.set-item').filter(has_text='安装、更新、编辑、排序视频源').click();page.wait_for_timeout(350)
  fab=page.locator('.source-add-fab');assert fab.is_visible();rect=fab.bounding_box()
  page.locator('#page').evaluate('(e)=>e.scrollTop=600');page.wait_for_timeout(100);assert fab.evaluate('(e)=>e.classList.contains("is-scrolling")');page.wait_for_timeout(450);assert fab.is_visible();rect2=fab.bounding_box();assert abs(rect['y']-rect2['y'])<2
  fab.click();page.wait_for_timeout(350);assert page.locator('.sheet.open').inner_text().startswith('添加视频源')
  assert not errors,errors
  print(('Windows' if desktop else 'Android')+': PASS category state, settings toggle, filter rows, library state, FAB and offline add dialog')
  page.close()
 b.close()
