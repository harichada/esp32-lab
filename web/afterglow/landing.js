/* Afterglow landing: the design's script, unchanged apart from asset paths, plus the lab wiring at the end. */

(function(){
var d=document,h=d.documentElement,q=new URLSearchParams(location.search);
h.classList.remove('nojs');h.classList.add('js');
var rm=matchMedia('(prefers-reduced-motion: reduce)').matches;
var mobile=matchMedia('(max-width: 760px), (pointer: coarse)').matches;
var nav=navigator,conn=nav.connection||{};
var low=!!conn.saveData||(nav.deviceMemory&&nav.deviceMemory<=2)||(nav.hardwareConcurrency&&nav.hardwareConcurrency<=2);
/* WebGL with a real GPU only: software renderers (SwiftShader, llvmpipe) get the poster */
function hasGL(){try{var c=d.createElement('canvas'),gl=window.WebGLRenderingContext&&(c.getContext('webgl2')||c.getContext('webgl'));if(!gl)return false;
 var ext=gl.getExtension('WEBGL_debug_renderer_info'),rn=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):'';var lc=gl.getExtension('WEBGL_lose_context');if(lc)lc.loseContext();
 return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(rn);}catch(e){return false;}}
var capture=q.has('capture');
var useGL=!q.has('static')&&(capture||q.has('gl')||(!rm&&!low&&hasGL()));
h.classList.add(useGL?'gl':'static');
if(!useGL||mobile)h.classList.add('no-panels');

/* reveal */
var io='IntersectionObserver' in window?new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target);}});},{threshold:.12}):null;
d.querySelectorAll('.rv').forEach(function(el){if(io&&!capture)io.observe(el);else el.classList.add('in');});

/* stage from scroll: interpolate between section mid-points */
var secs=[].slice.call(d.querySelectorAll('[data-stage]')),mids=[],vh=innerHeight;
function measure(){vh=innerHeight;mids=secs.map(function(s){var r=s.getBoundingClientRect(),top=r.top+scrollY,hh=Math.min(r.height,vh*1.6);return top+Math.min(r.height,vh)/2+(r.height>vh?(r.height-vh)*.5:0);});}
measure();addEventListener('resize',measure);addEventListener('load',measure);
function stage(){var c=scrollY+vh/2;if(c<=mids[0])return 0;for(var i=0;i<mids.length-1;i++){if(c<mids[i+1])return i+(c-mids[i])/(mids[i+1]-mids[i]);}return mids.length-1;}
window.__stage=stage;window.__mids=function(){measure();return mids.slice();};

/* LED clock: Blink toggles every second */
var t0=performance.now();
function now(){return (performance.now()-t0)/1000;}
function ledOn(t){return Math.floor(t)%2===0;}
window.__ledOn=ledOn;

/* HUD */
var $=function(i){return d.getElementById(i)},hSec=$('hSec'),hName=$('hName'),hPct=$('hPct'),hTicks=$('hTicks').children,hLv=$('hLv'),hT=$('hT'),hCam=$('hCam'),hudR=$('hudR'),cS=$('cS');
var names=secs.map(function(s){return s.getAttribute('data-name');}),lastI=-1,lastSide='';
function hud(){var s=stage(),i=Math.round(s);if(i!==lastI){lastI=i;hSec.textContent='0'+(i+1);hName.textContent=names[i];for(var k=0;k<hTicks.length;k++)hTicks[k].className=k<=i?'a':'';var side=secs[i].classList.contains('r')?'side-r':'';if(side!==lastSide){h.classList.toggle('side-r',!!side);lastSide=side;}}
 var max=d.documentElement.scrollHeight-vh;hPct.textContent=Math.round(100*Math.min(1,scrollY/Math.max(1,max)))+'%';}
addEventListener('scroll',hud,{passive:true});hud();

