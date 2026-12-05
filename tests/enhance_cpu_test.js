const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert');
const root=path.resolve(__dirname,'../ui'),c={atob,Uint8Array,WebAssembly};vm.createContext(c);
vm.runInContext(fs.readFileSync(path.join(root,'enhance-wasm.js'),'utf8')+fs.readFileSync(path.join(root,'fast-enhance.js'),'utf8'),c);
function frame(){let a=new Uint8Array(5*5*4).fill(100);for(let i=3;i<a.length;i+=4)a[i]=255;let j=12*4;a[j]=a[j+1]=a[j+2]=140;return a;}
let a=frame();assert(c.FastEnhance.available());assert(c.FastEnhance.run(a,5,5,.5,3,1));let low=a[48];a=frame();assert(c.FastEnhance.run(a,5,5,2,3,1));assert(a[48]>low&&low>140);assert.equal(a[51],255);assert.equal(a[0],100);console.log('PASS WebAssembly CPU kernel changes pixel values with strength:',140,low,a[48]);
