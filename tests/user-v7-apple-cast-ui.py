"""Apple-only cast UI: simulated discovery failure, retry and manual address fallback."""
from pathlib import Path
import tempfile, subprocess
from playwright.sync_api import sync_playwright
R=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    out=Path(tmp)/'WebUI';subprocess.run(['python3',str(R/'appleShared/prepare-ui.py'),str(out)],check=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);p=b.new_page();p.set_content('<div id="app"><div id="page"></div></div><div id="overlay-root"></div><div id="toast-root"></div>');p.add_style_tag(path=str(out/'app.css'));p.add_script_tag(path=str(out/'core.js'));p.add_script_tag(path=str(out/'cast.js'))
        p.evaluate('''()=>{App.platform='macos';window.requests=[];window.call=(m,p)=>{requests.push([m,p]);if(m==='cast.discover')return Promise.reject(Error('No route to host'));if(m==='cast.manual')return Promise.resolve([{id:'test',name:'测试电视'}]);return Promise.reject(Error(m));};Cast.open({index:0,chapters:[{title:'第1集'}],drama:{title:'测试'}})}''')
        p.get_by_text('No route to host',exact=True).first.wait_for();p.get_by_role('button',name='重新搜索设备').click();p.wait_for_timeout(100);assert p.evaluate('requests.filter(r=>r[0]==="cast.discover").length')==2
        p.get_by_role('button',name='手动输入设备描述地址').click();p.locator('.dialog input').fill('http://192.168.1.20:1400/device.xml');p.get_by_role('button',name='确定',exact=True).click();p.get_by_role('button',name='测试电视').wait_for();assert p.evaluate('requests.find(r=>r[0]==="cast.manual")[1].location')=='http://192.168.1.20:1400/device.xml'
        print('PASS Apple cast failure/retry/manual device dialog (mock bridge)');b.close()
