import { useEffect, useMemo, useRef } from 'react';
import { buildDoc, useFrameSnap } from './SketchFrame.jsx';

// Runs inside the iframe before p5: window.lensV3, the contract described in prompts/lens_build.system.md.
function bridgeScript(token, overlay) {
  return `(function(){
  var token=${JSON.stringify(token)};
  function post(type,data){ try{ parent.postMessage({__lensV3Lens:token,type:type,data:data},'*'); }catch(e){} }
  function redrawIfStill(){ try{ if(typeof isLooping==='function' && window._renderer && !isLooping()) redraw(); }catch(e){} }
  var lens={
    overlay:${overlay ? 'true' : 'false'}, handGuide:true, tool:null, tools:[], capture:null,
    setTools:function(list){
      lens.tools=(Array.isArray(list)?list:[]).map(function(t){ return {
        id:String(t&&t.id), name:String((t&&(t.name||t.id))||''), hint:String((t&&t.hint)||''),
        node_ids:Array.isArray(t&&t.node_ids)?t.node_ids.map(String):[],
        interaction:t&&t.interaction==='demonstration'?'demonstration':null }; });
      if(!lens.tools.some(function(t){return t.id===lens.tool;})) lens.tool=lens.tools.length?lens.tools[0].id:null;
      post('tools',{tools:lens.tools,tool:lens.tool});
    },
    focus:function(ids){ post('focus',{ids:Array.isArray(ids)?ids.map(String):[]}); }
  };
  // Real hand shapes for guides: 21 MediaPipe points per pose, wrist at 0,0, fingers up (y<0), about 1 unit tall,
  // thumb on the left as the artist's right hand appears in the mirrored camera view.
  var HAND_CONNECTIONS=[[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
  function P(a){ var o=[]; for(var i=0;i<a.length;i+=2) o.push({x:a[i],y:a[i+1],z:0}); return o; }
  var PALM=[0,0, -.12,-.08,-.22,-.18,-.30,-.28,-.37,-.37];
  var OPEN=[-.10,-.42,-.13,-.60,-.15,-.72,-.17,-.83, 0,-.45,0,-.65,0,-.78,0,-.90, .09,-.42,.11,-.60,.12,-.72,.13,-.82, .17,-.36,.21,-.50,.23,-.59,.25,-.67];
  var CURL=[-.10,-.42,-.12,-.52,-.11,-.44,-.09,-.38, 0,-.45,0,-.55,.01,-.47,.01,-.40, .09,-.42,.10,-.51,.10,-.44,.09,-.38, .17,-.36,.19,-.44,.18,-.38,.16,-.33];
  var TUCK=[0,0, -.12,-.08,-.18,-.20,-.12,-.30,-.04,-.34];
  var HAND_POSES={
    open:P(PALM.concat(OPEN)),
    fist:P(TUCK.concat(CURL)),
    point:P(TUCK.concat(OPEN.slice(0,8),CURL.slice(8))),
    pinch:P([0,0, -.12,-.08,-.20,-.20,-.25,-.33,-.22,-.45, -.10,-.42,-.15,-.56,-.20,-.55,-.22,-.47].concat(OPEN.slice(8))),
    flat:P([0,0, -.10,-.10,-.14,-.24,-.16,-.36,-.17,-.46].concat(OPEN.slice(0,2),-.11,-.60,-.11,-.72,-.11,-.83,OPEN.slice(8,16),.09,-.42,.10,-.60,.10,-.72,.10,-.82,.17,-.36,.19,-.50,.20,-.59,.20,-.67))
  };
  lens.hand={
    connections:HAND_CONNECTIONS,
    poses:HAND_POSES,
    // pose('open') or pose('fist','open',t) blends two poses (t 0..1) for a ghost hand that closes and opens.
    pose:function(a,b,t){
      var A=typeof a==='string'?HAND_POSES[a]:a, B=b==null?A:(typeof b==='string'?HAND_POSES[b]:b); t=t==null?0:Math.max(0,Math.min(1,t));
      if(!A) A=HAND_POSES.open; if(!B) B=A;
      return A.map(function(p,i){ var q=B[i]||p; return {x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t,z:0}; });
    },
    // Puts a pose on the canvas: x,y is the wrist, size the hand height in pixels, angle in radians, mirror for the left hand.
    place:function(points,o){
      o=o||{}; var s=o.size||120, c=Math.cos(o.angle||0), n=Math.sin(o.angle||0), m=o.mirror?-1:1;
      return points.map(function(p){ var x=p.x*m*s, y=p.y*s; return {x:(o.x||0)+x*c-y*n, y:(o.y||0)+x*n+y*c, z:p.z||0}; });
    },
    // Maps tracked landmarks (0..1 image coordinates) to canvas pixels.
    fit:function(points,w,h){ return (points||[]).map(function(p){ return {x:p.x*w,y:p.y*h,z:p.z||0}; }); },
    // Draws a hand skeleton in canvas pixels on a 2D context (p5: drawingContext).
    draw:function(ctx,points,o){
      if(!ctx||!points||points.length<21) return; o=o||{};
      ctx.save(); ctx.globalAlpha=o.alpha==null?0.55:o.alpha;
      ctx.strokeStyle=o.color||'#ffffff'; ctx.fillStyle=o.color||'#ffffff'; ctx.lineWidth=o.width||2; ctx.lineCap='round'; ctx.setLineDash(o.dash||[]);
      ctx.beginPath(); HAND_CONNECTIONS.forEach(function(e){ ctx.moveTo(points[e[0]].x,points[e[0]].y); ctx.lineTo(points[e[1]].x,points[e[1]].y); }); ctx.stroke();
      var r=o.joint==null?(o.width||2)*1.4:o.joint;
      if(r>0) points.forEach(function(p){ ctx.beginPath(); ctx.arc(p.x,p.y,r,0,Math.PI*2); ctx.fill(); });
      ctx.restore();
    }
  };
  window.lensV3=lens;
  // Programs restored from history can still use the previous bridge name and events.
  window.lensV2=lens;
  function notifyChange(name){
    window.dispatchEvent(new Event('lensv3:'+name));
    window.dispatchEvent(new Event('lensv2:'+name));
    redrawIfStill();
  }
  // What the artist sets is reported as it changes (autosave), but only after the app's restore, so the program's
  // starting values never overwrite a saved state. restore waits for setup() to assign lens.restore.
  var last=null, saving=false;
  function autosave(){
    if(!saving || typeof lens.capture!=='function') return;
    try{ var s=lens.capture(); var t=s===undefined?null:JSON.stringify(s); if(t!==last){ last=t; post('autosave',t); } }catch(e){}
  }
  function restore(text){
    var tries=0;
    (function attempt(){
      if(text && typeof lens.restore!=='function' && tries++<50) return setTimeout(attempt,100);
      if(text && typeof lens.restore==='function'){ try{ lens.restore(JSON.parse(text)); redrawIfStill(); }catch(e){} }
      // Only changes from here on are reported: a program without restore keeps the saved state until the artist changes something.
      if(!saving){ try{ var s0=typeof lens.capture==='function'?lens.capture():undefined; last=s0===undefined?null:JSON.stringify(s0); }catch(e){} saving=true; setInterval(autosave,700); }
    })();
  }
  // Play / pause for animated programs. "Animated" means the canvas changes while nobody touches it; the app's button
  // calls noLoop()/loop(). While paused, input still draws one frame so the tools keep working.
  var paused=false, animated=false, lastInput=0, lastSig=null, sigInput=0;
  function reportAnim(){ post('anim',{animated:animated,playing:!paused}); }
  // A pause asked before the program is seen to move waits for that (a still program never shows the button).
  var wantPause=false;
  function setPlaying(on){
    wantPause=!on;
    if(!on && !animated){ reportAnim(); return; }
    paused=!on;
    try{ if(window._renderer && typeof draw==='function'){ if(on){ if(!isLooping()) loop(); } else if(isLooping()) noLoop(); } }catch(e){}
    reportAnim();
  }
  function signature(){
    var c=document.querySelector('canvas'); if(!c) return null;
    try{ var t=document.createElement('canvas'); t.width=t.height=12; var g=t.getContext('2d'); g.drawImage(c,0,0,12,12);
      return Array.prototype.join.call(g.getImageData(0,0,12,12).data,','); }catch(e){ return null; }
  }
  ['pointerdown','pointermove','pointerup','wheel','keydown','keyup'].forEach(function(ev){
    window.addEventListener(ev,function(){ lastInput=Date.now(); if(paused){ setTimeout(function(){ try{ if(window._renderer && !isLooping()) redraw(); }catch(e){} },0); } },true);
  });
  setInterval(function(){
    if(!window._renderer || typeof draw!=='function') return;
    if(paused){ try{ if(isLooping()) noLoop(); }catch(e){} return; }
    if(animated) return;
    var looping=false; try{ looping=isLooping(); }catch(e){}
    if(!looping){ lastSig=null; return; }
    var sig=signature(), quiet=Date.now()-lastInput>500 && sigInput===lastInput;
    if(sig && lastSig && sig!==lastSig && quiet){ animated=true; if(wantPause) setPlaying(false); else reportAnim(); }
    lastSig=sig; sigInput=lastInput;
  },400);
  // A finished take keeps playing: its events are replayed in a loop (detail.replay true) until a new take of the
  // same tool starts. Replays follow the artwork's play/pause and run whichever tool is active.
  var takes={}, recordingTake={}, REPLAY_GAP=700, TAKE_CAP=3000;
  function takeInput(d){
    var id=d.toolId;
    if(d.phase==='start'){ stopReplay(id); recordingTake[id]=[d]; return; }
    var rec=recordingTake[id]; if(!rec) return;
    if(d.phase==='move'){ if(rec.length<TAKE_CAP) rec.push(d); return; }
    delete recordingTake[id];
    if(d.phase==='end' && rec.length>1){ rec.push(d); startReplay(id,rec); }
  }
  function stopReplay(id){ var t=takes[id]; if(!t) return; clearTimeout(t.timer); delete takes[id]; }
  function startReplay(id,events){
    var t={events:events,i:0,clock:-REPLAY_GAP,last:Date.now(),timer:null}; takes[id]=t;
    (function tick(){
      if(takes[id]!==t) return;
      var now=Date.now(); if(!paused) t.clock+=now-t.last; t.last=now;
      while(t.clock>=0 && t.i<t.events.length && t.events[t.i].elapsedMs<=t.clock){
        var d=Object.assign({},t.events[t.i++],{replay:true});
        window.dispatchEvent(new CustomEvent('lensv3:hand',{detail:d}));
        redrawIfStill();
      }
      if(t.i>=t.events.length){ t.i=0; t.clock=-REPLAY_GAP; }
      t.timer=setTimeout(tick,30);
    })();
  }
  window.addEventListener('message',function(e){
    var m=e.data; if(e.source!==parent||!m||m.__lensV3LensIn!==token) return;
    if(m.type==='play') setPlaying(!!m.value);
    if(m.type==='tool' && lens.tool!==m.value){ lens.tool=m.value; notifyChange('tool'); }
    if(m.type==='overlay' && lens.overlay!==!!m.value){ lens.overlay=!!m.value; notifyChange('overlay'); }
    if(m.type==='handGuide' && lens.handGuide!==!!m.value){ lens.handGuide=!!m.value; notifyChange('handguide'); }
    if(m.type==='restore') restore(m.value);
    if(m.type==='hand' && m.value && m.value.toolId===lens.tool && lens.tools.some(function(t){
      return t.id===lens.tool && t.interaction==='demonstration';
    })){
      lastInput=Date.now();
      takeInput(m.value);
      window.dispatchEvent(new CustomEvent('lensv3:hand',{detail:m.value}));
      redrawIfStill();
    }
    if(m.type==='capture'){
      var reply;
      try{ var s=typeof lens.capture==='function'?lens.capture():undefined; reply={id:m.value,state:s===undefined?null:JSON.stringify(s)}; }
      catch(err){ reply={id:m.value,error:String((err&&err.message)||err)}; }
      post('state',reply);
    }
  });
})();`;
}