/* code + pin trace + scope */
var lines=[].slice.call(d.querySelectorAll('.code .ln')),log=$('log'),sc=$('scope'),g=sc.getContext('2d'),lastState=null,runVisible=false;
function fmt(t){var m=Math.floor(t/60),s=(t%60);return (m<10?'0':'')+m+':'+(s<10?'0':'')+s.toFixed(3);}
var lastT=-1;
function addLine(k){var on=ledOn(k),li=d.createElement('li');li.innerHTML='<span class="t">'+fmt(k)+'</span><span>GPIO2</span><span class="'+(on?'h':'')+'">'+(on?'HIGH  3.3 V':'LOW   0.0 V')+'</span>';log.appendChild(li);while(log.children.length>4)log.removeChild(log.firstChild);}
function setState(on,t){if(t<lastT){log.innerHTML='';lastT=-1;}for(var k=Math.max(Math.floor(lastT)+1,Math.floor(t)-3);k<=Math.floor(t);k++)addLine(k);lastT=t;
 lines.forEach(function(l){var a=l.getAttribute('data-on'),w=l.getAttribute('data-w');l.classList.toggle('hot',(a!==null&&+a===(on?1:0)&&(t%1)<.25)||(w!==null&&+w===(on?1:0)&&(t%1)>=.25));});
 hLv.textContent=on?'HIGH':'LOW';hudR.classList.toggle('on',on);cS.textContent=on?'HIGH · 3.3 V':'LOW · 0 V';}
function scope(t){var W=sc.width,H=sc.height;g.clearRect(0,0,W,H);g.strokeStyle='rgba(196,210,230,.12)';g.lineWidth=1;for(var x=0;x<W;x+=40){g.beginPath();g.moveTo(x+.5,0);g.lineTo(x+.5,H);g.stroke();}
 g.beginPath();var span=4,px=W/span;for(var x2=0;x2<=W;x2+=2){var tt=t-span+x2/px,on=ledOn(Math.max(0,tt)),y=on?12:H-12;if(x2===0)g.moveTo(x2,y);else g.lineTo(x2,y);}
 g.strokeStyle='#ffb24a';g.lineWidth=2;g.shadowColor='rgba(255,178,74,.8)';g.shadowBlur=8;g.stroke();g.shadowBlur=0;}
for(var k0=3;k0>=0;k0--){}
setState(ledOn(rm?2.5:0),rm?2.5:0);scope(rm?2.5:0);
var rio=io?new IntersectionObserver(function(es){runVisible=es[0].isIntersecting;},{}):null;if(rio)rio.observe($('run'));else runVisible=true;

var tick=function(){var t=capture&&window.__ct!=null?window.__ct:now();hT.textContent=fmt(t).slice(0,7);var on=ledOn(t);setState(on,t);if(runVisible||capture)scope(t);};
if(!rm||capture){(function loop(){tick();if(!useGL)setTimeout(function(){requestAnimationFrame(loop);},100);else requestAnimationFrame(loop);})();}
window.__tick=tick;

/* 3D */
if(!useGL)return;
var cv=$('gl'),api=null;
function camTxt(p){hCam.textContent='X '+p.x.toFixed(2)+' Y '+p.y.toFixed(2)+' Z '+p.z.toFixed(2);}
function boot(){import('../vendor/afterglow/scene.min.js').then(function(m){
 api=m.start({canvas:cv,mobile:mobile,capture:capture,getStage:stage,ledOn:function(t){return ledOn(capture&&window.__ct!=null?window.__ct:now());},
  isVisible:function(){return visible;},onFrame:function(s){camTxt(s.cam);},
  onSlow:function(){h.classList.remove('ready','gl');h.classList.add('static','no-panels');setTimeout(function(){if(api){api.pause();cv.style.display='none';}},1500);},
  panels:mobile?null:[{url:'../img/afterglow/view-2d.webp',w:1000,h:345},{url:'../img/afterglow/view-schematic.webp',w:1000,h:526},{url:'../img/afterglow/view-3d.webp',w:1000,h:660}]});
 window.__h=api;
 requestAnimationFrame(function(){h.classList.add('ready');});
}).catch(function(){h.classList.remove('gl');h.classList.add('static','no-panels');});}
/* pause when the scene is covered by the footer or the tab is hidden */
var visible=true,fio=io?new IntersectionObserver(function(es){var r=es[0];visible=!(r.isIntersecting&&r.intersectionRatio>.95);if(api){visible?api.play():api.pause();}},{threshold:[0,.95,1]}):null;
if(fio)fio.observe(d.querySelector('footer'));
if(capture)boot();else addEventListener('load',function(){(window.requestIdleCallback||setTimeout)(boot,{timeout:1200});});
})();

/* Open Source Box wiring: inside the lab, hand the click to the app instead of reloading it. */
(function(){
 var inLab = window.parent !== window;
 try { inLab = inLab && !!window.parent.AfterglowSkin; } catch (e) { inLab = false; }
 document.addEventListener('click', function(e){
  var a = e.target.closest && e.target.closest('a[data-ag]');
  if (!a || !inLab || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  window.parent.AfterglowSkin.go(a.getAttribute('data-ag'), a.getAttribute('data-ex') || '');
 });
})();
