// Essai liquid glass v4 — sans React ni WebGL : on reprend les RESSORTS et les règles de mouvement
// du dépôt bilalgursen/liquid-glass (MIT, engine.ts : SPRINGS, PULL, LIGHT) et on les applique
// en transform/opacité seulement (fluide sur iPhone). Rien du code de l'appli n'est modifié.
(function(){
  var root=document.documentElement, reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  var touch=matchMedia('(pointer: coarse)').matches;
  // Interrupteur OFF : toutes les animations s'arrêtent aussi (pas seulement le style)
  var off=function(){return root.classList.contains('lg-off')};
  // ---- Ressorts (port de stepSpring, engine.ts) ----
  var SP={press:{omega:16,zeta:.6},hoverX:{omega:17,zeta:.42},hoverY:{omega:12,zeta:.34},
    slide:{omega:14,zeta:.75},drag:{omega:40,zeta:.999},release:{omega:12.5,zeta:.42},
    riseX:{omega:13,zeta:.64},riseY:{omega:10.5,zeta:.52},page:{omega:15,zeta:.8}};
  function step(s,target,o,dt){var d=s.x-target,w=o.omega,z=o.zeta;
    if(z>.9995){var b=s.v+w*d,e=Math.exp(-w*dt);s.x=target+(d+b*dt)*e;s.v=(s.v-w*b*dt)*e}
    else{var wd=w*Math.sqrt(1-z*z),b2=(s.v+z*w*d)/wd,e2=Math.exp(-z*w*dt),c=Math.cos(wd*dt),sn=Math.sin(wd*dt),x=(d*c+b2*sn)*e2;s.x=target+x;s.v=e2*wd*(b2*c-d*sn)-z*w*x}
    var k=Math.max(1,Math.abs(target));if(Math.abs(s.x-target)<5e-4*k&&Math.abs(s.v)<.005*k){s.x=target;s.v=0;return false}return true}
  var S=function(x){return{x:x,v:0}};
  var jobs=new Set(),lt=0,running=false;
  function loop(t){var dt=Math.min(.034,lt?(t-lt)/1000:.016);lt=t;jobs.forEach(function(f){if(!f(dt))jobs.delete(f)});
    if(jobs.size)requestAnimationFrame(loop);else{running=false;lt=0}}
  function run(f){jobs.add(f);if(!running){running=true;requestAnimationFrame(loop)}}

  // ---- 1. Page en cours (fond) ----
  var tabs=function(){return Array.prototype.slice.call(document.querySelectorAll('nav.tabs a'))};
  var cur=location.hash.slice(1).split('/')[0]||'accueil'; root.dataset.page=cur;

  // ---- 2. Transition de page (v5 : fondu doux) ----
  var pending=null;
  addEventListener('hashchange',function(){
    var p=location.hash.slice(1).split('/')[0]||'accueil', o=tabs().map(function(a){return a.dataset.tab});
    var i=o.indexOf(p),j=o.indexOf(cur),dir=(i>=0&&j>=0)?Math.sign(i-j):0; var same=p===cur; cur=p; root.dataset.page=p;
    if(reduce||same||off())return;
    pending={dir:dir};
  });
  // v5 : transition douce et calme — simple fondu + très légère montée (6 px), sans mouvement latéral
  function enter(m){
    m.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:240,easing:'cubic-bezier(.22,1,.36,1)'});
  }

  // ---- 3. Pastille d'onglet : ressort « slide », s'étire selon sa vitesse, se laisse traîner au doigt ----
  var pill=null,L={x:S(0),w:S(0),lift:S(1),base:0,top:0,h:0,ready:false,drag:false};
  function target(){var nav=document.querySelector('nav.tabs');if(!nav)return null;var a=nav.querySelector('a[aria-current=page]');return a?{nav:nav,a:a}:null}
  function paintPill(){var sx=1+Math.min(.45,Math.abs(L.x.v)*.0011),lf=L.lift.x;
    var scx=(L.w.x/L.base)*sx*lf, scy=lf/Math.sqrt(sx);
    pill.style.transform='translate('+(L.x.x+L.w.x/2-L.base/2).toFixed(2)+'px,'+L.top+'px) scale('+scx.toFixed(4)+','+scy.toFixed(4)+')'}
  var pillJob=function(dt){var o=L.drag?SP.drag:SP.slide;var a=step(L.x,L.tx,o,dt),b=step(L.w,L.tw,SP.slide,dt),c=step(L.lift,L.drag?1.16:1,SP.press,dt);paintPill();
    if(!a&&!b&&!c)return false;return true};
  function flash(){if(reduce)return;var f=document.createElement('i');f.className='lg-flash';pill.appendChild(f);
    f.animate([{opacity:0},{opacity:1,offset:.15},{opacity:0}],{duration:520,easing:'ease-out'}).onfinish=function(){f.remove()}}
  function placePill(){
    var t=target();if(!t||off()){if(pill)pill.style.opacity=0;L.ready=false;return}
    if(!pill||!t.nav.contains(pill)){pill=document.createElement('span');pill.className='lg-pill';t.nav.prepend(pill);L.ready=false}
    var a=t.a;L.tx=a.offsetLeft;L.tw=a.offsetWidth;L.top=a.offsetTop;
    if(!L.ready||reduce||L.h!==a.offsetHeight){L.base=a.offsetWidth;L.h=a.offsetHeight;pill.style.width=L.base+'px';pill.style.height=L.h+'px';
      L.x=S(L.tx);L.w=S(L.tw);L.ready=true;pill.style.opacity=1;paintPill();return}
    if(L.x.x!==L.tx||L.w.x!==L.tw){L.flash=true;run(pillJob)}
  }
  var app=document.getElementById('app');
  new MutationObserver(function(ms){
    requestAnimationFrame(placePill);
    if(!pending)return;
    for(var i=0;i<ms.length;i++){var t=ms[i].target;if(t.id==='main'&&ms[i].type==='childList'){var d=pending.dir;pending=null;enter(t,d);break}}
  }).observe(app,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-current']});
  addEventListener('resize',function(){L.ready=false;placePill()});
  // traîner la pastille au doigt (comme sur iOS 26), lâcher = l'onglet le plus proche
  var dragStart=null;
  addEventListener('pointerdown',function(e){var nav=e.target.closest&&e.target.closest('nav.tabs');if(!nav||!pill||reduce||off())return;
    dragStart={x:e.clientX,nav:nav,moved:false};
    var a=e.target.closest('a');if(a){L.drag=true;run(pillJob)}},true);
  addEventListener('pointermove',function(e){if(!dragStart)return;var dx=e.clientX-dragStart.x;
    if(!dragStart.moved&&Math.abs(dx)>8)dragStart.moved=true;
    if(dragStart.moved){var r=dragStart.nav.getBoundingClientRect();L.drag=true;
      L.tx=Math.max(4,Math.min(r.width-L.tw-4,e.clientX-r.left-L.tw/2));run(pillJob)}},true);
  addEventListener('pointerup',function(e){if(!dragStart)return;var ds=dragStart;dragStart=null;L.drag=false;
    if(ds.moved){var r=ds.nav.getBoundingClientRect(),cx=L.tx+L.tw/2,best=null,bd=1e9;
      tabs().forEach(function(a){var d=Math.abs(a.offsetLeft+a.offsetWidth/2-cx);if(d<bd){bd=d;best=a}});
      var stop=function(ev){ev.preventDefault();ev.stopImmediatePropagation();removeEventListener('click',stop,true)};
      addEventListener('click',stop,true);setTimeout(function(){removeEventListener('click',stop,true)},400);
      if(best){if(best.getAttribute('aria-current')==='page'){L.tx=best.offsetLeft;L.tw=best.offsetWidth}else location.hash=(best.getAttribute('href')||'#'+best.dataset.tab).replace(/^[^#]*/,'')}}
    run(pillJob)},true);
  addEventListener('pointercancel',function(){if(dragStart){dragStart=null;L.drag=false;placePill();run(pillJob)}},true);

  addEventListener('dragstart',function(e){if(e.target.closest&&e.target.closest('nav.tabs'))e.preventDefault()},true);

  // ---- 4. Boutons : gonflent en tremblant comme une goutte (hoverX/hoverY déphasés),
  //         suivent un peu le doigt tiré (élastique PULL), et reviennent comme du gel ----
  var held=null;
  function rubber(d,reach){var s=Math.sign(d),a=Math.abs(d);return s*reach*(1-1/(a*.55/reach+1))}
  addEventListener('pointerdown',function(e){
    var b=e.target.closest&&e.target.closest('.btn,.seg button');if(!b||reduce||off())return;
    var r=b.getBoundingClientRect();b.style.setProperty('--lx',(e.clientX-r.left)+'px');b.style.setProperty('--ly',(e.clientY-r.top)+'px');
    b.classList.add('lg-press');
    var big=Math.max(r.width,r.height),small=big<=72,reach=small?4+.15*big:Math.min(10,3+.04*big);
    var st=b._lg||(b._lg={sx:S(1),sy:S(1),tx:S(0),ty:S(0)});
    held={b:b,r:r,x0:e.clientX,y0:e.clientY,px:e.clientX,py:e.clientY,reach:reach,small:small,big:big,on:true};
    var me=held;
    run(function(dt){var on=me.on&&held===me, sw=on?(small?1.12:1.05):1;
      var dx=0,dy=0;if(on){if(small){dx=me.px-me.x0;dy=me.py-me.y0}else{dx=Math.max(0,me.px-me.r.right)-Math.max(0,me.r.left-me.px);dy=Math.max(0,me.py-me.r.bottom)-Math.max(0,me.r.top-me.py)}}
      var tx=on?rubber(dx,reach):0,ty=on?rubber(dy,reach):0, o=on?SP.press:SP.release;
      var a=step(st.sx,sw,on?SP.hoverX:SP.release,dt),c=step(st.sy,sw,on?SP.hoverY:{omega:10,zeta:.36},dt),d=step(st.tx,tx,on?SP.press:SP.release,dt),f=step(st.ty,ty,on?SP.press:SP.release,dt);
      var ex=1+Math.min(.12,.5*Math.abs(st.tx.x)/me.r.width), ey=1+Math.min(.12,.5*Math.abs(st.ty.x)/me.r.height);
      b.style.transform='translate('+st.tx.x.toFixed(2)+'px,'+st.ty.x.toFixed(2)+'px) scale('+(st.sx.x*ex/Math.sqrt(ey)).toFixed(4)+','+(st.sy.x*ey/Math.sqrt(ex)).toFixed(4)+')';
      if(!a&&!c&&!d&&!f&&!on){b.style.transform='';return false}return true});
  },true);
  addEventListener('pointermove',function(e){if(!held)return;held.px=e.clientX;held.py=e.clientY;var r=held.b.getBoundingClientRect();
    held.b.style.setProperty('--lx',(e.clientX-r.left)+'px');held.b.style.setProperty('--ly',(e.clientY-r.top)+'px')},true);
  var letGo=function(){if(!held)return;held.on=false;held.b.classList.remove('lg-press');held=null};
  addEventListener('pointerup',letGo,true);addEventListener('pointercancel',letGo,true);

  // ---- 5. Fenêtres : le BOUTON LUI-MÊME devient la fenêtre (comme Popover « Unfold » / Dropdown « Open » de la vidéo) :
  //         pilule du bouton → goutte ronde → fenêtre, qui dépasse un peu sa taille puis se pose (« like jelly set on a plate »).
  //         Fermeture : le chemin inverse, la fenêtre se résorbe dans son bouton.
  var sheet=document.getElementById('sheet'),closing=false,lastTap={x:innerWidth/2,y:innerHeight},lastEl=null,morph=null;
  addEventListener('pointerdown',function(e){lastTap={x:e.clientX,y:e.clientY};lastEl=e.target.closest&&e.target.closest('button,.btn,a,[data-act]')},true);
  var lerp=function(a,b,t){return a+(b-a)*t};
  function geo(p,el){ // rectangles dans le repère de la fenêtre
    var P=p.getBoundingClientRect(),r=el&&el.isConnected?el.getBoundingClientRect():null;
    if(!r||!r.width)r={left:lastTap.x-30,top:lastTap.y-22,width:60,height:44};
    var cl=function(v,lo,hi){return Math.max(lo,Math.min(hi,v))};
    var bw=Math.min(r.width,P.width),bh=Math.min(r.height,P.height*.5);
    var bx=cl(r.left-P.left,0,P.width-bw),by=cl(r.top-P.top,0,P.height-bh);
    var D=Math.min(P.width,P.height)*.42,cx=cl(bx+bw/2,D/2,P.width-D/2),cy=cl(by+bh/2,D/2,P.height-D/2);
    return {W:P.width,H:P.height,B:{x:bx,y:by,w:bw,h:bh,r:bh/2},C:{x:cx-D/2,y:cy-D/2,w:D,h:D,r:D/2},F:{x:0,y:0,w:P.width,h:P.height,r:30}};
  }
  // v8 : fenêtre FLOTTANTE au milieu de l'écran (comme la barre d'onglets). Ouverture organique : une goutte part du bouton,
  // sa POSITION et sa LARGEUR/HAUTEUR suivent chacune leur ressort (hauteur un peu en retard sur la largeur → elle « coule »),
  // elle s'étire dans le sens où elle va ; arrivée, la fenêtre apparaît dedans. Fermeture : le même chemin à l'envers.
  function bodyTone(){var c=getComputedStyle(document.body).color.match(/\d+/g);return c&&(+c[0]+ +c[1]+ +c[2])>380?'#121f3f':'#f8fafd'}
  function btnColor(el){var bg=el&&el.isConnected?getComputedStyle(el).backgroundColor:'';return(!bg||/rgba\(0, 0, 0, 0\)|transparent/.test(bg))?'':bg}
  function makeBlob(color){var blob=document.createElement('div'),tint=document.createElement('i');
    blob.style.cssText='position:fixed;z-index:21;pointer-events:none;left:0;top:0;overflow:hidden;will-change:transform;background:'+bodyTone()+';box-shadow:0 18px 50px rgba(0,10,30,.28),inset 0 1px 0 rgba(255,255,255,.5)';
    tint.style.cssText='position:absolute;inset:0;background:'+(color||'transparent');blob.appendChild(tint);document.body.appendChild(blob);return{blob:blob,tint:tint}}
  function btnRect(el){var r=el&&el.isConnected?el.getBoundingClientRect():null;return r&&r.width?r:{left:lastTap.x-30,top:lastTap.y-22,width:60,height:44}}
  var GOO={pos:{omega:13.5,zeta:.7},w:{omega:15,zeta:.6},h:{omega:11.5,zeta:.55}};
  function drawBlob(B,X,Y,Wd,Ht,tintOp){var vx=X.v,vy=Y.v,sp=Math.sqrt(vx*vx+vy*vy),st=1+Math.min(.18,sp*.00022);
    var w=Math.max(8,Wd.x),h=Math.max(8,Ht.x),ang=Math.atan2(vy,vx);
    var sx=1+(st-1)*Math.abs(Math.cos(ang)),sy=1+(st-1)*Math.abs(Math.sin(ang));sx/=Math.sqrt(sy);sy/=Math.sqrt(sx);
    B.blob.style.width=w+'px';B.blob.style.height=h+'px';B.blob.style.borderRadius=Math.min(h/2,w/2,30)+'px';
    B.blob.style.transform='translate('+(X.x-w/2).toFixed(1)+'px,'+(Y.x-h/2).toFixed(1)+'px) scale('+sx.toFixed(4)+','+sy.toFixed(4)+')';
    B.tint.style.opacity=tintOp.toFixed(3)}
  new MutationObserver(function(){
    if(sheet.hidden)return;var p=sheet.querySelector('.panel');if(!p||p.dataset.lg)return;p.dataset.lg=1;
    if(touch&&document.activeElement&&p.contains(document.activeElement))document.activeElement.blur();
    if(reduce||off())return;
    var el=lastEl,r=btnRect(el),P=p.getBoundingClientRect(),B=makeBlob(btnColor(el));
    var X=S(r.left+r.width/2),Y=S(r.top+r.height/2),Wd=S(r.width),Ht=S(r.height);
    var tx=P.left+P.width/2,ty=P.top+P.height/2,start=Math.hypot(tx-X.x,ty-Y.x)+Math.abs(P.height-r.height)+1;
    p.style.opacity=0;p.classList.add('lg-anim');
    sheet.animate([{backgroundColor:'rgba(0,0,0,0)'},{}],{duration:380,easing:'ease-out'});
    var m={p:p,el:el};morph=m;var shown=false,show=0;
    run(function(dt){if(morph!==m){B.blob.remove();return false}
      var a=step(X,tx,GOO.pos,dt),b=step(Y,ty,GOO.pos,dt),c=step(Wd,P.width,GOO.w,dt),d=step(Ht,P.height,GOO.h,dt);
      var left=(Math.hypot(tx-X.x,ty-Y.x)+Math.abs(P.height-Ht.x))/start, prog=1-Math.min(1,left);
      drawBlob(B,X,Y,Wd,Ht,Math.max(0,Math.min(1,1-(prog-.25)/.45)));
      // la fenêtre apparaît dans la goutte quand elle a presque sa taille, en suivant son léger débordement
      if(prog>.68||show>0)show=Math.min(1,show+dt*7);p.style.opacity=show.toFixed(3);
      p.style.transform='scale('+(Wd.x/P.width).toFixed(4)+','+(Ht.x/P.height).toFixed(4)+')';
      B.blob.style.opacity=(1-show).toFixed(3);
      if(show>=1&&!shown){shown=true;Array.prototype.forEach.call(p.children,function(k,i){k.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:300,delay:i*18,easing:'cubic-bezier(.22,1,.36,1)',fill:'backwards'})})}
      if(!a&&!b&&!c&&!d&&show>=1){B.blob.remove();p.style.opacity='';p.style.transform='';p.scrollLeft=0;p.classList.remove('lg-anim');return false}return true});
  }).observe(sheet,{attributes:true,childList:true});
  sheet.addEventListener('click',function(e){
    if(closing||reduce||off())return;var t=e.target;if(!(t===sheet||t.closest('[data-close]')))return;
    var p=sheet.querySelector('.panel');if(!p)return;e.stopImmediatePropagation();closing=true;
    var el=morph&&morph.p===p?morph.el:null;morph=null;
    var P=p.getBoundingClientRect(),r=btnRect(el),B=makeBlob(btnColor(el));
    var X=S(P.left+P.width/2),Y=S(P.top+P.height/2),Wd=S(P.width),Ht=S(P.height);
    var tx=r.left+r.width/2,ty=r.top+r.height/2,start=Math.hypot(tx-X.x,ty-Y.x)+Math.abs(P.height-r.height)+1;
    p.animate([{opacity:1},{opacity:0}],{duration:110,fill:'forwards'});
    var f=sheet.animate([{},{backgroundColor:'rgba(0,0,0,0)'}],{duration:320,fill:'forwards'}),done=false;
    var fin=function(){if(done)return;done=true;B.blob.remove();t.click();closing=false;f.cancel()};
    var BACK={pos:{omega:15,zeta:.85},w:{omega:17,zeta:.8},h:{omega:14,zeta:.8}};
    run(function(dt){if(done)return false;var a=step(X,tx,BACK.pos,dt),b=step(Y,ty,BACK.pos,dt),c=step(Wd,r.width,BACK.w,dt),d=step(Ht,r.height,BACK.h,dt);
      var left=(Math.hypot(tx-X.x,ty-Y.x)+Math.abs(r.height-Ht.x))/start,prog=1-Math.min(1,left);
      drawBlob(B,X,Y,Wd,Ht,Math.min(1,Math.max(0,(prog-.35)/.4)));
      if(prog>.9)B.blob.style.opacity=((1-prog)*10).toFixed(3);
      if(prog>.97||(!a&&!b&&!c&&!d)){fin();return false}return true});
    setTimeout(fin,900);
  },true);

  // ---- 6. Clavier : la fenêtre remonte au-dessus, le champ touché reste visible ----
  var vv=window.visualViewport;
  if(vv){var fit=function(){root.style.setProperty('--kb',Math.max(0,innerHeight-vv.height-vv.offsetTop)+'px');root.style.setProperty('--vvh',vv.height+'px')};
    vv.addEventListener('resize',fit);vv.addEventListener('scroll',fit);fit()}
  sheet.addEventListener('focusin',function(e){var el=e.target;if(!el.matches('input,select,textarea')||!touch)return;
    setTimeout(function(){if(document.activeElement!==el)return;var p=el.closest('.panel');if(!p||p.classList.contains('lg-anim'))return;
      var r=el.getBoundingClientRect(),vh=vv?vv.height:innerHeight;if(r.bottom>vh-20||r.top<20)p.scrollBy({top:r.top-vh/3,behavior:'smooth'});p.scrollLeft=0},350)});
  requestAnimationFrame(placePill);
})();
