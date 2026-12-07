"""Chromium regression for retained results, nested back and scroll-aware stats on both layouts."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ui = Path(__file__).resolve().parents[1] / 'ui'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox','--disable-dev-shm-usage'])
    for desktop in (True, False):
        page = browser.new_page(viewport={'width':1280 if desktop else 390,'height':800 if desktop else 844}, has_touch=not desktop, is_mobile=not desktop)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('https://poster.invalid/**', lambda r:r.fulfill(status=200,content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="navy"/></svg>'))
        page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"><nav id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
        page.add_style_tag(path=str(ui/'app.css'))
        for script in ('core.js','logvar.js','player.js'):
            page.add_script_tag(path=str(ui/script))
        page.evaluate('''desktop=>{
          App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows player-open':'platform-android player-open';
          window.calls=[];window.activeStats=0;window.maxStats=0;window.delayEpisodes=false;window.releaseEpisodes=null;
          window.call=(m,v={})=>{calls.push([m,v]);let data={};
          if(m==='logvar.settings')data={enabled:true,dual:false,remote:'',token:''};
          if(m==='logvar.status')data={installed:true,running:true,nodeAvailable:true,phase:'installed'};
          if(m==='logvar.match')data=null;
          if(m==='logvar.search')data=Array.from({length:180},(_,i)=>({id:'w'+i,title:'影视 '+i,provider:'logvar',source:'fixture',imageUrl:'https://poster.invalid/'+i+'.svg'}));
          if(m==='logvar.episodes'){data=Array.from({length:240},(_,i)=>({episodeId:v.id+'-e'+(i+1),episodeNumber:i+1,episodeTitle:'第'+(i+1)+'集'}));if(delayEpisodes)return new Promise(resolve=>{releaseEpisodes=()=>resolve(data);});}
          if(m==='logvar.episodeStats'){activeStats++;maxStats=Math.max(maxStats,activeStats);return new Promise(resolve=>setTimeout(()=>{activeStats--;resolve({commentCount:100,videoDuration:120});},120));}
          return Promise.resolve(data);};
          LogVar.settingsPanel({key:'show',title:'测试影视',episode:1},()=>{});
        }''', desktop)
        page.locator('.lv-match').click()
        panel=page.locator('.lv-match-sheet.open')
        panel.wait_for()
        page.wait_for_function('document.querySelectorAll(".lvm-search-results .lvm-work").length===180')
        # Only near-viewport images should have their real src assigned, not all 180.
        assert page.evaluate('document.querySelectorAll(".lvm-search-results img[data-lv-src]").length')>100
        target=panel.locator('.lvm-search-results .lv-result').nth(79)
        target.scroll_into_view_if_needed()
        page.wait_for_timeout(180)
        page.evaluate('''()=>{let node=document.querySelectorAll('.lvm-search-results .lv-result')[79],sc=node.closest('.sheet-body');window.anchorNode=node;window.anchorTop=node.getBoundingClientRect().top-sc.getBoundingClientRect().top;window.savedScroll=sc.scrollTop;}''')
        assert page.evaluate('savedScroll')>1000
        target.click()
        page.wait_for_function('document.querySelectorAll(".lvm-episodes .lv-result").length===240')
        # Scroll quickly across many episodes: stale visible jobs must not all be fetched.
        page.evaluate('''async()=>{let sc=document.querySelector('.lv-match-sheet .sheet-body');for(let i=1;i<=18;i++){sc.scrollTop=i*450;await new Promise(r=>setTimeout(r,22));}}''')
        page.wait_for_timeout(400)
        assert page.evaluate('maxStats')==1
        assert page.evaluate('calls.filter(c=>c[0]==="logvar.episodeStats").length')<12
        if desktop: page.keyboard.press('Escape')
        else: page.evaluate('Events.fire("back",{})')
        assert panel.is_visible() and target.is_visible()
        assert page.evaluate('''()=>{let sc=anchorNode.closest('.sheet-body');return anchorNode===document.querySelectorAll('.lvm-search-results .lv-result')[79]&&Math.abs(sc.scrollTop-savedScroll)<=2&&Math.abs(anchorNode.getBoundingClientRect().top-sc.getBoundingClientRect().top-anchorTop)<=2;}''')
        assert page.evaluate('calls.filter(c=>c[0]==="logvar.search").length')==1
        target.click()
        page.wait_for_function('document.querySelectorAll(".lvm-episodes .lv-result").length===240')
        assert page.evaluate('calls.filter(c=>c[0]==="logvar.episodes").length')==1
        panel.locator('.lvm-back').click()
        assert page.evaluate('Math.abs(anchorNode.closest(".sheet-body").scrollTop-savedScroll)<=2')
        # Back during an unresolved episodes request: late response must not reopen it.
        page.evaluate('delayEpisodes=true')
        panel.locator('.lvm-search-results .lv-result').nth(80).click()
        page.wait_for_function('releaseEpisodes!==null')
        if desktop: page.keyboard.press('Escape')
        else: page.evaluate('Events.fire("back",{})')
        page.evaluate('releaseEpisodes()')
        page.wait_for_timeout(250)
        assert panel.locator('.lvm-search-results').is_visible() and panel.locator('.lvm-episodes').count()==0
        # Second back closes only the match sheet, leaving underlying configuration.
        if desktop: page.keyboard.press('Escape')
        else: page.evaluate('Events.fire("back",{})')
        page.wait_for_function('!document.querySelector(".lv-match-sheet.open")')
        assert page.locator('.sheet.open .lv-match').is_visible()
        assert not errors, errors
        print(('Windows' if desktop else 'Android')+': 180 works / 240 episodes, lazy covers, stats throttling, retained node & exact scroll, episode cache, stale response, nested back PASS',flush=True)
        page.close()
    browser.close()