// A lens program in a sandboxed iframe. The app owns the tool buttons and the lens-layer toggle;
// the program reports its tools, what it is pointing at (node ids) and, on request, its captured state.
// savedState: capture() JSON text to restore when the program runs (null: its starting values); onState(text): the state as it changes.
// playing: false pauses an animated program; onAnim(animated, playing): whether it moves on its own, reported once seen.
// onSize / snapRef: as for SketchFrame (the artist can annotate the lens).
export default function LensFrame({ code, overlay, handGuide = true, tool, playing = true, onAnim, onTools, onFocus, onError, captureRef, handInputRef, savedState, onState, onSize, snapRef, className }) {
  const frame = useRef(null);
  const token = useMemo(() => Math.random().toString(36).slice(2), [code]);
  const initial = useRef({ overlay });
  const doc = useMemo(() => buildDoc(code, token, '#f4f3ef', bridgeScript(token, initial.current.overlay)), [code, token]);
  const pending = useRef(null);
  const handlers = useRef({});
  handlers.current = { onTools, onFocus, onError, onState, onAnim, savedState };
  useFrameSnap(token, frame, onSize, snapRef);

  const send = (type, value) => frame.current?.contentWindow?.postMessage({ __lensV3LensIn: token, type, value }, '*');

  useEffect(() => {
    const onMessage = (e) => {
      const m = e.data;
      if (!m || e.source !== frame.current?.contentWindow) return;
      if (m.__lensV3 === token) handlers.current.onError?.(m.message);
      if (m.__lensV3Lens !== token) return;
      if (m.type === 'tools') handlers.current.onTools?.(m.data.tools, m.data.tool);
      if (m.type === 'focus') handlers.current.onFocus?.(m.data.ids);
      if (m.type === 'anim') handlers.current.onAnim?.(m.data.animated, m.data.playing);
      if (m.type === 'autosave') handlers.current.onState?.(m.data, code);
      if (m.type === 'state' && pending.current?.id === m.data.id) pending.current.finish(m.data);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [token]);

  useEffect(() => send('overlay', overlay), [overlay, token]);
  useEffect(() => send('handGuide', handGuide), [handGuide, token]);
  useEffect(() => send('play', playing), [playing, token]);
  useEffect(() => handlers.current.onAnim?.(false, playing), [token]);
  useEffect(() => {
    if (tool) send('tool', tool);
  }, [tool, token]);

  useEffect(() => {
    if (!handInputRef) return;
    handInputRef.current = (input) => send('hand', input);
    return () => { handInputRef.current = null; };
  }, [handInputRef, token]);

  // Asks the running program for what the artist set with its tools.
  useEffect(() => {
    if (!captureRef) return;
    captureRef.current = () =>
      new Promise((resolve) => {
        pending.current?.finish({ error: 'replaced by a newer capture' });
        const id = Math.random().toString(36).slice(2);
        const timer = setTimeout(() => finish({ error: 'the lens did not respond in 5 s' }), 5000);
        function finish(result) {
          clearTimeout(timer);
          if (pending.current?.id === id) pending.current = null;
          resolve(result);
        }
        pending.current = { id, finish };
        send('capture', id);
      });
    return () => {
      captureRef.current = null;
    };
  }, [captureRef, token]);

  return (
    <iframe
      key={token}
      ref={frame}
      title="lens"
      className={className}
      sandbox="allow-scripts"
      srcDoc={doc}
      onLoad={() => {
        send('restore', handlers.current.savedState ?? null);
        send('overlay', overlay);
        send('handGuide', handGuide);
        if (!playing) send('play', false);
        if (tool) send('tool', tool);
      }}
    />
  );
}
