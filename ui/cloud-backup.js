/* 优幕云备份中心：登录蓝奏云，备份/覆盖恢复视频源、直播源、历史与收藏。 */
(function(){
  var REGISTER_URL="http://www.lanzou.com/account.php?action=register&USBVPgI0AzJVZgFpXjAAbgVhADY=";
  var PART_DEFS=[
    {k:"sources",label:"视频源",desc:"本地添加的视频源，包括 TVBOX 视频源",icon:"grid"},
    {k:"liveSources",label:"直播源",desc:"本地添加的自定义直播源",icon:"monitor"},
    {k:"history",label:"历史播放",desc:"观看历史与每一集的续播进度",icon:"history"},
    {k:"favorites",label:"我的收藏",desc:"收藏的影视作品",icon:"heart"}
  ];
  function fmtSize(n){n=Number(n)||0;if(n>=1048576)return (n/1048576).toFixed(1)+" MB";if(n>=1024)return (n/1024).toFixed(1)+" KB";return n+" B";}
  function fmtTime(ms){if(!ms)return "";var d=new Date(Number(ms));if(isNaN(d.getTime()))return "";function p(v){return String(v).padStart(2,"0");}return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+" "+p(d.getHours())+":"+p(d.getMinutes());}
  function selectedParts(){var saved=Settings.get("cloudBackupParts",null);var out={};PART_DEFS.forEach(function(p){out[p.k]=!saved||saved[p.k]!==false;});return out;}
  function saveParts(p){Settings.set("cloudBackupParts",p);}
  function partNames(parts){var names=[];PART_DEFS.forEach(function(p){if(parts&&parts[p.k])names.push(p.label);});return names;}
  function applyRestoreRefresh(){
    try{if(window.TvBoxStore){TvBoxStore.data=null;if(window.TvBox)TvBox.configCache={};}}catch(_){}
    try{if(window.HomeCache){HomeCache.cats=null;HomeCache.source=null;HomeCache.data={};}}catch(_){}
    try{if(typeof invalidateSourceHome==="function")invalidateSourceHome();}catch(_){}
    try{if(typeof Events!=="undefined")Events.fire("tvboxChanged",{});}catch(_){}
    try{if(typeof mainTabs!=="undefined"){["home","category"].forEach(function(k){if(mainTabs[k]&&mainTabs[k].root)mainTabs[k].root.__alive=false;delete mainTabs[k];});}}catch(_){}
    try{Router.stack.forEach(function(e){if(e!==Router.current&&e.root&&["home","category","history","favorites","settings"].indexOf(e.page)>=0)e.root.__alive=false;});}catch(_){}
    return call("settings.get",{key:"tvboxV1"}).then(function(v){Settings.data.tvboxV1=v;},function(){});
  }
  function isBackupFile(f){return /\.(zip|json)$/i.test(String((f&&f.name)||""));}
  function overwriteChoiceDlg(count){
    return new Promise(function(resolve){
      var mask=el('<div class="dialog-mask"><div class="dialog cb-conflict-dlg">'+
        '<div class="dialog-title">云端已有备份</div>'+
        '<div class="dialog-body">“优幕云备份”文件夹里已经有 '+count+' 份备份。要覆盖上次的备份，还是另存一份新的？</div>'+
        '<div class="dialog-actions"><button class="btn btn-ghost" data-a="cancel">取消</button><button class="btn" data-a="new">不覆盖，另存一份</button><button class="btn btn-primary" data-a="overwrite">覆盖备份</button></div>'+
        '</div></div>');
      document.getElementById("overlay-root").appendChild(mask);
      function done(v){mask.remove();Overlays=Overlays.filter(function(f){return f!==close;});resolve(v);}
      function close(){done("cancel");}
      Overlays.push(close);
      mask.querySelector('[data-a="cancel"]').onclick=function(){done("cancel");};
      mask.querySelector('[data-a="new"]').onclick=function(){done("new");};
      mask.querySelector('[data-a="overwrite"]').onclick=function(){done("overwrite");};
      mask.addEventListener("click",function(e){if(e.target===mask)done("cancel");});
    });
  }
  Pages.cloudBackup=function(root){
    root.classList.add("cloud-backup-page");
    root.innerHTML='<div class="topbar"><button class="icon-btn" id="cb-back" aria-label="返回">'+icon("back")+'</button><span class="topbar-title">备份中心</span><button class="icon-btn" id="cb-refresh" aria-label="刷新" title="刷新云端备份" hidden>'+icon("refresh")+'</button></div>'+
      '<div class="cb-wrap">'+
        '<section class="cb-hero">'+
          '<div class="cb-hero-glow"></div>'+
          '<div class="cb-hero-icon">'+icon("cloud")+'</div>'+
          '<div class="cb-hero-copy"><span class="cb-hero-kicker">YOUMU CLOUD BACKUP</span><h2>优幕云备份</h2><p>把视频源、直播源、历史播放与收藏保存到蓝奏云，换设备也能一键恢复。</p></div>'+
        '</section>'+
        '<div id="cb-login"></div>'+
        '<div id="cb-dash" hidden>'+
          '<section class="cb-card cb-account" id="cb-account"></section>'+
          '<section class="cb-card cb-auto-card" id="cb-auto-card"></section>'+
          '<section class="cb-card cb-backup-card" id="cb-backup-card"></section>'+
          '<section class="cb-card cb-list-card" id="cb-list-card"></section>'+
        '</div>'+
      '</div>';
    var back=root.querySelector("#cb-back"),refreshBtn=root.querySelector("#cb-refresh"),loginBox=root.querySelector("#cb-login"),dash=root.querySelector("#cb-dash"),accountBox=root.querySelector("#cb-account"),autoBox=root.querySelector("#cb-auto-card"),backupBox=root.querySelector("#cb-backup-card"),listBox=root.querySelector("#cb-list-card");
    var status=null,files=[],listLoading=false,backupBusy=false,restoreBusy="",deleteBusy="",parts=selectedParts(),counts=null;
    back.onclick=function(){Router.back();};
    function toastErr(e){var msg=(e&&e.message)||"操作失败";if(/登录状态已失效|尚未登录|重新登录/.test(msg)){showLogin(msg);}toast(msg);}
    function showLogin(msg){
      var loginError=msg||"";
      dash.hidden=true;refreshBtn.hidden=true;loginBox.hidden=false;autoBox.innerHTML="";
      loginBox.innerHTML='<section class="cb-card cb-login-card">'+
        '<div class="cb-login-head"><div class="cb-login-ico">'+icon("lock")+'</div><div><strong>登录蓝奏云</strong><small>登录后会自动创建“优幕云备份”文件夹</small></div></div>'+
        '<form class="cb-login-form" autocomplete="off">'+
          '<label class="cb-field"><span>蓝奏云账号</span><div class="cb-input-wrap">'+icon("people")+'<input class="text-input cb-input" name="user" type="text" placeholder="手机号 / 用户名" autocomplete="username" spellcheck="false"></div></label>'+
          '<label class="cb-field"><span>密码</span><div class="cb-input-wrap">'+icon("lock")+'<input class="text-input cb-input" name="pass" type="password" placeholder="请输入登录密码" autocomplete="current-password"></div></label>'+
          '<div class="cb-login-error" role="alert" hidden></div>'+
          '<button type="submit" class="btn btn-primary cb-login-submit">'+icon("cloud")+'<span>登录并连接云备份</span></button>'+
        '</form>'+
        '<div class="cb-register"><div class="cb-register-copy"><strong>还没有蓝奏云账号？</strong><small>可前往蓝奏云官网免费注册，再回来登录备份</small></div><button type="button" class="btn cb-register-btn"><span>注册蓝奏云账号</span>'+icon("link")+'</button></div>'+
        '<p class="cb-privacy">'+icon("info")+'<span>账号仅用于本机登录蓝奏云，不会上传到优幕服务器；备份文件只保存在你自己的蓝奏云账号中。</span></p>'+
      '</section>';
      var form=loginBox.querySelector("form"),err=loginBox.querySelector(".cb-login-error"),submit=loginBox.querySelector(".cb-login-submit");
      if(loginError){err.textContent=loginError;err.hidden=false;}
      loginBox.querySelector(".cb-register-btn").onclick=function(){externalLink(REGISTER_URL);};
      form.onsubmit=function(ev){
        ev.preventDefault();var u=form.user.value.trim(),p=form.pass.value;
        if(!u){err.textContent="请输入蓝奏云账号";err.hidden=false;form.user.focus();return;}
        if(!p){err.textContent="请输入登录密码";err.hidden=false;form.pass.focus();return;}
        err.hidden=true;submit.disabled=true;submit.querySelector("span").textContent="正在登录…";
        call("cloudBackup.login",{username:u,password:p}).then(function(s){loginBox.innerHTML="";form=null;status=s;toast("登录成功，已连接优幕云备份");showDash();return loadList();},function(e){err.textContent=e.message||"登录失败";err.hidden=false;submit.disabled=false;submit.querySelector("span").textContent="登录并连接云备份";});
      };
    }
    function showDash(){
      loginBox.innerHTML="";loginBox.hidden=true;dash.hidden=false;refreshBtn.hidden=false;
      accountBox.innerHTML='<div class="cb-account-main"><div class="cb-avatar">'+esc((status.username||"优").charAt(0).toUpperCase())+'</div><div class="cb-account-copy"><strong>'+esc(status.username||"蓝奏云账号")+'</strong><small>已登录蓝奏云 · 云备份文件夹：'+esc(status.folderName||"优幕云备份")+'</small></div><button type="button" class="btn cb-logout">退出登录</button></div>'+
        '<div class="cb-folder-pill">'+icon("folder")+'<span>优幕云备份</span><i></i><span>同名备份将自动覆盖上次文件</span></div>';
      accountBox.querySelector(".cb-logout").onclick=function(){confirmDlg({title:"退出蓝奏云账号？",body:"退出后本地仍保留已有数据，重新登录后可以继续查看和备份。",okText:"退出登录"}).then(function(ok){if(!ok)return;call("cloudBackup.logout").then(function(s){status=s;files=[];showLogin();toast("已退出蓝奏云账号");},toastErr);});};
      paintAuto();paintBackup();paintList();
      call("modules.list").then(function(ms){counts=counts||{};counts.modules=Array.isArray(ms)?ms.length:0;paintBackup();}).catch(function(){});
      call("liveSources.list").then(function(ls){counts=counts||{};counts.live=Array.isArray(ls)?ls.length:0;paintBackup();}).catch(function(){});
    }
    function paintAuto(){
      var on=!!(status&&status.autoBackup);
      autoBox.innerHTML='<div class="cb-card-head"><div class="cb-card-title"><span class="cb-card-ico">'+icon("refresh")+'</span><div><strong>自动备份</strong><small>每次打开软件自动备份历史播放与我的收藏</small></div></div><button type="button" class="cb-switch'+(on?' on':'')+'" role="switch" aria-checked="'+on+'" aria-label="自动备份"><i></i></button></div>'+
        '<div class="cb-auto-note">开启后，每次启动优幕都会检查蓝奏云是否仍在线：在线时自动上传历史播放（含每集续播进度）和我的收藏，并覆盖云端旧备份；如果已经掉线，会弹窗提醒你重新登录。</div>';
      var btn=autoBox.querySelector(".cb-switch");
      btn.onclick=function(){
        if(btn.disabled)return;
        var next=!on;btn.disabled=true;
        call("cloudBackup.setAuto",{enabled:next}).then(function(r){
          if(status)status.autoBackup=!!(r&&r.autoBackup);
          paintAuto();toast(next?"已开启自动备份":"已关闭自动备份");
        },function(e){btn.disabled=false;toastErr(e);});
      };
    }
    function paintBackup(){
      var n=partNames(parts).length;
      backupBox.innerHTML='<div class="cb-card-head"><div class="cb-card-title"><span class="cb-card-ico">'+icon("download")+'</span><div><strong>备份内容</strong><small>选择需要上传到蓝奏云的数据</small></div></div><span class="cb-count-pill">已选 '+n+' 项</span></div>'+
        '<div class="cb-part-list"></div>'+
        '<button type="button" class="btn btn-primary cb-backup-btn">'+icon("cloud")+'<span>'+(backupBusy?"正在上传备份…":"立即备份到蓝奏云")+'</span></button>'+
        '<div class="cb-backup-status" role="status" aria-live="polite"></div>';
      var list=backupBox.querySelector(".cb-part-list");
      PART_DEFS.forEach(function(def){
        var on=!!parts[def.k],countText="";
        if(def.k==="sources"&&counts){var m=counts.modules||0;countText=m?(" · "+m+" 个本地源"):"";}
        if(def.k==="liveSources"&&counts){countText=" · "+(counts.live||0)+" 个";}
        var row=el('<button type="button" class="cb-part'+(on?' selected':'')+'" role="checkbox" aria-checked="'+on+'"><span class="cb-part-check">'+icon("check")+'</span><span class="cb-part-icon">'+icon(def.icon)+'</span><span class="cb-part-copy"><strong>'+def.label+'</strong><small>'+esc(def.desc+countText)+'</small></span></button>');
        row.onclick=function(){if(backupBusy)return;parts[def.k]=!parts[def.k];saveParts(parts);paintBackup();};
        list.appendChild(row);
      });
      var btn=backupBox.querySelector(".cb-backup-btn");btn.disabled=backupBusy||!n;
      var st=backupBox.querySelector(".cb-backup-status");
      if(status.lastBackupAt){st.textContent="上次备份："+fmtTime(status.lastBackupAt)+(partNames(status.lastParts||{}).length?" · "+partNames(status.lastParts).join("、")+" · "+fmtSize(status.lastSize):"");}else st.textContent="还没有备份记录，选择内容后点击上传即可。";
      btn.onclick=doBackup;
    }
    function doBackup(){
      if(backupBusy)return;if(!partNames(parts).length){toast("请至少选择一项备份内容");return;}
      backupBusy=true;paintBackup();
      var st=backupBox.querySelector(".cb-backup-status");if(st)st.textContent="正在检测云端是否已有备份…";
      call("cloudBackup.list").then(function(r){
        var existing=((r&&r.files)||[]).filter(isBackupFile);
        if(!existing.length)return "overwrite";
        return overwriteChoiceDlg(existing.length);
      }).then(function(choice){
        if(choice==="cancel"){backupBusy=false;paintBackup();return;}
        var overwrite=choice!=="new";
        var s=backupBox.querySelector(".cb-backup-status");
        if(s)s.textContent=overwrite?"正在压缩备份包并覆盖云端旧备份，请稍候…":"正在压缩备份包并另存一份新备份，请稍候…";
        return call("cloudBackup.backup",{selected:parts,overwrite:overwrite}).then(function(res){
          backupBusy=false;if(status){status.lastBackupAt=res.lastBackupAt;status.lastParts=res.parts;status.lastSize=res.file&&res.file.sizeBytes||0;}
          toast(overwrite?"备份成功，已覆盖云端备份":"备份成功，已另存一份新备份");paintBackup();return loadList();
        });
      }).catch(function(e){backupBusy=false;paintBackup();var s=backupBox.querySelector(".cb-backup-status");if(s)s.textContent="备份失败："+(e.message||"请稍后重试");toastErr(e);});
    }
    function paintList(){
      if(listLoading){listBox.innerHTML='<div class="cb-card-head"><div class="cb-card-title"><span class="cb-card-ico">'+icon("history")+'</span><div><strong>云端备份</strong><small>正在读取蓝奏云文件夹…</small></div></div></div><div class="cb-list-skeleton"><i></i><i></i></div>';return;}
      var rows="";
      if(!files.length){rows='<div class="cb-empty">'+icon("folder")+'<strong>云端还没有备份</strong><small>选择需要备份的内容，点击“立即备份到蓝奏云”创建第一份备份。</small></div>';}
      else{
        rows=files.map(function(f){
          var isMain=f.name===(status&&status.fileName||"优幕云备份.zip");
          var timeText=isMain&&status.lastBackupAt?fmtTime(status.lastBackupAt):(f.time||"");
          var sub="备份时间："+(timeText||"未知")+" · "+fmtSize(f.sizeBytes||f.size);
          var locked=!!(restoreBusy||deleteBusy);
          return '<article class="cb-file'+(isMain?' main':'')+'" data-file-id="'+esc(f.id)+'"><div class="cb-file-ico">'+icon("folder")+'</div><div class="cb-file-copy"><strong>'+esc(f.name)+'</strong><small>'+esc(sub)+'</small></div><div class="cb-file-actions"><button type="button" class="btn cb-restore-btn" data-id="'+esc(f.id)+'"'+(locked?' disabled':'')+'>'+icon("download")+'<span>'+(restoreBusy===f.id?"恢复中…":"下载并恢复")+'</span></button><button type="button" class="btn cb-delete-btn" data-id="'+esc(f.id)+'" aria-label="删除备份" title="删除备份"'+(locked?' disabled':'')+'>'+icon("trash")+'<span>'+(deleteBusy===f.id?"删除中…":"删除备份")+'</span></button></div></article>';
        }).join("");
      }
      listBox.innerHTML='<div class="cb-card-head"><div class="cb-card-title"><span class="cb-card-ico">'+icon("history")+'</span><div><strong>云端备份</strong><small>下载后自动解压，并覆盖当前本地对应数据</small></div></div><button type="button" class="icon-btn cb-list-refresh" title="刷新列表" aria-label="刷新云端备份列表">'+icon("refresh")+'</button></div><div class="cb-file-list">'+rows+'</div>';
      listBox.querySelector(".cb-list-refresh").onclick=loadList;
      listBox.querySelectorAll(".cb-restore-btn").forEach(function(b){b.onclick=function(){doRestore(b.getAttribute("data-id"));};});
      listBox.querySelectorAll(".cb-delete-btn").forEach(function(b){b.onclick=function(){doDelete(b.getAttribute("data-id"));};});
    }
    function loadList(){
      if(!status||!status.loggedIn)return Promise.resolve();
      listLoading=true;paintList();
      return call("cloudBackup.list").then(function(r){
        listLoading=false;files=(r&&r.files)||[];if(r&&r.lastBackupAt){status.lastBackupAt=r.lastBackupAt;status.lastParts=r.lastParts||{};if(!status.fileName)status.fileName="优幕云备份.zip";}paintList();if(r&&r.lastBackupAt)paintBackup();
      }).catch(function(e){listLoading=false;listBox.innerHTML='<div class="cb-empty">'+icon("alert")+'<strong>读取云端备份失败</strong><small>'+esc(e.message||"请稍后重试")+'</small></div>';toastErr(e);});
    }
    function doRestore(id){
      if(restoreBusy)return;var f=files.find(function(x){return String(x.id)===String(id);});if(!f)return;
      confirmDlg({title:"从云端恢复备份？",body:"将下载“"+f.name+"”，解压后直接覆盖当前本地对应数据（视频源、直播源、历史播放与续播进度、我的收藏）。恢复前会自动保存一份本地观看数据备份。",okText:"下载并覆盖恢复",cancelText:"取消"}).then(function(ok){
        if(!ok)return;restoreBusy=String(id);paintList();
        call("cloudBackup.restore",{fileId:String(id)}).then(function(r){
          restoreBusy="";return applyRestoreRefresh().then(function(){
            var bits=[];if(r.modules)bits.push(r.modules+" 个视频源");if(r.tvbox)bits.push(r.tvbox+" 个 TVBOX 视频源");if(typeof r.liveSources==="number")bits.push(r.liveSources+" 个直播源");if(typeof r.history==="number")bits.push(r.history+" 条历史");if(typeof r.favorites==="number")bits.push(r.favorites+" 条收藏");
            paintList();paintBackup();toast("恢复成功"+(bits.length?"："+bits.join("、"):"")+"，已覆盖本地数据");
          });
        }).catch(function(e){restoreBusy="";paintList();toastErr(e);});
      });
    }
    function doDelete(id){
      if(restoreBusy||deleteBusy)return;var f=files.find(function(x){return String(x.id)===String(id);});if(!f)return;
      confirmDlg({title:"删除云端备份？",body:"将把“"+f.name+"”移入蓝奏云回收站。删除后该份云端备份将不再出现在列表中，本地数据不受影响。",danger:true,okText:"删除备份",cancelText:"取消"}).then(function(ok){
        if(!ok)return;deleteBusy=String(id);paintList();
        call("cloudBackup.delete",{fileId:String(id)}).then(function(){
          deleteBusy="";files=files.filter(function(x){return String(x.id)!==String(id);});paintList();toast("已删除云端备份："+f.name);
          call("cloudBackup.list").then(function(r){files=(r&&r.files)||[];paintList();}).catch(function(){});
        }).catch(function(e){deleteBusy="";paintList();toastErr(e);});
      });
    }
    refreshBtn.onclick=function(){if(!status||!status.loggedIn)return;refreshBtn.classList.add("spinning");loadList().finally(function(){refreshBtn.classList.remove("spinning");});};
    call("cloudBackup.status").then(function(s){
      status=s||{};
      if(status.loggedIn){showDash();loadList();}else{showLogin();}
    }).catch(function(e){showLogin(e.message);});
  };
  var cloudAutoRunning=false;
  window.runCloudAutoBackup=function(){
    if(cloudAutoRunning)return Promise.resolve();
    cloudAutoRunning=true;
    return call("cloudBackup.autoBackup").then(function(r){
      cloudAutoRunning=false;
      if(!r||r.status==="disabled")return;
      if(r.status==="offline"){
        confirmDlg({title:"蓝奏云已掉线",body:"检测到蓝奏云的登录状态已失效，自动备份已暂停。请重新登录蓝奏云账号，继续自动备份历史播放和我的收藏。",okText:"重新登录",cancelText:"稍后再说"}).then(function(ok){
          if(!ok)return;
          if(Router.current&&Router.current.page==="cloudBackup")Router.render(Router.current,false);else Router.push("cloudBackup");
        });
        return;
      }
      if(r.status==="ok")toast("已自动备份历史播放与我的收藏到蓝奏云");
    }).catch(function(e){cloudAutoRunning=false;toast("自动备份失败："+((e&&e.message)||"请稍后重试"));});
  };
})();