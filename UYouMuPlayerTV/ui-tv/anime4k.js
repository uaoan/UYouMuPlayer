/* Anime4K-lite: WebGL edge-push + refine pipeline (Mode A/B/C, level 1-3) */
var Anime4K = (function () {
  var canvas = null, video = null, gl = null, fallbackCanvas = null, soft = null, backend = "none", lastCpuAt = 0;
  var running = false, raf = 0, inited = false;
  var mode = "A", level = 2, anime = false, sharpen = 0, lastTime = -1, dirty = true, errors = 0;
  var W = 0, H = 0, preference="auto", cpuInterval=33;
  var videoTex = null, fbos = [], progs = {};

  var VS =
    "attribute vec2 p;varying vec2 uv;" +
    "void main(){uv=vec2(p.x*0.5+0.5,p.y*0.5+0.5);gl_Position=vec4(p,0.,1.);}";

  var COPY_FS =
    "precision mediump float;varying vec2 uv;uniform sampler2D t;" +
    "void main(){gl_FragColor=texture2D(t,uv);}";

  var PUSH_FS =
    "precision mediump float;varying vec2 uv;uniform sampler2D t;uniform vec2 px;uniform float str;" +
    "float lum(vec3 c){return dot(c,vec3(0.299,0.587,0.114));}" +
    "void main(){" +
    "vec3 c=texture2D(t,uv).rgb;" +
    "float l=lum(c);" +
    "float tl=lum(texture2D(t,uv+vec2(-px.x,-px.y)).rgb);" +
    "float tc=lum(texture2D(t,uv+vec2(0.,-px.y)).rgb);" +
    "float tr=lum(texture2D(t,uv+vec2(px.x,-px.y)).rgb);" +
    "float ml=lum(texture2D(t,uv+vec2(-px.x,0.)).rgb);" +
    "float mr=lum(texture2D(t,uv+vec2(px.x,0.)).rgb);" +
    "float bl=lum(texture2D(t,uv+vec2(-px.x,px.y)).rgb);" +
    "float bc=lum(texture2D(t,uv+vec2(0.,px.y)).rgb);" +
    "float br=lum(texture2D(t,uv+vec2(px.x,px.y)).rgb);" +
    "float gx=(-tl-2.*ml-bl)+(tr+2.*mr+br);" +
    "float gy=(-tl-2.*tc-tr)+(bl+2.*bc+br);" +
    "float mag=length(vec2(gx,gy));" +
    "vec2 dir=mag>0.001?vec2(gx,gy)/mag:vec2(0.);" +
    "float edge=clamp(mag*2.2,0.,1.);" +
    "vec2 off=dir*px*str*edge;" +
    "vec3 pushed=texture2D(t,uv+off).rgb;" +
    "gl_FragColor=vec4(mix(c,pushed,edge),1.);}";

  var REFINE_FS =
    "precision mediump float;varying vec2 uv;uniform sampler2D t;uniform vec2 px;uniform float str;" +
    "void main(){" +
    "vec3 c=texture2D(t,uv).rgb;" +
    "vec3 b=(texture2D(t,uv+vec2(px.x,0.)).rgb+texture2D(t,uv+vec2(-px.x,0.)).rgb+" +
    "texture2D(t,uv+vec2(0.,px.y)).rgb+texture2D(t,uv+vec2(0.,-px.y)).rgb)*0.25;" +
    "vec3 delta=c-b;float mag=abs(dot(delta,vec3(.299,.587,.114)));float weight=smoothstep(.006,.055,mag);float detail=dot(delta,vec3(.299,.587,.114))*str*weight/(1.+mag*3.5);vec3 sharp=c+vec3(clamp(detail,-.15,.15));" +
    "gl_FragColor=vec4(clamp(sharp,0.,1.),1.);}";

  var DENOISE_FS =
    "precision mediump float;varying vec2 uv;uniform sampler2D t;uniform vec2 px;uniform float str;" +
    "float lum(vec3 c){return dot(c,vec3(0.299,0.587,0.114));}" +
    "void main(){" +
    "vec3 c=texture2D(t,uv).rgb;float l=lum(c);" +
    "vec3 sum=c;float wsum=1.;" +
    "for(int i=-1;i<=1;i++){for(int j=-1;j<=1;j++){" +
    "if(i==0&&j==0)continue;" +
    "vec2 o=vec2(float(i),float(j))*px;" +
    "vec3 s=texture2D(t,uv+o).rgb;" +
    "float w=exp(-abs(lum(s)-l)*14.)*0.6;" +
    "sum+=s*w;wsum+=w;}}" +
    "vec3 dn=sum/wsum;" +
    "gl_FragColor=vec4(mix(c,dn,str),1.);}";

  function compile(vsSrc, fsSrc) {
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    }
    var vs = sh(gl.VERTEX_SHADER, vsSrc), fs = sh(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    var p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    return {
      prog: p,
      p: gl.getAttribLocation(p, "p"),
      t: gl.getUniformLocation(p, "t"),
      px: gl.getUniformLocation(p, "px"),
      str: gl.getUniformLocation(p, "str")
    };
  }

  function makeTarget(w, h) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex: tex, fb: fb };
  }

  function setupTargets() {
    fbos.forEach(function (f) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fb); });
    fbos = [makeTarget(W, H), makeTarget(W, H)];
  }

  var quad = null;
  function drawPass(pr, srcTex, dst, px, str) {
    gl.useProgram(pr.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(pr.p);
    gl.vertexAttribPointer(pr.p, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(pr.t, 0);
    if (pr.px) gl.uniform2f(pr.px, px[0], px[1]);
    if (pr.str) gl.uniform1f(pr.str, str);
    if (dst) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.viewport(0, 0, W, H);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // CPU fallback: genuine unsharp-mask pixels, not a CSS contrast simulation.
  // Cap resolution and cadence to avoid blocking the UI on low-end devices.
  function cpuFrame() {
    var w=fallbackCanvas.width,h=fallbackCanvas.height;
    soft.imageSmoothingEnabled=true;soft.imageSmoothingQuality=Settings.get("superPrecision","balanced")==="smooth"?"medium":"high";
    soft.drawImage(video,0,0,w,h);
    var data=soft.getImageData(0,0,w,h);
    var strength=sharpen/100*2.1+(anime?(0.7+level*.52):0),noise=anime&&mode!=="A"?5:2;
    if(window.FastEnhance&&FastEnhance.run(data.data,w,h,strength,noise,mode==="C"?2:1)){soft.putImageData(data,0,0);api.cpuKernel="wasm";return;}
    api.cpuKernel="js";var src=new Uint8ClampedArray(data.data),dst=data.data;
    for(var y=1;y<h-1;y++)for(var x=1;x<w-1;x++){
      var i=(y*w+x)*4;
      for(var c=0;c<3;c++){
        var j=i+c, v=src[j], b=(src[j-4]+src[j+4]+src[j-w*4]+src[j+w*4])*.25;
        // Modes B/C soften small compression artifacts before edge refinement.
        var delta=v-b;
        if(anime&&mode!=="A"&&Math.abs(delta)<(mode==="B"?5:3)) delta*=.35;
        dst[j]=v+delta*strength*(anime&&mode==="C"?1.2:1);
      }
    }
    soft.putImageData(data,0,0);
  }
  function useCpu() {
    if (!fallbackCanvas) return false;
    try { soft=fallbackCanvas.getContext("2d",{willReadFrequently:true,alpha:false}); } catch(e) {soft=null;}
    if(!soft)return false;
    backend="cpu";api.backend=backend;inited=true;W=H=0;dirty=true;errors=0;lastCpuAt=0;
    return true;
  }
  var frameDeadline=0,frameCap=-1,lastDecoded=-1,qualitySample=null,badWindows=0;
  // On phones, do not sacrifice actual video frames for an optional enhancement pass.
  // The stored enhancement preferences stay intact; the user can enable them again.
  function overloaded(ts){
    if(typeof isDesktop!=="function"||isDesktop()||video.paused||video.seeking||video.readyState<3||!video.getVideoPlaybackQuality){qualitySample=null;badWindows=0;return false;}
    if(qualitySample&&ts-qualitySample.ts<2000)return false;
    var q=video.getVideoPlaybackQuality(),total=q.totalVideoFrames,drop=q.droppedVideoFrames;
    if(!qualitySample||total<qualitySample.total||drop<qualitySample.drop){qualitySample={ts:ts,total:total,drop:drop};badWindows=0;return false;}
    var frames=total-qualitySample.total,lost=drop-qualitySample.drop;
    qualitySample={ts:ts,total:total,drop:drop};
    badWindows=frames>=20&&lost/frames>.15?badWindows+1:0;
    if(badWindows<2)return false;
    api.stop();if(api.onOverload)api.onOverload();return true;
  }
  function frame(ts) {
    raf = 0;
    if (!running) return;
    if(overloaded(ts))return;
    var cap=typeof softwareFrameRate==='function'?softwareFrameRate():0;
    if(cap!==frameCap){frameCap=cap;frameDeadline=ts;}
    if(cap){if(!dirty&&ts+.25<frameDeadline){raf=requestAnimationFrame(frame);return;}var step=1000/cap;if(ts-frameDeadline>step*4)frameDeadline=ts;frameDeadline+=Math.max(1,Math.floor((ts-frameDeadline+.25)/step)+1)*step;}
    // Avoid re-uploading the same decoded frame on a high-refresh display.
    var decoded=-1;try{if(video.getVideoPlaybackQuality)decoded=video.getVideoPlaybackQuality().totalVideoFrames;}catch(_){}
    if(!dirty&&decoded>0&&decoded===lastDecoded){raf=requestAnimationFrame(frame);return;}
    if (video.readyState >= 2 && video.videoWidth > 0 && W > 0 && (dirty || video.currentTime !== lastTime)) {
      try {
        if(backend==="cpu"){
          var now=performance.now();
          if(!dirty&&now-lastCpuAt<cpuInterval){raf=requestAnimationFrame(frame);return;}
          lastCpuAt=now;cpuFrame();cpuInterval=Math.max(33,Math.min(140,(performance.now()-now)*2));lastTime=video.currentTime;lastDecoded=decoded;dirty=false;errors=0;if(api.onFrame)api.onFrame();
          raf=requestAnimationFrame(frame);return;
        }
        gl.bindTexture(gl.TEXTURE_2D, videoTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        if(gl.getError()!==gl.NO_ERROR) throw new Error("video texture upload failed");
        var vpx = [1 / video.videoWidth, 1 / video.videoHeight];
        var strength = 0.45 + level * 0.22;
        var src = videoTex;
        if (anime && (mode === "B" || mode === "C")) {
          drawPass(progs.denoise, src, fbos[0], vpx, mode === "C" ? 0.5 : 0.65);
          src = fbos[0].tex;
        }
        if (anime) { drawPass(progs.push, src, fbos[1], vpx, strength); src = fbos[1].tex; }
        if (anime && mode === "C") {
          drawPass(progs.push, src, fbos[0], vpx, strength * 0.6);
          src = fbos[0].tex;
        }
        drawPass(progs.refine, src, null, anime ? [1 / W, 1 / H] : vpx, (anime ? 0.8 + level * 0.55 : 0) + sharpen/100*2.1);
        if(gl.getError()!==gl.NO_ERROR) throw new Error("shader render failed");
        lastTime=video.currentTime;lastDecoded=decoded; dirty=false; errors=0; if(api.onFrame) api.onFrame();
      } catch(e) { if(++errors>=3){
        api.stop();
        if(backend==="webgl"&&preference!=="gpu"&&useCpu()){if(api.onFallback)api.onFallback();return;}
        if(api.onError)api.onError(e);return;
      } }
    }
    raf = requestAnimationFrame(frame);
  }

  var api = {
    backend: "none",
    init: function (cv, vd, cpuCv, prefer) {
      prefer=prefer||"auto";if (inited && canvas === cv && preference===prefer) return true;
      api.stop();preference=prefer;
      if(gl){try{fbos.forEach(function(f){gl.deleteTexture(f.tex);gl.deleteFramebuffer(f.fb);});Object.keys(progs).forEach(function(k){if(progs[k])gl.deleteProgram(progs[k].prog);});if(videoTex)gl.deleteTexture(videoTex);if(quad)gl.deleteBuffer(quad);}catch(e){}}
      fbos=[]; W=H=0; inited=false; canvas = cv; video = vd; fallbackCanvas=cpuCv; backend="none"; api.backend=backend; soft=null;
      if(preference==="cpu")return useCpu();
      gl = canvas.getContext("webgl", { premultipliedAlpha: false, antialias: false, powerPreference: "high-performance" }) ||
        canvas.getContext("experimental-webgl");
      if (!gl) return preference!=="gpu"&&useCpu();
      progs.copy = compile(VS, COPY_FS);
      progs.push = compile(VS, PUSH_FS);
      progs.refine = compile(VS, REFINE_FS);
      progs.denoise = compile(VS, DENOISE_FS);
      if (!progs.push || !progs.refine || !progs.denoise) return preference!=="gpu"&&useCpu();
      quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      videoTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, videoTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      inited = true; backend="webgl"; api.backend=backend;
      return true;
    },
    setOptions: function (m, l, enabled, sharp) {
      anime=!!enabled; sharpen=Math.max(0,Math.min(100,Number(sharp)||0)); dirty=true;
      mode = m || "A";
      level = Math.max(1, Math.min(3, l || 2));
    },
    resize: function (w, h, dpr) {
      if (!inited || !canvas) return;
      var precision=Settings.get("superPrecision","balanced"),cap=Settings.get("superCap","auto");
      var maxH=cap==="2160"?2160:cap==="1440"?1440:(precision==="quality"?1440:1080),maxW=maxH*16/9;
      var factor=precision==="smooth"?.8:precision==="quality"?2:1.25;
      var isFast=window.FastEnhance&&FastEnhance.available();
      var cpuMax=precision==="smooth"?480:precision==="quality"?1080:720;if(typeof isDesktop==="function"&&!isDesktop())cpuMax=Math.min(cpuMax,480);if(!isFast)cpuMax=360;
      var cpuFactor=anime?[1,1.25,1.5,2][level]:1;
      var cpuScale=Math.min(Math.max(1,dpr)*cpuFactor,cpuMax*16/9/Math.max(1,w),cpuMax/Math.max(1,h));
      var scale=backend==="cpu"?cpuScale:Math.min(Math.max(1,dpr)*factor*(anime?1+level*.18:1),2.5,maxW/Math.max(1,w),maxH/Math.max(1,h));
      var nw=Math.max(2,Math.round(w*scale)), nh=Math.max(2,Math.round(h*scale));
      if(nw===W && nh===H) return; W=nw;H=nh;dirty=true;
      if(backend==="cpu"){fallbackCanvas.width=W;fallbackCanvas.height=H;}else{canvas.width=W;canvas.height=H;setupTargets();}
    },
    start: function () {
      if (!inited || running) return;
      running = true; dirty=true; errors=0; lastTime=-1;lastDecoded=-1;frameDeadline=0;frameCap=-1;qualitySample=null;badWindows=0;
      raf = requestAnimationFrame(frame);
    },
    stop: function () {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  return api;
})();