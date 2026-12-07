"""Chromium UI regressions for short-first-page pagination, grid and 10 themes.
Network responses are controlled fixtures, not live video sources."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
BASE=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for desktop,width,height in [(True,1920,1080),(False,390,844)]:
  page=b.new_page(viewport={'width':width,'height':height},is_mobile=not desktop,has_touch=not desktop,reduced_motion='reduce'); page.set_default_timeout(5000)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.route('**/*',lambda r:r.abort())
  page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"><nav id="sidebar" class="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar" class="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
  page.add_style_tag(path=str(BASE/'app.css'));page.evaluate("document.querySelector('style').id='preview-test-css'")
  for f in ['core.js','player.js','pages.js','category.js','layout-editor.js']:page.add_script_tag(path=str(BASE/f))
  page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';Settings.data={appearance:'studio'};window.calls=[];window.mode='normal';window.call=(m,v)=>{calls.push([m,v]);if(m==='modules.list')return Promise.resolve([{id:'fixture',name:'示例源',enabled:true}]);if(m==='source.categories')return Promise.resolve([{id:'film',name:'电影'}]);if(['source.catalog','category.list','source.search'].includes(m)){let n=v.page;let id=mode==='duplicate'?1:n;let items=[{id:'a'+id,title:'第'+id+'部 很长很长的测试影视标题：用来检查多行排版与简介之间的间距',subtitle:'测试简介 · 2026 · 示例资料'}];if(mode==='error'&&n===2)return Promise.reject(Error('test failure'));return Promise.resolve({items,hasMore:mode==='normal'?n<4:true});}if(m==='searchHistory.list')return Promise.resolve([]);if(m==='source.detail')return Promise.resolve({drama:{title:'示例影片'},chapters:[]});return Promise.resolve({});};applyTheme();}''',desktop)
  for route,method in [('home','source.catalog'),('category','category.list'),('search','source.search')]:
   page.evaluate('''r=>{calls=[];Router.reset(r,r==='search'?{query:'测试'}:{});}''',route)
   if desktop:
    page.wait_for_function('''m=>calls.filter(c=>c[0]===m).some(c=>c[1].page===4)''',arg=method)
    assert page.evaluate('''m=>calls.filter(c=>c[0]===m).map(c=>c[1].page)''',method)==[1,2,3,4],(route,page.evaluate('calls'))
   else:
    page.wait_for_function('''m=>calls.filter(c=>c[0]===m).length>=1''',arg=method)
   print(('Windows' if desktop else 'Android'),route,'pagination PASS',flush=True)
  if desktop:
   # Short initial viewport, then maximize it: resize must restart pagination without any scroll.
   page.set_viewport_size({'width':540,'height':300});page.evaluate('mode="normal";HomeCache.data={};calls=[];Router.reset("home")');page.wait_for_function('calls.some(c=>c[0]==="source.catalog")');page.wait_for_timeout(250)
   assert page.evaluate('calls.filter(c=>c[0]==="source.catalog").length')==1
   page.set_viewport_size({'width':1920,'height':1080});page.wait_for_function('calls.filter(c=>c[0]==="source.catalog").length===4')
   for mode in ['duplicate','error']:
    page.evaluate('''m=>{mode=m;HomeCache.data={};calls=[];Router.reset('home');}''',mode);page.wait_for_function('calls.filter(c=>c[0]==="source.catalog").length===2');page.wait_for_timeout(350);assert page.evaluate('calls.filter(c=>c[0]==="source.catalog").length')==2
   print('Windows resize, duplicate-page guard, manual retry guard PASS',flush=True)
  page.evaluate('mode="normal";HomeCache.data={};Router.reset("settings");Router.push("gridLayout")')
  for kind in ['home','category','search']:
   page.locator('[data-grid-tab='+kind+']').click()
   for label,value in [('每行列数',3),('海报宽度',150),('海报高度',130),('标题字号',16),('标题显示行数',3)]:
    n=page.get_by_role('spinbutton',name=label,exact=True);n.fill(str(value));n.press('Tab')
   actual=page.locator('.grid-settings-preview .card-grid').evaluate('''e=>{let c=e.firstElementChild,t=c.querySelector('.card-title'),p=c.querySelector('.card-cover'),m=c.querySelector('.category-card-meta');return {cols:getComputedStyle(e).gridTemplateColumns.split(' ').length,height:p.getBoundingClientRect().height,font:getComputedStyle(t).fontSize,lines:getComputedStyle(t).webkitLineClamp,width:p.getBoundingClientRect().width,meta:m?m.getBoundingClientRect().top>=t.getBoundingClientRect().bottom:true,card:c.getBoundingClientRect().bottom>=t.getBoundingClientRect().bottom};}''')
   assert actual['cols']==3 and actual['height']==130 and actual['font']=='16px' and actual['lines']=='3' and actual['width']<=150 and actual['meta'] and actual['card'],actual
  page.locator('#grid-save').click();page.wait_for_function('Router.current.page==="settings"')
  for kind in ['home','category','search']:
   assert page.evaluate('''k=>gridLayoutConfig(k).columns===3&&gridLayoutConfig(k).lines===3''',kind)
  page.evaluate('Router.push("appearance")');expect(page.locator('.appearance-choice')).to_have_count(10)
  # Verify theme picker preview and application of all five new themes, both palettes.
  for theme in ['aurora','paper','noir','retro','tide']:
   page.locator('[data-appearance='+theme+']').click();frame=page.frame_locator('.appearance-frame');expect(frame.locator('body')).to_have_class('appearance-'+theme+' '); assert frame.locator('.card-grid').evaluate('e=>getComputedStyle(e).display')=='grid'; assert frame.locator('.card-cover').first.evaluate('e=>e.getBoundingClientRect().height')>30
   page.locator('#appearance-apply').click();page.wait_for_function('''t=>document.body.classList.contains('appearance-'+t)''',arg=theme)
   page.evaluate('Settings.data.theme="light";applyTheme()');assert page.locator('body').evaluate('e=>e.classList.contains("light")')
   page.evaluate('Settings.data.theme="dark";applyTheme()')
  page.evaluate("document.getElementById('toast-root').replaceChildren();document.getElementById('page').scrollTop=0");page.wait_for_timeout(300);page.screenshot(path='/tmp/theme-picker-'+str(width)+'.png',full_page=False)
  print(('Windows' if desktop else 'Android'),'grid and theme picker PASS',flush=True)
  assert not errors,errors
  page.close()
 b.close()
