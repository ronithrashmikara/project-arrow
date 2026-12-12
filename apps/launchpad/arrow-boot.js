(function(){
  var splash=document.getElementById("arrow-boot-splash");
  if(!splash)return;
  var hide=function(){
    setTimeout(function(){
      splash.classList.add("is-hidden");
      setTimeout(function(){splash.remove()},260);
    },220);
  };
  var root=document.getElementById("root");
  if(!root){
    if(document.querySelector(".workspace"))hide();
    return;
  }
  if(typeof MutationObserver==="undefined")return;
  var observer=new MutationObserver(function(){
    if(Array.prototype.some.call(root.children,function(node){return node!==splash})){
      observer.disconnect();
      hide();
    }
  });
  observer.observe(root,{childList:true});
})();
