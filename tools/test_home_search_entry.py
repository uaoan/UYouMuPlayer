"""Offline Chromium regression for home search and original Android navigation."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
BASE=Path(__file__).resolve().parents[1]/'ui'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for desktop,width in [(True,1200),(True,650),(False,390),(False,320),(False,900)]:
        page=browser.new_page(viewport={'width':width,'height':760},is_mobile=not desktop,has_touch=not desktop,reduced_motion='reduce')
        page.set_default_timeout(4000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*',lambda r:r.abort())
        page.set_content('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"><nav id="sidebar" class="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar" class="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div></body></html>')
        page.add_style_tag(path=str(BASE/'app.css'))
        for f in ('core.js','player.js','pages.js','category.js','layout-editor.js'):page.add_script_tag(path=str(BASE/f))
        page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;window.calls=[];window.call=(m,v)=>{calls.push([m,v]);if(m==='modules.list')return Promise.resolve([{id:'fixture',name:'名称很长的测试视频源用于检查布局',enabled:true}]);if(m==='source.categories')return Promise.resolve([{id:'anime',name:'动漫'},{id:'film',name:'电影'}]);if(m==='source.catalog')return Promise.resolve({items:[{id:'movie1',title:'测试影片'}],hasMore:false});if(m==='source.search')return Promise.resolve({items:[{id:'movie2',title:'搜索测试结果'}],hasMore:false});if(m==='searchHistory.list')return Promise.resolve(['搜索历史']);return Promise.resolve({});};Router.reset('home');}''',desktop)
        page.locator('#catalog .card-title').wait_for()
        expect(page.locator('#btn-refresh')).to_have_count(0);expect(page.locator('#btn-search')).to_have_text('搜索');expect(page.locator('#btn-search svg')).to_have_attribute('fill','none');expect(page.locator('#btn-search svg')).to_have_attribute('stroke','currentColor')
        for theme in ['', 'appearance-studio','appearance-bloom','appearance-glass','appearance-mono','appearance-aurora','appearance-paper','appearance-noir','appearance-retro','appearance-tide']:
            for light in (False,True):
                page.evaluate('''([desktop,theme,light])=>document.body.className=(desktop?'desktop-shell platform-windows':'platform-android')+' '+theme+(light?' light':'')''',[desktop,theme,light])
                boxes=page.evaluate('''()=>{let bar=document.querySelector('.home-topbar').getBoundingClientRect(),be=document.querySelector('#btn-search'),ce=document.querySelector('#all-cats'),b=be.getBoundingClientRect(),c=ce.getBoundingClientRect(),s=document.querySelector('#src-chip').getBoundingClientRect(),bs=getComputedStyle(be),cs=getComputedStyle(ce),i=be.querySelector('svg').getBoundingClientRect(),t=be.querySelector('span').getBoundingClientRect();return {ok:s.right<=b.left&&b.right<=c.left&&c.right<=bar.right+1,h:b.height,ch:c.height,y:b.top-c.top,style:['fontSize','fontWeight','backgroundColor','color','borderTopWidth','borderTopColor','borderRadius','paddingTop','paddingBottom','paddingLeft','paddingRight'].every(k=>bs[k]===cs[k]),font:parseFloat(bs.fontSize),icon:i.width,iconY:(i.top+i.bottom-b.top-b.bottom)/2,textY:(t.top+t.bottom-b.top-b.bottom)/2,left:i.left-b.left,right:b.right-t.right,width:b.width,cw:c.width,leftInset:parseFloat(bs.paddingLeft)+parseFloat(bs.borderLeftWidth),gap:t.left-i.right}}''')
                assert boxes['ok'] and boxes['style'] and abs(boxes['h']-boxes['ch'])<.5 and abs(boxes['y'])<.5 and abs(boxes['icon']-boxes['font'])<.5 and abs(boxes['iconY'])<.5 and abs(boxes['textY'])<.5 and abs(boxes['width']-boxes['cw'])<.5 and abs(boxes['left']-boxes['right'])<.5 and min(boxes['left'],boxes['right'])>=0 and abs(boxes['gap']-5)<.5,(desktop,width,theme,boxes)
                expect(page.locator('#mobile-search')).to_have_count(0)
                assert page.locator('#tabbar .nav-item').count()==(5 if desktop else 4)
        page.evaluate('''desktop=>document.body.className=(desktop?'desktop-shell platform-windows':'platform-android')+' appearance-studio' ''',desktop)
        if width in (1200,390):page.screenshot(path=f'/tmp/home-search-centered-{width}.png')
        page.locator('#btn-search').click();expect(page.locator('#q')).to_be_visible()
        field=page.locator('.search-page .searchbar').evaluate("""e=>{let b=e.getBoundingClientRect(),i=e.querySelector('svg').getBoundingClientRect(),t=e.querySelector('input').getBoundingClientRect();return {left:i.left-b.left,right:b.right-t.right,iconY:(i.top+i.bottom-b.top-b.bottom)/2,textY:(t.top+t.bottom-b.top-b.bottom)/2,width:t.width}}""")
        assert min(field['left'],field['right'])>=16 and abs(field['iconY'])<1 and abs(field['textY'])<1 and field['width']>60,field
        page.locator('#q').fill('测试');page.locator('#go').click();expect(page.locator('.search-result-pane[aria-hidden=false] .card-title')).to_have_text('搜索测试结果')
        page.locator('#back').click();expect(page.locator('#btn-search')).to_be_visible();expect(page.locator('#catalog .card-title')).to_have_text('测试影片')
        page.locator('#src-chip').click();expect(page.locator('.home-refresh-action')).to_be_visible();before=page.evaluate('calls.filter(c=>c[0]==="source.catalog").length');page.locator('.home-refresh-action').click();page.wait_for_function(f'calls.filter(c=>c[0]==="source.catalog").length>{before}');expect(page.locator('#catalog .card-title')).to_have_text('测试影片')
        if not desktop:
            assert page.locator('#tabbar [data-nav]').evaluate_all('es=>es.map(e=>e.dataset.nav)')==['home','category','library','settings']
            page.locator('#tabbar [data-nav=category]').tap();expect(page.locator('.category-page')).to_be_visible();page.locator('#tabbar [data-nav=home]').tap();expect(page.locator('#btn-search')).to_be_visible()
        page.evaluate("App.info={};Router.push('about')");expect(page.locator('.about-box')).to_contain_text('版本 1.0.5')
        assert not errors,errors
        print(f'{"Windows" if desktop else "Android"} {width}px: PASS theme layout, equal button dimensions, centered search, search results, return, relocated refresh'+(', four original tabs' if not desktop else ''),flush=True);page.close()
    browser.close()
