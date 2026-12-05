"""Real Chromium mouse/touch input against shared UI and deterministic mock host."""
import ast, os, re
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
mock=next(ast.literal_eval(n.value) for n in ast.parse((ROOT/'tests/ui_regression.py').read_text()).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='MOCK' for t in n.targets))
html=(ROOT/'ui/index.html').read_text().replace('<link rel="stylesheet" href="app.css">','<style id="preview-test-css">'+(ROOT/'ui/app.css').read_text()+'</style>')
html=re.sub(r'<script src="([^"]+)"></script>',lambda m:'<script>'+(ROOT/'ui'/m.group(1)).read_text().replace('</script','<\\/script')+'</script>',html)
def check(c,label):
    assert c,label
    print('PASS',label,flush=True)
check('versionName = "1.0.1"' in (ROOT/'androidApp/build.gradle.kts').read_text() and 'versionCode = 19' in (ROOT/'androidApp/build.gradle.kts').read_text() and 'packageVersion = "1.0.1"' in (ROOT/'desktopApp/build.gradle.kts').read_text() and 'const val VERSION = "1.0.1"' in (ROOT/'shared/src/main/kotlin/com/umovie/core/AppTransfer.kt').read_text(),'Android package, build code, Windows package and shared update version')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    for plat in ['windows','android']:
        mobile=plat=='android';page=browser.new_page(viewport={'width':390 if mobile else 1100,'height':740},has_touch=mobile,is_mobile=mobile);page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.route('http**/*',lambda r:r.abort());page.set_content(html.replace('<head>','<head><script>window.testPlatform='+repr(plat)+';('+mock+')()</script>',1),wait_until='domcontentloaded');page.wait_for_function('App.ready');page.evaluate('Router.reset("settings");Router.push("layoutEditor")');page.click('#layout-live');bar=page.locator('.layout-editor-bar');bar.wait_for();check(page.evaluate('App.info.version')=='1.0.1',plat+' app version displayed from host fixture')
        def drag(loc,dx,dy):
            r=loc.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
            if mobile:
                cdp=page.context.new_cdp_session(page);cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]});
                for i in range(1,9):cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+dx*i/8,'y':y+dy*i/8}]})
                cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});cdp.detach()
            else:
                page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+dx,y+dy,steps=8);page.mouse.up()
            page.wait_for_timeout(450)
        before=bar.bounding_box();drag(bar.locator('.layout-editor-selected'),-45 if mobile else -300,135);after=bar.bounding_box();check(after['y']>before['y']+80 and after['x']<before['x']-15,plat+' drag from arbitrary panel body')
        before=bar.bounding_box();drag(bar.locator('[data-done]'),20,90);after=bar.bounding_box();check(bar.is_visible() and after['y']>before['y']+40,plat+' drag from button without triggering completion')
        # Reset panel so nav targets remain visible.
        page.click('[data-dock]');page.click('[data-all]');check(page.locator('[data-all]').get_attribute('aria-pressed')=='true',plat+' select-all mode enabled')
        nav='#tabbar' if mobile else '#sidebar'
        for n in ['home','history','settings']:
            page.locator(nav+' [data-nav='+n+']').click();check(page.locator(nav+' [data-nav='+n+']').evaluate('n=>n.classList.contains("layout-selected-mark")') and page.evaluate('Router.current.page')=='settings',plat+' continuous selection '+n)
        page.click('[data-layout-mode-select]');check(page.locator('.layout-editor-dropdown [role=option]').count()==4 and page.locator('.layout-editor-bar select').count()==0,plat+' custom display dropdown no native select');page.locator('.layout-editor-dropdown [data-value=text]').click();check(page.locator('[data-layout-mode-select]').evaluate('n=>n.value')=='text',plat+' dropdown selection retained')
        page.click('[data-layout-icon]');check(page.locator('.layout-editor-dropdown [role=option] svg').count()>10,plat+' custom icon preview dropdown');page.locator('.layout-editor-dropdown [data-value=heart]').click();check(page.locator('[data-layout-icon]').evaluate('n=>n.value')=='heart',plat+' custom icon selection')
        page.fill('[data-layout-label-input]','设置测试');page.click('[data-style-apply]');page.wait_for_function('persist.uiLayoutV1 && Object.keys(persist.uiLayoutV1.buttons).length===1');check(page.locator(nav+' [data-nav=settings] .layout-presentation').inner_text()=='设置测试',plat+' apply actual component style')
        page.click('[data-all]');page.locator(nav+' [data-nav=history]').click();check(page.evaluate('Router.current.page')=='history',plat+' disable all mode restores regular navigation');page.click('[data-done]')
        if not mobile:
            page.evaluate('Router.reset("settings");Router.push("shortcuts")');row=page.locator('.shortcut-dual').filter(has_text='实时编辑 · 全选模式');check(row.locator('button').first.inner_text()=='鼠标右键','default right mouse shortcut in real settings');row.locator('button').first.click();page.wait_for_selector('.shortcut-capture');page.keyboard.press('Control+KeyJ');page.wait_for_function('persist["shortcut:layoutSelectAll"]==="Ctrl+KeyJ"');check(row.locator('button').first.inner_text()=='Ctrl+KeyJ','custom shortcut saved via settings');page.evaluate('Router.back();Router.push("layoutEditor")');page.click('#layout-live');page.locator('#sidebar [data-nav=home]').click(button='right');check(page.locator('[data-all]').get_attribute('aria-pressed')=='false','old right mouse binding no longer toggles');page.keyboard.press('Control+KeyJ');check(page.locator('[data-all]').get_attribute('aria-pressed')=='true','new keyboard binding toggles all mode');page.keyboard.press('Control+KeyJ');check(page.locator('[data-all]').get_attribute('aria-pressed')=='false','new binding toggles off');page.evaluate('Settings.set("shortcut:layoutSelectAll","Mouse2")');page.locator('#sidebar [data-nav=home]').click(button='right');check(page.locator('[data-all]').get_attribute('aria-pressed')=='true','right mouse toggles all mode');page.locator('#sidebar [data-nav=home]').click(button='right');check(page.locator('[data-all]').get_attribute('aria-pressed')=='false','right mouse toggles off');page.click('[data-done]');page.locator('#sidebar [data-nav=home]').click(button='right');check(not page.locator('.layout-editor-bar').count(),'shortcut inactive outside editor')
        check(not errors,plat+' no uncaught JS errors '+str(errors));page.close()
    browser.close()
