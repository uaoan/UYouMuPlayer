"""Browser-only regression: scrollbar behavior, shared Apple UI, versions and assets."""
from pathlib import Path
import tempfile, subprocess, plistlib, zipfile, re
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    out=Path(tmp)/'WebUI';subprocess.run(['python3',str(R/'appleShared/prepare-ui.py'),str(out)],check=True)
    assert (out/'youmu.svg').read_bytes()==(R/'ui/youmu.svg').read_bytes()
    for f in out.glob('*.js'):subprocess.run(['node','--check',str(f)],check=True)
    assert 'var original=preferredPlayerEngine' in (out/'index.html').read_text()
    for platform in ['ios','macOS']:
        p=R/(platform+'App');info=plistlib.loads((p/'Info.plist').read_bytes());assert info['CFBundleShortVersionString']=='$(MARKETING_VERSION)';assert 'MARKETING_VERSION = 1.0.6;' in (p/'YouMu.xcodeproj/project.pbxproj').read_text()
    print('PASS Apple build copies real shared UI and applies Apple-only adapter; both Xcode versions are 1.0.6',flush=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);p=b.new_page(viewport={'width':390,'height':844});p.set_content('<div class="home-page"><div class="catalog-nav"><div class="tabs" id="cats" style="width:160px;max-width:160px;overflow-x:auto;display:flex"><div style="flex:none;width:900px;height:40px">分类筛选</div></div></div></div>');p.add_style_tag(path=str(R/'ui/app.css'))
        p.evaluate('document.body.className="platform-android"');assert p.locator('#cats').evaluate('(e)=>getComputedStyle(e).scrollbarWidth')=='none';assert p.locator('#cats').evaluate('(e)=>getComputedStyle(e,"::-webkit-scrollbar").display')=='none';assert p.locator('#cats').evaluate('(e)=>{e.scrollLeft=200;return e.scrollLeft}')==200
        p.set_content('<div class="category-filter-controls horizontal" style="display:flex;width:160px"><div class="chips"><div style="flex:none;width:900px;height:40px">分类筛选</div></div></div>');p.add_style_tag(path=str(R/"ui/app.css"));p.evaluate('document.body.className="platform-windows desktop-shell"');assert p.locator('.chips').evaluate('(e)=>getComputedStyle(e,"::-webkit-scrollbar").display')=='block';print('PASS Android horizontal scrollbar hidden; list remains scrollable; Windows unaffected by added selector',flush=True)
        p.set_content('<div id="app"><nav class="sidebar" id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar" class="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>');p.add_style_tag(path=str(out/'app.css'))
        for f in ['core.js','pages.js']:p.add_script_tag(path=str(out/f))
        p.add_script_tag(path=str(R/'appleShared/apple-adapter.js'))
        p.evaluate('''()=>{App.platform='ios';App.info={version:'1.0.6'};document.body.className='platform-ios';Pages.about(document.querySelector('#page'))}''');assert p.get_by_text('版本 1.0.6 · iOS',exact=True).is_visible();assert p.evaluate('preferredPlayerEngine()')=='web';assert p.locator('#sidebar').evaluate('(e)=>getComputedStyle(e).display')=='none'
        p.evaluate('''()=>{App.platform='macos';App.info={version:'1.0.6',nativeWindowDecorations:true};document.body.className='platform-macos';Pages.about(document.querySelector('#page'));installWindowBar()}''');assert p.get_by_text('版本 1.0.6 · macOS',exact=True).is_visible();assert p.evaluate('preferredPlayerEngine()')=='web';assert p.evaluate('isDesktop()');print('PASS iOS mobile and macOS desktop shared UI platform label, playback engine, navigation style (browser mock)',flush=True);b.close()
