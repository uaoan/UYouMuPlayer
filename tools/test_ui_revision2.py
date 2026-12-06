from playwright.sync_api import sync_playwright
from pathlib import Path
base=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
 page=b.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
 page.route('**/*',lambda r:r.abort())
 page.set_content('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body class="platform-android"><div id="page" class="page"></div><div id="overlay-root"></div><div id="toast-root"></div></body></html>')
 page.add_style_tag(path=str(base/'app.css'))
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 for f in ['core.js','pages.js','category.js']:page.add_script_tag(path=str(base/f))
 page.evaluate('''() => {App.platform='android';Settings.set=()=>{};Settings.get=(k,d)=>k==="categoryHorizontalFilters"?false:d;window.call=(m,p)=>Promise.resolve(m==='category.list'?{items:Array.from({length:24},(_,i)=>({id:String(i),title:'普通电影 '+i,subtitle:'测试简介',rate:'8.0'})),hasMore:false}:m==='history.list'||m==='fav.list'?Array.from({length:35},(_,i)=>({dramaId:'t'+i,title:'测试影片 '+i,source:'fixture',updatedAt:Date.now(),addedAt:Date.now(),duration:100,position:10})):m==='modules.list'?Array.from({length:8},(_,i)=>({id:'fixture'+i,name:'测试来源 '+i,enabled:true})):m==='source.search'?{items:Array.from({length:9},(_,i)=>({id:String(i),title:'普通影片标题很长需要显示省略号 '+i})),hasMore:false}:[]);Router.push=(p,v)=>window.lastNav={p,v};}''')
 page.evaluate('Pages.category(document.getElementById("page"))');page.wait_for_timeout(300)
 print('category hidden chips',page.locator('.category-filter-row .chip[hidden]').count())
 assert page.locator('.category-filter-row .chip[hidden]').count()>0
 button=page.locator('.category-expand:visible').first;row=button.locator('..');button.click();assert row.locator('.chip[hidden]').count()==0;button.click();assert row.locator('.chip[hidden]').count()>0
 card=page.locator('.category-card').first;card.click(button='right');page.wait_for_timeout(350);assert page.locator('.sheet.open .category-detail-v2').count()==1
 page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(1050);card.click();assert page.evaluate('lastNav.v.scope')=='all'
 print('PASS category filters + anchored right click + navigation')
 page.evaluate('''() => {let old=document.getElementById('page'),r=document.createElement('div');r.id='page';r.className='page';old.replaceWith(r);Pages.library(r);}''');page.wait_for_timeout(250)
 assert page.locator('.library-merged-content').count()==2
 page.evaluate('document.querySelector(".library-merged-content[aria-hidden=false]").scrollTop=400');page.wait_for_timeout(100)
 print('library scroll',page.locator('.library-merged-content[aria-hidden=false]').evaluate('(x)=>({scroll:x.scrollTop,top:x.getBoundingClientRect().top,titleBottom:x.querySelector(".topbar").getBoundingClientRect().bottom})'))
 page.locator('.library-merged-tabs [data-t=favorites]').click();page.wait_for_timeout(400);assert page.locator('.library-merged-content[aria-hidden=false] .topbar-title').inner_text()=='我的收藏'
 page.locator('.library-merged-tabs [data-t=history]').click();page.wait_for_timeout(350);assert page.locator('.library-merged-content[aria-hidden=false]').evaluate('(x)=>x.scrollTop')>0
 # Dispatch a real touch gesture through Chromium's input protocol.
 session=page.context.new_cdp_session(page)
 for kind,x in [('touchStart',320),('touchMove',260),('touchMove',180),('touchMove',80),('touchEnd',0)]:
  session.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[] if kind=='touchEnd' else [{'x':x,'y':400}]});page.wait_for_timeout(45)
 page.wait_for_timeout(350)
 assert page.locator('.library-merged-content[aria-hidden=false] .topbar-title').inner_text()=='我的收藏'
 print('PASS library panel selection, touch swipe and retained scroll')
 page.evaluate('''() => {let old=document.getElementById('page'),r=document.createElement('div');r.id='page';r.className='page';old.replaceWith(r);Pages.sources(r);}''');page.wait_for_timeout(200)
 page.locator('#add').click();page.wait_for_timeout(350);assert page.locator('.sheet.open .app-menu-option').count()==2;print('PASS mobile source action menu')
 page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
 page.evaluate('''() => {let old=document.getElementById('page'),r=document.createElement('div');r.id='page';r.className='page';old.replaceWith(r);Pages.search(r,{query:'普通影片',scope:'all'});}''');page.wait_for_timeout(450)
 assert page.locator('.search-result-pane[aria-hidden=false] .search-group').count()==8
 page.locator('#scope-0').click();page.wait_for_timeout(350);assert page.locator('.sheet.open .app-menu-option.chosen').count()==1
 page.locator('.sheet.open .app-menu-option').nth(5).click();page.wait_for_timeout(800);page.locator('#scope-0').click();page.wait_for_timeout(350);assert '5' in page.locator('.sheet.open .app-menu-option.chosen').inner_text()
 page.locator('.sheet.open [data-a=close]').click();page.wait_for_timeout(350)
 page.evaluate('''() => {let p=document.querySelector('.search-result-pane[aria-hidden=false]');p.dispatchEvent(new WheelEvent('wheel',{deltaY:1}));p.scrollTop=0;}''');page.wait_for_timeout(100)
 page.locator('#scope-0').click();page.wait_for_timeout(350);assert '0' in page.locator('.sheet.open .app-menu-option.chosen').inner_text()
 print('PASS search menu highlight after click and manual scroll')
 for theme in ['','appearance-studio','appearance-glass','appearance-bloom','appearance-mono']:
  page.evaluate('(t)=>document.body.className="platform-android "+t',theme);assert page.locator('.search-result-pane[aria-hidden=false] .card-title').first.evaluate('(e)=>getComputedStyle(e).whiteSpace')=='nowrap'
 print('PASS all theme search title CSS')
 print('page errors',errors)
 assert not errors
 b.close()
