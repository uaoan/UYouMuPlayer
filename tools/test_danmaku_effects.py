"""Actual Chromium UI/gesture regression on Windows and Android layouts, with local fixture video."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]/'ui'
with TemporaryDirectory() as tmp,sync_playwright() as p:
    clip=Path(tmp)/'test.webm'
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:r=24','-t','32','-c:v','libvpx','-an',str(clip)],check=True)
    b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
    for desktop in (True,False):
        page=b.new_page(viewport={'width':1280 if desktop else 390,'height':800 if desktop else 844},has_touch=not desktop,is_mobile=not desktop)
        page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('https://fixture.invalid/**',lambda r:r.fulfill(status=200,content_type='video/webm',headers={'Access-Control-Allow-Origin':'*'},body=clip.read_bytes()))
        page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"><nav id="sidebar"></nav><main id="main"><div id="page" class="page"></div></main><nav id="tabbar"></nav></div><div id="overlay-root"></div><div id="toast-root"></div><div id="dim-layer"></div>')
        page.add_style_tag(path=str(base/'app.css'))
        for name in ['core.js','player.js','pages.js','category.js']:page.add_script_tag(path=str(base/name))
        page.evaluate('''desktop=>{App.platform=desktop?'windows':'android';App.ready=true;document.body.className=desktop?'desktop-shell platform-windows':'platform-android';Settings.data={playerEngine:'web',danmakuOn:true,danmakuArea:1,danmakuFont:18,danmakuTopMargin:12,softwareFrameRate:0};window.calls=[];window.call=(m,v)=>{calls.push([m,v]);if(m==='downloads.play'||m==='source.resolve')return Promise.resolve({url:'https://fixture.invalid/test.webm',hls:false});if(m==='progress.get')return Promise.resolve(null);if(m==='danmaku.fetch')return Promise.resolve([{t:0,text:'第一条测试弹幕',mode:1},{t:0,text:'第二条测试弹幕',mode:1},{t:0,text:'第三条测试弹幕',mode:1}]);return Promise.resolve({});};Router.reset('player',{source:'fixture',drama:{id:'show',title:'测试视频'},chapters:[{id:'ep1',title:'第1集'}],cached:'fixture'});}''',desktop)
        page.wait_for_function('Player.st && Player.st.mediaReady && Player.st.dm.count()===3')
        page.wait_for_function('Player.st.video.currentTime>1.6 && document.querySelectorAll(".danmaku-sprite").length>=2')
        # Video remains playing; select the second lane in unobstructed gesture area.
        page.evaluate('document.querySelector("#stage").classList.remove("ui-on")')
        assert page.locator('.danmaku-sprite').first.evaluate('n=>parseFloat(n.style.top)')>=12
        before=page.locator('.danmaku-sprite').nth(1).evaluate('n=>Number(n.getAnimations()[0].currentTime)')
        page.wait_for_timeout(120)
        assert page.locator('.danmaku-sprite').nth(1).evaluate('n=>Number(n.getAnimations()[0].currentTime)')>before+50
        point=page.locator('.danmaku-sprite .dm-glyph').nth(1).evaluate('n=>{let r=n.getBoundingClientRect(),l=n.closest(".danmaku-compositor").getBoundingClientRect();return {x:Math.min(r.left+r.width/2,l.right-10),y:r.top+r.height/2}}')
        (page.mouse.click if desktop else page.touchscreen.tap)(point['x'],point['y'])
        page.locator('.dm-hit-menu.open').wait_for();assert page.locator('.dm-selected').count()==1
        assert page.locator('.dm-hit-menu.open').evaluate('n=>getComputedStyle(n,"::after").content')!='none'
        assert page.locator('.dm-hit-menu.open').evaluate('n=>n.classList.contains("anchor-below")')
        assert abs(page.locator('.dm-hit-menu.open').evaluate('n=>n.getBoundingClientRect().left+parseFloat(getComputedStyle(n).getPropertyValue("--arrow-x"))')-point['x'])<20
        paused=page.locator('.dm-selected').evaluate('n=>Number(n.getAnimations()[0].currentTime)')
        other=page.locator('.danmaku-sprite:not(.dm-selected)').first.evaluate('n=>Number(n.getAnimations()[0].currentTime)')
        page.wait_for_timeout(180)
        assert abs(page.locator('.dm-selected').evaluate('n=>Number(n.getAnimations()[0].currentTime)')-paused)<3
        assert page.locator('.danmaku-sprite:not(.dm-selected)').first.evaluate('n=>Number(n.getAnimations()[0].currentTime)')>other+70
        assert page.evaluate('!Player.st.video.paused')
        page.locator('.dm-hit-menu.open').get_by_text('复制弹幕',exact=True).click()
        assert page.evaluate('calls.filter(c=>c[0]==="device.copy").at(-1)[1].text')=='第二条测试弹幕'
        assert page.locator('.dm-selected').count()==1
        page.locator('.dm-hit-menu.open').get_by_text('切换动画效果',exact=True).click()
        sub=page.locator('.dm-effect-menu.open');sub.wait_for();assert sub.locator('[data-effect]').count()==10
        sub.locator('[data-effect=wave]').click();page.wait_for_timeout(320)
        assert page.evaluate('Settings.get("danmakuEffect")')=='wave'
        assert page.locator('.dm-selected .dm-glyph').evaluate('n=>n.getAnimations().length')==1
        # A second tap on video dismisses the transparent mask and resumes only the selected comment.
        point2=page.locator('#stage').evaluate('n=>{let r=n.getBoundingClientRect();return {x:r.left+20,y:r.top+r.height-20}}')
        (page.mouse.click if desktop else page.touchscreen.tap)(point2['x'],point2['y'])
        page.wait_for_timeout(350);assert page.locator('.dm-selected').count()==0
        assert page.locator('.dm-hit-menu.open').count()==0
        assert page.locator('.danmaku-sprite',has_text='第二条测试弹幕').evaluate('n=>Number(n.getAnimations()[0].currentTime)')>paused+100
        assert page.evaluate('!Player.st.video.paused')
        # Test all ten effects on currently displayed sprites with no horizontal animation replacement.
        results=page.evaluate('''async()=>{let dm=Player.st.dm,v=Player.st.video;v.pause();v.currentTime=2;dm.seek();await new Promise(r=>setTimeout(r,180));let n=document.querySelector('.danmaku-sprite'),a=n.getAnimations()[0],out=[];for(let e of DanmakuEffects){Settings.set('danmakuEffect',e.id);dm.updateOpts();await new Promise(r=>setTimeout(r,50));let ef=n.firstChild.getAnimations()[0];out.push([e.id,n.getAnimations()[0]===a,e.id==='classic'?!ef:!!ef&&ef.effect.getKeyframes().length>=3]);}return out;}''')
        assert len(results)==10 and all(all(r[1:]) for r in results),results
        page.evaluate('Player.destroy();Router.reset("danmakuSettings")')
        page.get_by_role('button',name='弹幕滚动效果动画',exact=False).click()
        panel=page.locator('.sheet.open .dm-effect-settings');panel.wait_for();assert panel.locator('[data-effect]').count()==10
        panel.locator('[data-effect=wave]').click();slider=panel.locator('input[type=range]');slider.evaluate('e=>{e.value="40";e.dispatchEvent(new Event("input"));e.dispatchEvent(new Event("change"));}')
        panel.locator('[data-effect=pulse]').click();slider.evaluate('e=>{e.value="65";e.dispatchEvent(new Event("input"));e.dispatchEvent(new Event("change"));}')
        panel.locator('[data-effect=wave]').click();assert slider.input_value()=='40'
        assert page.evaluate('Settings.get("danmakuEffectStrengths").pulse===.65 && calls.some(c=>c[0]==="settings.set"&&c[1].key==="danmakuEffectStrengths")')
        assert panel.locator('.dm-effect-preview').evaluate('n=>n.getAnimations({subtree:true}).length===2')
        assert not errors,errors
        print(('Windows' if desktop else 'Android')+': PASS actual video, compositor, top margin, mouse/touch selection, only one frozen, arrow, exact copy payload, ten live effects preserving x animation, click-to-resume, independent strength and preview',flush=True)
        page.close()
    b.close()
