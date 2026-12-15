"""Offline browser regression: neutral images and mock host, real UI/touch events."""
from pathlib import Path
import ast,base64,json,re
from urllib.parse import parse_qs,urlparse
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
mock=next(ast.literal_eval(n.value) for n in ast.parse((R/'tests/revision-kernel-ui.py').read_text()).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='mock' for t in n.targets))
mock=mock.replace("case 'source.catalog':d={items:[{id:'fixture:1',sourceId:'1',title:'Test'}]};break;", """case 'source.catalog':d={items:Array.from({length:15},(_,i)=>({id:'fixture:'+p.page+'-'+i,title:'Fixture '+i,cover:'http://127.0.0.1:7788/img?u='+encodeURIComponent('https://poster.example.invalid/'+i+'.jpg?token=a+b&v=1')+'&r='+encodeURIComponent('https://source.example.invalid/')})),hasMore:p.page===1};break;""").replace(')),2);',")),m==='source.catalog'?450:2);")
html=(R/'ui/index.html').read_text().replace('<link rel="stylesheet" href="app.css">','<style>'+ (R/'ui/app.css').read_text()+'</style>')
html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+ (R/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html).replace('<script>\n(function waitBridge',mock+'<script>\n(function waitBridge')
GIF=base64.b64decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for platform,width in [('windows',1200),('android',390)]:
  pg=b.new_page(viewport={'width':width,'height':780},has_touch=platform=='android');pg.set_default_timeout(8000);seen=[];errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   q=parse_qs(urlparse(r.request.url).query)
   if 'u' not in q or 'img' not in q:return r.abort()
   v=q['u'][0];u=base64.urlsafe_b64decode(v+'='*((-len(v))%4)).decode();ref=q.get('r',[''])[0];ref=base64.urlsafe_b64decode(ref+'='*((-len(ref))%4)).decode() if ref else '';native=q.get('nativePoster',[''])[0];seen.append((u,ref,native))
   # Card zero succeeds only at final fallback on Android; others use Windows' standard direct request.
   if platform=='android' and ('7788' in u or ('/0.jpg' in u and native!='1')):r.fulfill(status=502,body='test failure')
   else:r.fulfill(status=200,content_type='image/gif',body=GIF)
  pg.route('http**/*',route);pg.set_content(html.replace('<head>','<head><script>window.testPlatform='+json.dumps(platform)+'</script>',1),wait_until='domcontentloaded');pg.wait_for_function('App.ready&&document.querySelector(".card-cover img")?.naturalWidth===1')
  if platform=='windows':assert '7788' in seen[0][0],seen[0];print('PASS Windows original request unchanged',flush=True);pg.close();continue
  assert seen[0][0].startswith('https://poster.example.invalid/') and seen[0][1]=='https://source.example.invalid/',seen[0]
  assert any('/0.jpg' in u and n=='1' for u,ref,n in seen),seen
  assert pg.evaluate('document.querySelector(".card-cover .no-cover").hidden');print('PASS Android normal proxy first, signed query preserved, fallback receives actual image (mock route)',flush=True)
  pg.evaluate('''()=>{window.touchFeed=(kind,x,y)=>{let target=document.querySelector('#catalog .card');let t=new Touch({identifier:1,target,clientX:x,clientY:y});let end=['touchend','touchcancel'].includes(kind);target.dispatchEvent(new TouchEvent(kind,{bubbles:true,cancelable:true,touches:end?[]:[t],changedTouches:[t]}));};}''')
  def count():return pg.evaluate('requests.filter(x=>x[0]==="source.catalog"&&x[1].page===1).length')
  n=count();pg.evaluate('touchFeed("touchstart",100,180);touchFeed("touchmove",190,200);touchFeed("touchend",190,200)');pg.wait_for_timeout(100);assert count()==n
  pg.evaluate('touchFeed("touchstart",100,180);touchFeed("touchmove",101,210);touchFeed("touchcancel",101,210)');assert not pg.locator('.pull-hint').evaluate('(e)=>e.classList.contains("on")')
  pg.evaluate('touchFeed("touchstart",100,180);touchFeed("touchmove",102,220)');assert pg.locator('.pull-hint').get_attribute('data-feed-state')=='armed';pg.evaluate('touchFeed("touchend",102,220)');pg.wait_for_function('document.querySelector(".pull-hint")?.dataset.feedState==="loading"');pg.wait_for_timeout(120);assert pg.locator('.pull-hint').get_attribute('data-feed-state')=='loading';assert count()==n+1
  pg.evaluate('touchFeed("touchstart",100,180);touchFeed("touchmove",102,260);touchFeed("touchend",102,260)');assert count()==n+1
  pg.wait_for_function('document.querySelector(".pull-hint")?.dataset.feedState==="idle"');print('PASS 40px refresh, horizontal/cancel rejection, no double refresh, real promise lifecycle',flush=True)
  # Footer uses actual request lifecycle.
  pg.evaluate('document.querySelector("#page").scrollTop=document.querySelector("#page").scrollHeight');pg.wait_for_function('document.querySelector(".load-more")?.dataset.feedState==="loading"');pg.wait_for_function('document.querySelector(".load-more")?.dataset.feedState==="done"');assert pg.locator('.card-grid .card').count()==30;print('PASS pagination loading and completed state',flush=True)
  themes=pg.evaluate('APPEARANCES.map(a=>a.id)');feeds=set();pg.evaluate('feedStatus(document.querySelector(".load-more"),"loading","正在加载更多…",1)')
  for mode in ['light','dark']:
   for t in themes:
    pg.evaluate('([t,m])=>{Settings.data.appearance=t;Settings.data.theme=m;applyTheme()}',[t,mode]);sig=pg.locator('.load-more').evaluate('(e)=>{let s=getComputedStyle(e);return [s.gridTemplateAreas,s.gridTemplateColumns,s.borderRadius,s.width,s.clipPath].join("|")}');
    if mode=='dark':feeds.add(sig)
    assert pg.locator('.load-more .feed-copy').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  assert len(feeds)==15,len(feeds);print('PASS all 15 distinct footer layouts in light/dark',flush=True)
  pg.evaluate('Router.reset("home");Player.open({source:"fixture",drama:{id:"fixture:1",title:"Fixture"},chapters:[{id:"c1",title:"1"}],index:0})');pg.wait_for_selector('#gesture',state='attached');pg.wait_for_function('requests.some(x=>x[0]==="device.nativePlayback"&&x[1].action==="open")');pg.evaluate('(()=>{var g=requests.find(x=>x[0]==="device.nativePlayback"&&x[1].action==="open")[1].generation;window.__emit("nativePlayback",JSON.stringify({generation:g,state:3,playing:true,paused:false,duration:120,position:40,buffered:80,width:640,height:360,live:false,timelineKnown:true}));})()');pg.wait_for_function('Player.st.mediaReady')
  pg.evaluate('''()=>{window.touchPlayer=(kind,x,y)=>{let target=document.querySelector('#gesture');let t=new Touch({identifier:1,target,clientX:x,clientY:y});let end=['touchend','touchcancel'].includes(kind);target.dispatchEvent(new TouchEvent(kind,{bubbles:true,cancelable:true,touches:end?[]:[t],changedTouches:[t]}));};let b=document.querySelector('#stage').getBoundingClientRect();window.gx=b.left+b.width*.75;window.gy=b.top+b.height*.6;touchPlayer('touchstart',gx,gy);touchPlayer('touchmove',gx,gy-35);}''')
  pg.wait_for_function('document.querySelector("#pill-vol").classList.contains("show")');huds=set()
  for mode in ['light','dark']:
   for t in themes:
    pg.evaluate('([t,m])=>{Settings.data.appearance=t;Settings.data.theme=m;applyTheme();touchPlayer("touchmove",gx,gy-36)}',[t,mode]);sig=pg.locator('#pill-vol').evaluate('(e)=>{let s=getComputedStyle(e),h=getComputedStyle(e.querySelector(".level-head"));return [h.gridTemplateAreas,h.gridTemplateColumns,s.borderRadius,s.width,s.clipPath].join("|")}');
    if mode=='dark':huds.add(sig)
    assert pg.locator('#pill-vol .level-head strong').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  assert len(huds)==15,len(huds);pg.evaluate('touchPlayer("touchcancel",gx,gy-36)');assert not pg.locator('#pill-vol').evaluate('(e)=>e.classList.contains("show")');print('PASS all 15 distinct real volume HUD layouts in light/dark; cancel hides',flush=True)
  pg.evaluate('touchPlayer("touchstart",gx/3,gy);touchPlayer("touchmove",gx/3,gy-40)');pg.wait_for_function('document.querySelector("#pill-bright").classList.contains("show")');assert pg.locator('#pill-bright .level-head').inner_text().find('亮度')>=0;pg.evaluate('touchPlayer("touchcancel",gx/3,gy-40)')
  pg.evaluate('touchPlayer("touchstart",gx,gy)');pg.wait_for_function('document.querySelector("#pill-speed").classList.contains("show")');assert '×' in pg.locator('#pill-speed .gesture-head').inner_text();pg.evaluate('touchPlayer("touchend",gx,gy)');assert not pg.locator('#pill-speed').evaluate('(e)=>e.classList.contains("show")')
  pg.evaluate('''()=>{let target=document.querySelector('#gesture');window.pinchEvent=(type,d)=>{let a=new Touch({identifier:1,target,clientX:gx-d,clientY:gy}),b=new Touch({identifier:2,target,clientX:gx+d,clientY:gy});target.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:type==='touchend'?[]:[a,b],changedTouches:[a,b]}))};pinchEvent('touchstart',20);pinchEvent('touchmove',30)}''');pg.wait_for_function('document.querySelector("#pill-zoom").classList.contains("show")');assert '150%' in pg.locator('#pill-zoom .gesture-head').inner_text();pg.evaluate('pinchEvent("touchend",30)');assert not pg.locator('#pill-zoom').evaluate('(e)=>e.classList.contains("show")');print('PASS actual brightness, long-press speed and pinch zoom gesture feedback',flush=True)
  assert not errors,errors;pg.close()
 b.close()
