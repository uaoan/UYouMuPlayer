/* DLNA controller UI. An active remote session outlives the player page. */
var Cast = {
  context:null, deviceId:"", active:false, status:null, request:0,
  direct:function(media){
    if(!media)throw Error("当前线路尚未解析");
    var list=media.variants&&media.variants.length?media.variants:[media];
    for(var i=0;i<list.length;i++){
      var v=typeof list[i]==="string"?{url:list[i]}:list[i];if(!v||v.offline||v.cencKey||v.hlsKey||media.cencKey||media.hlsKey)continue;
      var url=String(v.url||"");if(url.indexOf("//")===0)url="https:"+url;
      var u;try{u=new URL(url);if(!/^https?:$/.test(u.protocol)||u.username||u.password||/^(localhost|127\.|\[::1\])/.test(u.hostname))continue;}catch(_){continue;}
      var same=false;try{same=new URL(media.url).origin===u.origin;}catch(_){}
      var c=Object.assign({},same?media.credentials||{}:{},v.credentials||{}),headers=Object.assign({},same?media.headers||{}:{},v.headers||{});
      if(c.expiresMs&&Number(c.expiresMs)<=Date.now())continue;
      var referer=c.referer||v.referer||media.referer||"",ua=c.userAgent||v.userAgent||media.userAgent||"";
      if(ua)headers["User-Agent"]=ua;if(c.cookie||v.cookie||(same&&media.cookie))headers.Cookie=c.cookie||v.cookie||media.cookie;if(c.origin)headers.Origin=c.origin;
      var playlist=v.playlist||(same&&v.url===media.url&&media.playlist)||"",hls=!!(playlist||v.hls||/hls|mpegurl/i.test(v.type||v.mimeType||"")||/\.m3u8(?:[?#]|$)/i.test(url));
      var relay=!!(referer||Object.keys(headers).length||playlist);
      return {url:url,hls:hls,relay:relay,media:{url:url,referer:referer,headers:headers,playlist:playlist,hls:hls}};
    }
    throw Error("当前线路没有可投屏的普通媒体地址，或需要电视不支持的专用媒体处理。");
  },
  start:function(ctx,index,deviceId,media){
    var self=this,seq=++this.request,c=ctx.chapters[index];if(!c)return Promise.reject(Error("没有该剧集"));
    var cacheId=c.offlineCacheId||(media&&media.offlineCacheId);
    if(ctx.cached&&cacheId)return call("cast.load",{device:deviceId,cacheId:cacheId,title:(ctx.drama.title||ctx.drama.name||"影视")+" · "+(c.title||"第"+(index+1)+"集")}).then(function(s){if(seq!==self.request)return;self.context=Object.assign({},ctx,{index:index,media:null,pauseLocal:null});self.deviceId=s.deviceId||deviceId;self.active=true;self.status=s;if(ctx.pauseLocal)ctx.pauseLocal();return s;});
    var get=media?Promise.resolve(media):call("source.resolve",{source:ctx.source,dramaId:ctx.drama.id,dramaTitle:ctx.drama.title||ctx.drama.name||"",chapter:c,index:index+1});
    return get.then(function(m){if(seq!==self.request)throw Error("投屏请求已取消");var d=self.direct(m);return call("cast.load",{device:deviceId,url:d.url,hls:d.hls,relay:d.relay,media:d.relay?d.media:undefined,title:(ctx.drama.title||ctx.drama.name||"影视")+" · "+(c.title||"第"+(index+1)+"集")});}).then(function(s){if(seq!==self.request)return;self.context=Object.assign({},ctx,{index:index,media:null,pauseLocal:null});self.deviceId=s.deviceId||deviceId;self.active=true;self.status=s;if(ctx.pauseLocal)ctx.pauseLocal();return s;});
  },
  open:function(ctx){
    var self=this,body=el('<div class="cast-panel"><div class="cast-heading"><div class="cast-symbol">'+icon("monitor")+'</div><div><strong>DLNA 投屏</strong><p>在同一 Wi-Fi 下连接支持 DLNA 的电视</p></div></div><div class="cast-content"></div></div>'),content=body.lastChild;
    var live=true,busy=false,polling=false,timer=0,dragging=false,view="";
    var sh=sheet({title:"投屏控制",body:body,forceRight:isDesktop()||document.body.classList.contains("fullscreen-player"),onClose:function(){live=false;clearInterval(timer);}});sh.root.classList.add("episode-side-v3");
    function error(e){toast(e.message||"投屏失败");}
    function run(fn){if(busy)return;busy=true;body.classList.add("cast-busy");Promise.resolve().then(fn).catch(error).finally(function(){busy=false;body.classList.remove("cast-busy");});}
    function command(a,v){return call("cast.command",{action:a,value:v});}
    function discover(){view="discover";content.innerHTML='<div class="cast-message"><div class="spinner"></div>正在查找设备…</div>';run(function(){return call("cast.discover").then(function(devices){if(!live)return;content.replaceChildren();var hint=el('<div class="ps-note">选择设备以开始投屏。普通媒体可通过本机临时中转；电视需支持相应媒体格式。</div>');content.appendChild(hint);if(!devices||!devices.length)content.appendChild(el('<div class="cast-message">没有发现设备，请确认同一局域网及电视投屏功能。</div>'));(devices||[]).forEach(function(d){var b=el('<button class="cast-device">'+icon("monitor")+'<span>'+esc(d.name)+'</span>'+icon("chevRight")+'</button>');b.onclick=function(){if(!ctx){toast("请先从播放器选择影视");return;}run(function(){return self.start(ctx,ctx.index,d.id,ctx.media).then(function(){if(live)control();});});};content.appendChild(b);});var retry=el('<button class="btn btn-block">重新搜索设备</button>');retry.onclick=discover;content.appendChild(retry);}).catch(function(e){if(live){content.innerHTML='<div class="cast-message">'+esc(e.message)+'</div><button class="btn btn-block">重试</button>';content.lastChild.onclick=discover;}throw e;});});}
    function control(){view="control";content.innerHTML='<div class="cast-status"><div class="cast-connected">已连接</div><strong id="cast-device-name"></strong><div id="cast-title"></div></div><div class="cast-progress"><input type="range" min="0" max="1" value="0" step="1" id="cast-progress"><div><span id="cast-pos">00:00</span><span id="cast-dur">00:00</span></div></div><div class="cast-controls"><button class="btn" id="cast-prev">上一集</button><button class="btn btn-primary" id="cast-play">暂停</button><button class="btn" id="cast-next">下一集</button></div><div class="cast-extra"><div class="cast-volume"><span>音量</span><input id="cast-volume" type="range" min="0" max="100" value="50"></div><button class="btn" id="cast-rate">倍速 1x</button><button class="btn" id="cast-episodes">集数</button></div><div class="cast-footer"><button class="btn" id="cast-stop">结束投屏</button><button class="btn" id="cast-other">更换设备</button></div><div class="ps-note" id="cast-note">进度和播放状态由电视实时返回；倍速等功能取决于电视是否支持。</div>';
      var $=function(id){return content.querySelector("#"+id);},progress=$("cast-progress"),volume=$("cast-volume");
      function jump(i){var c=self.context;if(!c||i<0||i>=c.chapters.length){toast("没有更多剧集");return;}run(function(){return self.start(c,i,self.deviceId,null).then(function(){if(live)update(self.status);});});}
      $("cast-prev").onclick=function(){if(self.context)jump(self.context.index-1);};$("cast-next").onclick=function(){if(self.context)jump(self.context.index+1);};
      $("cast-play").onclick=function(){run(function(){return command(self.status&&self.status.state==="PLAYING"?"pause":"play").then(poll);});};
      progress.onpointerdown=function(){dragging=true;};progress.onpointercancel=function(){dragging=false;};progress.oninput=function(){dragging=true;$("cast-pos").textContent=fmtTime(Number(progress.value));};progress.onchange=function(){dragging=false;run(function(){return command("seek",Number(progress.value));});};
      volume.onchange=function(){run(function(){return command("volume",Number(volume.value));});};
      $("cast-rate").onclick=function(){chooseSheet("投屏倍速",[{v:"1/2",label:"0.5x"},{v:"3/4",label:"0.75x"},{v:"1",label:"1x"},{v:"5/4",label:"1.25x"},{v:"3/2",label:"1.5x"},{v:"2",label:"2x"},{v:"3",label:"3x"}],self.status&&self.status.rate||"1",function(v){run(function(){return command("rate",v).then(poll);});});};
      $("cast-episodes").onclick=function(){if(!self.context)return;var b=el('<div class="cast-episode-grid"></div>');self.context.chapters.forEach(function(c,i){var n=el('<button class="chip'+(i===self.context.index?' active':'')+'">'+esc(c.title||c.currentEpisode||i+1)+'</button>');n.onclick=function(){es.close();jump(i);};b.appendChild(n);});var wrap=el('<div></div>');wrap.appendChild(episodeOrderButton(function(){Array.from(b.children).reverse().forEach(function(n){b.appendChild(n);});}));wrap.appendChild(b);var es=sheet({title:"投屏集数",body:wrap,forceRight:isDesktop()||document.body.classList.contains("fullscreen-player")});es.root.classList.add("episode-side-v3");};
      $("cast-stop").onclick=function(){run(function(){return command("stop").then(function(){self.active=false;self.context=null;self.status=null;if(live){content.innerHTML='<div class="cast-message">投屏已结束</div>';var b=el('<button class="btn btn-block">查找设备</button>');b.onclick=discover;content.appendChild(b);view="stopped";}});});};
      $("cast-other").onclick=function(){if(!ctx&&self.context)ctx=self.context;discover();};
      function update(s){if(!live||view!=="control"||!s)return;self.status=s;self.active=!!s.active;$("cast-device-name").textContent=s.device||"投屏设备";$("cast-title").textContent=s.title||"";$("cast-play").textContent=s.state==="PLAYING"?"暂停":"播放";$("cast-rate").textContent="倍速 "+(s.rate||"1")+"x";if(!dragging){progress.max=Math.max(1,Number(s.duration)||0);progress.value=Math.max(0,Number(s.position)||0);$("cast-pos").textContent=fmtTime(Number(s.position)||0);}$("cast-dur").textContent=fmtTime(Number(s.duration)||0);progress.disabled=!(s.duration>0);volume.disabled=!s.volumeSupported;if(s.volume!==undefined&&document.activeElement!==volume)volume.value=s.volume;["cast-prev","cast-next","cast-episodes"].forEach(function(id){$(id).disabled=!self.context;});}
      function poll(){if(!live||view!=="control"||polling)return Promise.resolve();polling=true;return call("cast.status").then(function(s){if(!live||view!=="control")return;if(s&&s.active){update(s);$("cast-note").textContent="进度由设备实时返回。部分电视不支持倍速。";}else{self.active=false;view="stopped";content.innerHTML='<div class="cast-message">当前没有投屏任务</div>';}}).catch(function(e){if(live&&view==="control")$("cast-note").textContent="设备连接暂时异常："+e.message;}).finally(function(){polling=false;});}
      update(self.status);clearInterval(timer);poll();timer=setInterval(poll,1800);
    }
    if(self.active){control();}else if(ctx){discover();}else{content.innerHTML='<div class="cast-message">没有正在投屏的任务，请在播放器点击投屏。</div>';}
  }
};
