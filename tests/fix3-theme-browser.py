"""Mock host only: inspect actual shared UI, all themes, in desktop and mobile Chromium."""
import ast,json,re,base64
from pathlib import Path
from urllib.parse import parse_qs,urlparse
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
mock=next(ast.literal_eval(n.value) for n in ast.parse((R/'tests/revision-kernel-ui.py').read_text()).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='mock' for t in n.targets))
html=(R/'ui/index.html').read_text().replace('<link rel="stylesheet" href="app.css">','<style id="preview-test-css">'+(R/'ui/app.css').read_text()+'</style>')
html=re.sub(r'<script src="([^\"]+)"></script>',lambda m:'<script>'+(R/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html)
html=html.replace('<script>\n(function waitBridge',mock+'<script>\n(function waitBridge')
GIF=base64.b64decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for platform,width in [('windows',1200),('android',390)]:
  p=b.new_page(viewport={'width':width,'height':800});p.set_default_timeout(5000);errors=[];seen=[];p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   q=parse_qs(urlparse(r.request.url).query)
   if 'u' in q and 'img' in q:
    v=q['u'][0];u=base64.urlsafe_b64decode(v+'='*((-len(v))%4)).decode();mode=q.get('posterCompat',[''])[0];seen.append((u,mode))
    if platform=='android' and mode!='2':r.fulfill(status=502,body='fixture decoder rejected')
    else:r.fulfill(status=200,content_type='image/gif',body=GIF)
   else:r.abort()
  p.route('http**/*',route)
  p.set_content(html.replace('<head>','<head><script>window.testPlatform='+json.dumps(platform)+'</script>',1),wait_until='domcontentloaded');p.wait_for_function('App.ready')
  p.evaluate('''()=>{var relay='http://127.0.0.1:7788/img?u='+encodeURIComponent('https://poster.example.invalid/a.jpg?token=a+b&v=1')+'&r='+encodeURIComponent('https://example.invalid/');var wrap=document.createElement('div');wrap.id='cover-test';wrap.innerHTML=coverImg(relay,'','Fixture');document.body.appendChild(wrap);wrap.style.cssText='position:fixed;left:10px;top:10px;z-index:9999;width:60px;height:60px';}''')
  p.wait_for_function('document.querySelector("#cover-test img").naturalWidth===1');assert seen,seen
  if platform=='android':
   assert seen[0]==('https://poster.example.invalid/a.jpg?token=a+b&v=1',''),seen
   assert seen[1]==seen[0] and '127.0.0.1:7788/img' in seen[2][0],seen
   assert seen[3]==('https://poster.example.invalid/a.jpg?token=a+b&v=1','2'),seen
  else:assert '127.0.0.1:7788' in seen[0][0] and seen[0][1]=='',seen
  p.evaluate('document.querySelector("#cover-test").remove()');print('PASS',platform,'actual img loads, Android retry modes and original Windows URL preserved',flush=True)
  p.evaluate('Router.reset("settings");Router.push("appearance")');p.wait_for_selector('.appearance-choice');themes=p.evaluate('APPEARANCES.map(x=>x.id)');assert len(themes)==15
  for view,selector in [('menus','.app-anchor-menu'),('dialogs','.dialog'),('playerSettings','.player-settings-v8')]:
   p.locator(f'[data-preview="{view}"]').click();p.frame_locator('.appearance-frame').locator(selector).wait_for(state='visible');assert p.frame_locator('.appearance-frame').locator('body').get_attribute('data-design')=='studio'
  print('PASS',platform,'three new preview views render',flush=True)
  if platform=='android':
   p.evaluate('window.__emit("moduleFolderSelection",JSON.stringify({token:"fixture-selection",folders:["A","B"]}))');p.wait_for_selector('.folder-select-option');p.locator('.folder-select-option input').nth(1).uncheck();p.locator('.folder-select-actions [data-a=import]').click();p.wait_for_function('requests.some(x=>x[0]==="device.selectModuleFolders")');assert p.evaluate('requests.filter(x=>x[0]==="device.selectModuleFolders").map(x=>x[1])')==[{'token':'fixture-selection','cancelled':False,'selected':[0]}];p.wait_for_timeout(350);print('PASS Android themed folder selection returns checked indices',flush=True)

  p.evaluate('Router.reset("home");Player.open({source:"fixture",drama:{id:"fixture:1",title:"Fixture"},chapters:[{id:"c1",title:"1"}],index:0})')
  p.wait_for_selector('#p-more',state='attached');p.evaluate('window.PlayerMenuAnchor=document.querySelector("#p-more");document.querySelector("#p-more").click()');p.wait_for_selector('.sheet.player-settings-v8',state='visible')
  p.evaluate('''()=>{var b=el('<div class="scope-menu-list"><button class="app-menu-option">'+icon('home')+'<span>返回首页</span></button><button class="app-menu-option">'+icon('grid')+'<span>其他分类</span></button></div>');window.testMenu=sheet({title:'菜单测试',body:b,menuAnchor:document.querySelector('#p-more')});window.testConfirm=confirmDlg({title:'确认测试',body:'测试主题切换'});}''')
  p.wait_for_selector('.dialog',state='visible');p.wait_for_selector('.app-anchor-menu',state='visible')
  signatures={mode:set() for mode in ('light','dark')};icons=set();tabs={mode:set() for mode in ('light','dark')}
  for mode in ('dark','light'):
   for theme in themes:
    data=p.evaluate('''([theme,mode])=>{Settings.data.appearance=theme;Settings.data.theme=mode;applyTheme();const player=document.querySelector('.sheet.player-settings-v8'),menu=document.querySelector('.app-anchor-menu'),dlg=document.querySelector('.dialog'),tab=player.querySelector('.category-filter .chip'),option=menu.querySelector('.app-menu-option'),head=player.querySelector('.sheet-title'),glyph=option.querySelector('.glyph'),style=x=>getComputedStyle(x);const s=(x,keys)=>keys.map(k=>style(x)[k]).join('|');return {signature:[s(player,['borderRadius','borderTopWidth','display','gridTemplateColumns']),s(head,['fontSize','backgroundImage','backgroundColor','borderBottomWidth']),s(tab,['borderRadius','flexDirection','minHeight','backgroundColor','boxShadow']),s(option,['borderRadius','minHeight','flexDirection','borderTopWidth','backgroundImage']),s(dlg,['borderRadius','maxWidth','padding']),s(dlg.querySelector('.dialog-actions'),['flexDirection','justifyContent']),s(menu.querySelector('.scope-menu-list'),['gridTemplateColumns','gap'])].join('::'),tabs:s(tab,['borderRadius','flexDirection','minHeight','borderTopWidth','boxShadow','backgroundColor']),icon:style(glyph).d,bodyDesign:document.body.dataset.design,overflow:player.getBoundingClientRect().width>innerWidth+1,visible:player.querySelector('.category-panel:not([hidden])')!==null};}''',[theme,mode]);assert data['bodyDesign']==theme and not data['overflow'] and data['visible'],(theme,mode,data);signatures[mode].add(data['signature']);tabs[mode].add(data['tabs']);icons.add(data['icon'])
  assert len(signatures['dark'])==len(signatures['light'])==15,signatures
  assert len(icons)==15,icons
  print('PASS',platform,'15 distinct actual player/menu/dialog style signatures in both dark and light; 15 distinct home SVG paths',flush=True)
  p.evaluate('''()=>{document.querySelector('.dialog [data-a=cancel]').click();testMenu.close();}''');p.wait_for_timeout(350)
  for theme in themes:
   p.evaluate('''theme=>{Settings.data.appearance=theme;applyTheme();}''',theme)
   p.locator('.player-settings-v8 > .category-filter [role=tab]').filter(has_text='播放').click(force=True)
   assert p.locator('.player-settings-v8 > .category-filter [role=tab][aria-selected=true]').inner_text().strip()=='播放',theme
   p.locator('.player-settings-v8 > .category-filter [role=tab]').filter(has_text='解码').click(force=True)
   assert p.locator('.player-settings-v8 > .category-filter [role=tab][aria-selected=true]').inner_text().strip()=='解码',theme
  print('PASS',platform,'real player category buttons activate correct panels for every theme',flush=True)
  assert not errors,errors
  p.close()
 b.close()
