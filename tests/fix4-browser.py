"""Offline UI regression using actual app UI, mock native bridge, synthetic image."""
from pathlib import Path
import re,ast,json,base64
from urllib.parse import parse_qs,urlparse
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
mock=next(ast.literal_eval(n.value) for n in ast.parse((R/'tests/revision-kernel-ui.py').read_text()).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='mock' for t in n.targets))
mock=mock.replace("d=[{id:'fixture',name:'Fixture',enabled:true}]", "d=[{id:'fixture',name:'Empty first',enabled:true},{id:'second',name:'Result second',enabled:true},{id:'third',name:'Result third',enabled:true}]")
mock=mock.replace("case 'source.catalog':d={items:[{id:'fixture:1',sourceId:'1',title:'Test'}]};break;", """case 'source.catalog':d={items:[{id:'fixture:1',sourceId:'https://source.example.invalid/detail/1',pageUrl:'https://source.example.invalid/detail/1',title:'Test',cover:'http://127.0.0.1:7788/img?u='+encodeURIComponent('https://images.example.invalid/p.png?x=a+b')+'&r='+encodeURIComponent('https://source.example.invalid/')}],hasMore:false};break;case 'source.search':d={items:((p.query==='one'&&p.source!=='fixture')||(p.query==='two'&&p.source==='fixture'))?[{id:p.source+':1',sourceId:'1',title:p.query}]:[],hasMore:false};break;case 'source.detail':d={drama:{id:'fixture:1',title:'Test',pageUrl:'https://source.example.invalid/detail/1'},chapters:[]};break;case 'history.list':case 'searchHistory.list':d=[];break;""")
html=(R/'ui/index.html').read_text().replace('<link rel="stylesheet" href="app.css">','<style id="preview-test-css">'+(R/'ui/app.css').read_text()+'</style>')
html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+(R/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html).replace('<script>\n(function waitBridge',mock+'<script>\n(function waitBridge')
GIF=base64.b64decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for platform,width in [('windows',1200),('android',390)]:
  p=b.new_page(viewport={'width':width,'height':800});p.set_default_timeout(6000);seen=[];errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   q=parse_qs(urlparse(r.request.url).query)
   if 'u' in q and 'img' in q:
    v=q['u'][0];u=base64.urlsafe_b64decode(v+'='*((-len(v))%4)).decode();mode=q.get('posterCompat',[''])[0];seen.append((u,mode));r.fulfill(status=200,content_type='image/gif',body=GIF)
   else:r.abort()
  p.route('http**/*',route);p.set_content(html.replace('<head>','<head><script>window.testPlatform='+json.dumps(platform)+'</script>',1),wait_until='domcontentloaded');p.wait_for_function('App.ready')
  p.wait_for_function('document.querySelector(".home-page .card-cover img")?.naturalWidth===1');assert ('127.0.0.1:7788/img' in seen[0][0])==(platform=='windows'),seen
  p.wait_for_function('document.querySelector(".home-page .card-cover .no-cover")?.hidden===true');print('PASS',platform,'platform-specific first candidate, actual decoded image, placeholder hidden',flush=True)
  if platform=='android':
   for t in ['glass','silk','orbit']:
    p.evaluate('(t)=>{Settings.data.appearance=t;applyTheme()}',t);g=p.evaluate('''()=>{let m=document.querySelector('#main').getBoundingClientRect(),n=document.querySelector('#tabbar').getBoundingClientRect(),pg=document.querySelector('#page');return {m:m.bottom,n:n.bottom,top:n.top,left:n.left,w:n.width,pad:parseFloat(getComputedStyle(pg).paddingBottom),height:innerHeight}}''');assert g['m']>=g['height']-1 and g['left']>0 and g['n']<g['m'] and g['pad']>0,(t,g)
   p.evaluate('Settings.data.appearance="prism";applyTheme()');assert p.evaluate('document.querySelector("#main").getBoundingClientRect().bottom<innerHeight-10');print('PASS Android glass/silk/orbit true overlay, fixed nav remains fixed',flush=True)
  p.evaluate('Router.push("detail",{source:"fixture",sourceId:"https://source.example.invalid/detail/1",drama:{title:"Test",pageUrl:"https://source.example.invalid/detail/1"}})');p.wait_for_selector('#detail-browser');p.locator('#detail-browser').click();p.wait_for_function('requests.some(x=>x[0]==="device.openExternal"&&x[1].url==="https://source.example.invalid/detail/1")');print('PASS',platform,'detail opens declared web URL',flush=True)
  p.evaluate('Router.push("search",{scope:"all",query:"one"})');p.wait_for_function('document.querySelector("#scope-pane-0 .search-group:last-of-type .search-status")?.textContent==="没有找到相关内容"');p.wait_for_function('document.querySelectorAll("#scope-pane-0 .search-group .card").length===2');names=p.locator('#scope-pane-0 .search-group-head strong').all_inner_texts();assert names==['Result second','Result third','Empty first'],names
  p.locator('#q').fill('two');p.locator('#go').click();p.wait_for_function('document.querySelector("#scope-pane-0 .search-group-head strong")?.textContent==="Empty first"&&document.querySelectorAll("#scope-pane-0 .search-group .card").length===1');p.wait_for_function('document.querySelectorAll("#scope-pane-0 .search-group .search-status")[2]?.textContent==="没有找到相关内容"');assert p.locator('#scope-pane-0 .search-group-head strong').all_inner_texts()==['Empty first','Result second','Result third'];print('PASS',platform,'All source grouping reranks for each query; source tabs retain IDs',flush=True)
  assert not errors,errors;p.close()
 b.close()
