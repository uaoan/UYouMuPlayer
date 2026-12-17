const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
for(const file of ['ui/core.js','ui/category.js','ui/live.js','ui/data-app.js','ui/lan-transfer.js','ui/pages.js','ui/player.js','ui/cast.js','ui/anime4k.js','shared/src/main/resources/umovie/host_shim.js']) {
  new vm.Script(fs.readFileSync(path.join(root,file),'utf8'),{filename:file});
  console.log('PASS JS syntax:',file);
}
const calls=[];
const ctx=vm.createContext({__sourceId:'fixture',__native:(op,json)=>{
  calls.push([op,JSON.parse(json)]);
  if(op==='fetchPlaylist')return JSON.stringify({playlist:'#EXTM3U\n',url:'https://example.com/media',durationMs:4500});
  if(op==='fetchText')return JSON.stringify({__error:true,status:401,loginRequired:true,message:'登录'});
  return 'null';
}});
vm.runInContext(fs.readFileSync(path.join(root,'shared/src/main/resources/umovie/host_shim.js'),'utf8'),ctx);
assert.equal(vm.runInContext('host.fetchPlaylist({url:"https://example.com/media"}).durationMs',ctx),4500);
assert.equal(calls[0][0],'fetchPlaylist');
assert.equal(vm.runInContext('try{host.fetchText({url:"https://example.com"})}catch(e){e.loginRequired&&e.status===401}',ctx),true);
assert.equal(vm.runInContext('host.chapterId("12","2")',ctx),'fixture:12:2');
console.log('PASS host-shim playlist, error propagation, ID format');
const player=fs.readFileSync(path.join(root,'ui/player.js'),'utf8');
const start=player.indexOf('  function isHls('), end=player.indexOf('  function attach(',start);
const mediaCtx=vm.createContext({});
vm.runInContext(player.slice(start,end),mediaCtx);
assert.equal(vm.runInContext('isHls({url:"https://example.com/play",playlist:"#EXTM3U"})',mediaCtx),true);
assert.equal(vm.runInContext('isHls({url:"https://example.com/movie.mp4"})',mediaCtx),false);
assert.equal(vm.runInContext('variantsOf({url:"a",playlist:"#EXTM3U",referer:"ref",variants:[{url:"a"},{url:"b"}]})[0].playlist',mediaCtx),'#EXTM3U');
assert.equal(vm.runInContext('variantsOf({url:"a",playlist:"#EXTM3U",referer:"ref",variants:[{url:"b"}]})[0].playlist',mediaCtx),undefined);
assert.equal(vm.runInContext('variantsOf({url:"a",referer:"ref",variants:[{url:"b"}]})[0].referer',mediaCtx),'ref');
console.log('PASS playback HLS detection and variant field inheritance');
