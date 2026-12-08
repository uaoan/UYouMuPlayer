/* Loaded by Apple targets only, after shared scripts, before startUi. */
(function(){
  var original=preferredPlayerEngine;
  preferredPlayerEngine=function(){return /^(ios|macos)$/.test(App.platform)?'web':original();};
  var originalBar=installWindowBar;
  installWindowBar=function(){if(App.platform==='macos'&&App.info.nativeWindowDecorations)return;return originalBar();};
  var about=Pages.about;
  Pages.about=function(root,p,e){about(root,p,e);if(/^(ios|macos)$/.test(App.platform)){var box=root.querySelector('.about-box');if(box){var walker=document.createTreeWalker(box,NodeFilter.SHOW_TEXT);var n;while(n=walker.nextNode()){if(n.nodeValue.includes('版本 '))n.nodeValue=n.nodeValue.replace(/ · (Windows|Android)/,' · '+(App.platform==='ios'?'iOS':'macOS'));}}}};
  var css=document.createElement('style');css.textContent='body.platform-ios .home-page .tabs,body.platform-ios .home-page .catalog-filter-options{scrollbar-width:none}body.platform-ios .home-page .tabs::-webkit-scrollbar,body.platform-ios .home-page .catalog-filter-options::-webkit-scrollbar{display:none}';document.head.appendChild(css);
})();
