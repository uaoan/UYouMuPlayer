"""Inline the real packaged UI files with the same CSP as ProxyServer.
Mock the native bridge. Browser HTTP navigation is blocked in the test environment; this does NOT exercise the Kotlin or native WebView hosts.
"""
import re
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'"
html=(ROOT/'ui'/'index.html').read_text()
html=html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="'+CSP+'">')
html=html.replace('<link rel="stylesheet" href="app.css">','<style>'+(ROOT/'ui'/'app.css').read_text()+'</style>')
html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+(ROOT/'ui'/m[1]).read_text().replace('</script','<\\/script')+'</script>',html)

MOCK = r'''(mode)=>{
    window.testCalls=[];
    function post(m,p,id){
      p=JSON.parse(p); testCalls.push([m,p]); let d=true;
      switch(m){
        case 'app.info': d={platform:innerWidth>800?'windows':'android',version:'1.0.4',proxyBase:location.origin}; break;
        case 'settings.all': d={};break;
        case 'modules.list': case 'modules.checkUpdates': case 'history.list': case 'fav.list': d=[];break;
      }
      setTimeout(()=>window.__resolve(id,JSON.stringify(mode==='fail' && m==='app.info'?{ok:false,error:'fixture init failed'}:{ok:true,data:d})),20);
    }
    if(mode==='edge') window.__nativePost=post;
    else window.__bridge={post};
}'''

def check_bounds(page,width,height):
    r=page.locator('#page').bounding_box()
    assert r['width'] > width*.65 and r['height'] > height*.75, r
    assert r['x'] >= 0 and r['y'] >= 0 and r['x']+r['width'] <= width+1 and r['y']+r['height'] <= height+1,r

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=which('chromium'),args=['--no-sandbox'])
    for width,height,mode in [(390,844,'android'),(360,640,'android'),(1280,820,'edge')]:
      page=browser.new_page(viewport={'width':width,'height':height})
      errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
      page.set_content(html);page.wait_for_selector('[data-nav=settings]:visible')
      page.locator('[data-nav=settings]:visible').click();page.get_by_text('视频源',exact=True).wait_for();check_bounds(page,width,height)
      assert page.evaluate('!App.ready')
      # Actual local resources and CSP, with late Android or Edge bridge.
      page.evaluate(MOCK,mode);page.wait_for_function('()=>App.ready')
      assert page.get_by_text('视频源',exact=True).is_visible()
      for tab, text in [('home','去安装视频源'),('history','暂无播放历史'),('favorites','暂无收藏'),('settings','视频源')]:
        page.locator(f'[data-nav={tab}]:visible').click();page.get_by_text(text,exact=(tab!='favorites')).wait_for();check_bounds(page,width,height)
      page.wait_for_function('()=>testCalls.some(x=>x[0]==="device.uiReady" && x[1].ready && x[1].page==="settings")')
      # Force invalid content size and ensure explicit pixel fallback repairs it.
      page.evaluate('''()=>{const m=document.getElementById('main');m.style.width='0px';m.style.height='0px';reportLayout(document.getElementById('page'),'settings')}''')
      page.wait_for_function('()=>document.getElementById("page").getBoundingClientRect().height>100')
      check_bounds(page,width,height)
      assert not errors,errors
      print(f'PASS {width}x{height} {mode}: inlined UI/CSP, delayed bridge, four tabs, ready signal, zero-size recovery',flush=True)
      page.close()
    page=browser.new_page(viewport={'width':390,'height':844})
    page.set_content(html);page.evaluate(MOCK,'fail');page.get_by_text('初始化失败：fixture init failed',exact=False).wait_for();page.get_by_text('重新连接',exact=True).wait_for()
    page.locator('[data-nav=settings]:visible').click();page.get_by_text('视频源',exact=True).wait_for()
    print('PASS rejected app.info: visible error and retry, settings still usable',flush=True)
    page.close();browser.close()
