/* Optional local EasyPlayerPro SDK adapter. No third-party files are downloaded or bundled. */
var EasyPlayback=(function(){
  var pending=null;
  function load(){
    if(typeof window.EasyPlayerPro==='function')return Promise.resolve();
    if(!App.info.easyPlayerInstalled)return Promise.reject(Error('未安装 EasyPlayerPro SDK。请将官方发行文件放入 engines/easyplayer，入口命名为 EasyPlayerPro.js。'));
    if(!pending)pending=new Promise(function(resolve,reject){
      var script=document.createElement('script');script.src='vendor/easy/EasyPlayerPro.js';var timer=setTimeout(function(){script.remove();reject(Error('EasyPlayer SDK 加载超时'));},10000);
      script.onload=function(){clearTimeout(timer);if(typeof window.EasyPlayerPro==='function')resolve();else reject(Error('SDK 未导出 EasyPlayerPro，请检查发行版本'));};
      script.onerror=function(){clearTimeout(timer);reject(Error('无法加载本地 EasyPlayer SDK'));};document.head.appendChild(script);
    }).catch(function(e){pending=null;throw e;});return pending;
  }
  function open(host,url,mode,notify){
    var sdk=null,closed=false,timer=0,media=null,state={state:2,paused:false,playing:false},node=null;
    function emit(fields){if(closed)return;Object.assign(state,fields||{});notify(Object.assign({},state));}
    function sample(){
      if(closed)return;
      // Only real media duration/position are reported; do not invent timing from SDK events.
      media=node&&node.querySelector('video');if(!media)return;
      var dur=media.duration,buf=0;for(var i=0;i<media.buffered.length;i++)if(media.buffered.start(i)<=media.currentTime&&media.buffered.end(i)>=media.currentTime){buf=media.buffered.end(i);break;}
      emit({duration:isFinite(dur)?dur:0,position:media.currentTime||0,buffered:buf,width:media.videoWidth,height:media.videoHeight,paused:media.paused,playing:!media.paused&&media.readyState>=3,state:media.ended?4:media.readyState>=3?3:2});
    }
    var api={ready:load().then(function(){if(closed)return;node=document.createElement('div');node.className='easy-media-container';host.appendChild(node);
      var config={isLive:false,hasAudio:true,isMute:false,stretch:false,bufferTime:3,loadTimeOut:15,loadTimeReplay:1,isBand:false,btns:{fullscreen:false,screenshot:false,play:false,audio:false,record:false,stretch:false,zoom:false,ptz:false,quality:false},MSE:mode==='mse',WCS:mode==='webcodecs',WASM:mode==='wasm'||mode==='simd',WASMSIMD:mode==='simd',gpuDecoder:mode==='webcodecs'};
      sdk=new window.EasyPlayerPro(node,config);
      if(typeof sdk.on==='function'){sdk.on('error',function(){emit({error:'EasyPlayer 媒体播放失败'});});sdk.on('timeout',function(){emit({error:'EasyPlayer 加载超时'});});sdk.on('play',sample);sdk.on('pause',sample);}
      if(typeof sdk.playback!=='function')throw Error('当前 SDK 无点播接口');var result=sdk.playback(url);timer=setInterval(sample,250);return Promise.resolve(result);
    }),command:function(action,args){args=args||{};if(!sdk)return Promise.reject(Error('EasyPlayer 尚未就绪'));try{var r;switch(action){case 'play':if(media)r=media.play();else throw Error('当前 SDK 未提供可验证的继续点播接口');break;case 'pause':r=sdk.pause();break;case 'seek':r=sdk.seekTime(args.value);break;case 'speed':r=sdk.setRate(args.value);break;case 'volume':if(media)media.volume=args.value;else if(args.value===0)sdk.setMute(true);else throw Error('此解码模式不提供连续音量接口');break;case 'layout':break;}return Promise.resolve(r);}catch(e){return Promise.reject(e);}},close:function(){closed=true;clearInterval(timer);if(sdk)try{sdk.destroy();}catch(e){}sdk=null;if(node)node.remove();}};return api;
  }
  return {open:open};
})();
