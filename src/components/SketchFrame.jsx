import { useEffect, useMemo, useRef } from 'react';
import p5Url from 'p5/lib/p5.min.js?url';

const P5_SRC = import.meta.env.VITE_SKETCH_P5_URL || new URL(p5Url, window.location.href).href;

export function buildDoc(code, token, background, bridge = '') {
  const safe = code.replace(/<\/script/gi, '<\\/script');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:${background};display:flex;align-items:center;justify-content:center}
canvas{display:block}
</style>
<script>
(function(){
  var token=${JSON.stringify(token)};
  function report(msg){ try{ parent.postMessage({__lensV3:token,message:String(msg)},'*'); }catch(e){} }
  window.addEventListener('error',function(e){ report((e.message||'Error')+(e.lineno?' (line '+e.lineno+')':'')); });
  window.addEventListener('unhandledrejection',function(e){ report('Unhandled promise rejection: '+(e.reason&&e.reason.message||e.reason)); });
  var sent='';
  window.addEventListener('message',function(e){
    var m=e.data; if(!m||m.__lensV3SnapIn!==token) return;
    var c=document.querySelector('canvas'), reply={__lensV3Snap:token,id:m.id};
    try{ if(!c) throw new Error('no canvas yet'); reply.url=c.toDataURL('image/png'); reply.w=window.width; reply.h=window.height; }
    catch(err){ reply.error=String((err&&err.message)||err); }
    parent.postMessage(reply,'*');
  });
  function fit(){
    var c=document.querySelector('canvas');
    if(c && typeof window.width==='number' && window.width>0 && window.height>0){
      var key=window.width+'x'+window.height;
      if(key!==sent){ sent=key; try{ parent.postMessage({__lensV3Size:token,w:window.width,h:window.height},'*'); }catch(e){} }
      var s=Math.min(innerWidth/window.width, innerHeight/window.height);
      var w=Math.floor(window.width*s)+'px', h=Math.floor(window.height*s)+'px';
      if(c.style.width!==w) c.style.width=w;
      if(c.style.height!==h) c.style.height=h;
    }
    requestAnimationFrame(fit);
  }
  requestAnimationFrame(fit);
})();
</script>
${bridge ? `<script>${bridge.replace(/<\/script/gi, '<\\/script')}</script>` : ''}
<script src="${P5_SRC}" crossorigin="anonymous"></script>
</head><body>
<script>
${safe}
</script>
</body></html>`;
}

export function useFrameSnap(token, frame, onSize, snapRef) {
  const sizeHandler = useRef(onSize);
  sizeHandler.current = onSize;
  useEffect(() => {
    const pending = new Map();
    const handler = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.__lensV3Size === token) sizeHandler.current?.(m.w, m.h);
      if (m.__lensV3Snap === token && pending.has(m.id)) pending.get(m.id)(m.error ? { error: m.error } : { url: m.url, w: m.w, h: m.h });
    };
    window.addEventListener('message', handler);
    if (snapRef)
      snapRef.current = () =>
        new Promise((resolve) => {
          const id = Math.random().toString(36).slice(2);
          const timer = setTimeout(() => done({ error: 'the sketch did not respond in 5 s' }), 5000);
          function done(r) {
            clearTimeout(timer);
            pending.delete(id);
            resolve(r);
          }
          pending.set(id, done);
          frame.current?.contentWindow?.postMessage({ __lensV3SnapIn: token, id }, '*');
        });
    return () => {
      window.removeEventListener('message', handler);
      if (snapRef) snapRef.current = null;
    };
  }, [token, snapRef]);
}

export default function SketchFrame({ code, onError, onSize, snapRef, background = '#ffffff', className, title, runKey = 0 }) {
  const token = useMemo(() => Math.random().toString(36).slice(2), [code, runKey]);
  const doc = useMemo(() => (code ? buildDoc(code, token, background) : ''), [code, token, background]);
  const frame = useRef(null);
  useFrameSnap(token, frame, onSize, snapRef);

  useEffect(() => {
    if (!onError) return;
    const handler = (e) => {
      if (e.data && e.data.__lensV3 === token) onError(e.data.message);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [token, onError]);

  if (!code) return <div className={`sketch-empty ${className || ''}`}>no code</div>;
  return <iframe key={token} ref={frame} title={title || 'sketch'} className={className} sandbox="allow-scripts" srcDoc={doc} />;
}
