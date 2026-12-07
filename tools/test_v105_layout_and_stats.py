"""Simulated browser tests for single-column cards and selected episode preflight."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
UI=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for desktop,width,height in [(True,1280,800),(False,390,844)]:
  page=b.new_page(viewport={'width':width,'height':height},is_mobile=not desktop,has_touch=not desktop,reduced_motion='reduce');page.set_default_timeout(6000)
  errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.route('**/*',lambda r:r.abort())
  page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"><nav id="sidebar" class="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar" class="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
  page.add_style_tag(path=str(UI/'app.css'))
  for f in ['core.js','player.js','pages.js','category.js','logvar.js']:page.add_script_tag(path=str(UI/f))
  page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';Settings.data={appearance:'studio'};window.calls=[];window.statsAttempts={};window.records=[];window.call=(m,v={})=>{calls.push([m,v]);if(m==='modules.list')return Promise.resolve([{id:'fixture',name:'测试源',enabled:true}]);if(m==='source.categories')return Promise.resolve([{id:'film',name:'电影'}]);if(['source.catalog','source.search','category.list'].includes(m))return Promise.resolve({items:[{id:'a1',title:'远山来信：一个很长的影视名称',subtitle:'剧情 · 2026',remark:'更新至第八集'},{id:'a2',title:'海风与夜',subtitle:'电影'}],hasMore:false});if(m==='searchHistory.list')return Promise.resolve([]);if(m==='logvar.settings')return Promise.resolve({enabled:true,dual:false});if(m==='logvar.status')return Promise.resolve({installed:true,running:true,nodeAvailable:true,phase:'installed'});if(m==='logvar.match'){if('value' in v)records.push(v.value);return Promise.resolve(null);}if(m==='logvar.search')return Promise.resolve([{id:'w',title:'测试影视',provider:'logvar'}]);if(m==='logvar.episodes')return Promise.resolve(Array.from({length:24},(_,i)=>({episodeId:'e'+(i+1),episodeNumber:i+1,episodeTitle:'第'+(i+1)+'集'})));if(m==='logvar.episodeStats'){let id=v.episodeId,n=statsAttempts[id]=(statsAttempts[id]||0)+1;return new Promise((resolve,reject)=>setTimeout(()=>{if(id==='e20')resolve(n===1?{commentCount:7,videoDuration:null}:{commentCount:null,videoDuration:1510});else if(id==='e21')reject(Error('fixture network error'));else if(id==='e22')resolve({commentCount:0,videoDuration:null});else resolve({commentCount:55,videoDuration:120});},200));}if(m==='logvar.comments')return Promise.resolve([{t:1,text:'fixture'}]);return Promise.resolve({});};applyTheme();Router.reset('settings');Router.push('gridLayout');}''',desktop)
  for kind in ['home','category','search']:
   page.locator('[data-grid-tab='+kind+']').click()
   page.get_by_role('spinbutton',name='每行列数',exact=True).fill('4');page.get_by_role('spinbutton',name='每行列数',exact=True).press('Tab')
   page.locator('[data-grid-choice="mode:list"]').click()
   page.locator('[data-grid-choice="align:right"]').click()
   assert page.locator('.grid-settings-preview .card-grid').evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===1')
   assert page.locator('.grid-settings-preview .card-title').first.evaluate('e=>getComputedStyle(e).textAlign')=='right'
   page.locator('[data-grid-choice="align:center"]').click()
  page.locator('#grid-save').click();page.wait_for_function('Router.current.page==="settings"')
  assert page.evaluate('Object.keys(Settings.data).filter(k=>k.startsWith("gridLayout:")).every(k=>Settings.data[k].mode==="list"&&Settings.data[k].align==="center"&&Settings.data[k].columns===4)')
  for kind in ['home','category','search']:
   page.evaluate('k=>Router.reset(k,k==="search"?{query:"测试"}:{})',kind)
   page.locator('.card-grid>.card').first.wait_for()
   for align in ['left','center','right']:
    page.evaluate('([k,a])=>{let cfg=gridLayoutConfig(k);cfg.align=a;applyGridLayout(document.getElementById("page"),k,cfg)}',[kind,align])
    assert page.locator('.card-grid>.card .card-title').first.evaluate('e=>getComputedStyle(e).textAlign')==align
   assert page.locator('.card-grid>.card').first.evaluate('e=>{let c=e.querySelector(".card-cover"),t=e.querySelector(".card-title");return c.getBoundingClientRect().right<t.getBoundingClientRect().left&&e.scrollWidth<=e.clientWidth+2&&getComputedStyle(e.parentElement).gridTemplateColumns.split(" ").length===1}')
   page.evaluate('k=>{let cfg=gridLayoutConfig(k);cfg.mode="grid";applyGridLayout(document.getElementById("page"),k,cfg)}',kind)
   assert page.locator('.card-grid').first.evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length===4')
   page.evaluate('k=>applyGridLayout(document.getElementById("page"),k)',kind)
  # Actual list layout in all ten themes in both light and dark modes.
  for theme in page.evaluate('APPEARANCES.map(a=>a.id)'):
   for palette in ['dark','light']:
    page.evaluate('([a,t])=>{Settings.data.appearance=a;Settings.data.theme=t;applyTheme()}',[theme,palette])
    assert page.locator('.card-grid>.card').first.evaluate('e=>{let c=e.querySelector(".card-cover"),t=e.querySelector(".card-title");return c.getBoundingClientRect().right<t.getBoundingClientRect().left&&e.scrollWidth<=e.clientWidth+2&&getComputedStyle(t).textAlign==="center"}')
  page.evaluate('LogVar.settingsPanel({key:"k",title:"测试影视",episode:1},()=>{})')
  for theme in page.evaluate('APPEARANCES.map(a=>a.id)'):
   page.evaluate('a=>{Settings.data.appearance=a;applyTheme()}',theme)
   assert page.locator('.lv-match').evaluate('e=>{let a=e.getBoundingClientRect(),b=e.closest(".lv-match-actions").getBoundingClientRect();return a.top<b.bottom&&a.width>=b.width-2&&getComputedStyle(e).color===getComputedStyle(e.querySelector("strong")).color}')
  page.locator('.lv-match').click();page.locator('.lvm-search-results .lv-result').first.click();page.wait_for_function('document.querySelectorAll(".lvm-episodes .lv-result").length===24')
  ep=page.locator('.lvm-episodes .lv-result');apply=page.locator('.lvm-apply');stat=page.locator('.lvm-selected-stats')
  # Click episode without prefetch and wait for two partial replies to merge; no match saved.
  ep.nth(19).evaluate('e=>e.click()');assert apply.is_disabled();expect(stat).to_contain_text('正在加载')
  expect(stat).to_contain_text('7 条弹幕 · 25:10');expect(apply).to_be_enabled();assert page.evaluate('statsAttempts.e20===2&&records.length===0')
  ep.nth(19).evaluate('e=>e.click()');expect(apply).to_be_enabled();assert page.evaluate('statsAttempts.e20===2')
  ep.nth(20).evaluate('e=>e.click()');assert apply.is_disabled();expect(stat).to_contain_text('查询失败');expect(apply).to_be_enabled()
  ep.nth(21).evaluate('e=>e.click()');assert apply.is_disabled();expect(stat).to_contain_text('0 条弹幕 · 时长未提供');expect(apply).to_be_enabled()
  # Rapid switching and backing out must never save or show stale selection data.
  ep.nth(20).evaluate('e=>e.click()');ep.nth(19).evaluate('e=>e.click()');expect(stat).to_contain_text('7 条弹幕 · 25:10');page.wait_for_timeout(500);expect(stat).to_contain_text('7 条弹幕 · 25:10');assert page.evaluate('records.length===0')
  page.locator('.lvm-back').click();expect(page.locator('.lvm-search-results')).to_be_visible();assert not errs,errs
  print(('Windows' if desktop else 'Android')+': single-column, 3 alignments, saved grid geometry, all 10 light/dark themes, action layout, preflight/retry/merge/zero/error/stale guard PASS',flush=True)
  page.close()
 b.close()
