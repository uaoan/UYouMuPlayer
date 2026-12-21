/* WebAssembly CPU kernel: synchronous instantiation from packaged bytes (works on file://). */
var FastEnhance=(function(){
 var wasm=null,failed=false;
 function init(){if(wasm)return wasm;if(failed)return null;try{var bytes=Uint8Array.from(atob(EnhanceWasmBytes),function(c){return c.charCodeAt(0);});wasm=new WebAssembly.Instance(new WebAssembly.Module(bytes),{}).exports;return wasm;}catch(_){failed=true;return null;}}
 function run(data,w,h,strength,noise,mode){var mod=init();if(!mod)return false;var n=w*h*4,ptr=Number(mod.__heap_base.value),out=ptr+n,needed=out+n,mem=mod.memory;if(mem.buffer.byteLength<needed)mem.grow(Math.ceil((needed-mem.buffer.byteLength)/65536));var all=new Uint8Array(mem.buffer);all.set(data,ptr);mod.enhance(ptr,out,w,h,strength,noise,mode);data.set(all.subarray(out,out+n));return true;}
 return {run:run,available:function(){return !!init();}};
})();
