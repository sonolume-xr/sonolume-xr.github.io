// The four virtual rooms use the colour and depth captured by ScenePreviewBaker.
// A window projects the wireframe directly for the passthrough room.
(() => {
  const dock = document.querySelector('.scene-dock');
  const textures = JSON.parse(document.getElementById('scene-textures').textContent);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (n, max) => Math.max(0, Math.min(max, n));
  function drawWire(ctx, width, height, x, y) {
    ctx.fillStyle = '#292c30';
    ctx.fillRect(0, 0, width, height);
    const project = ([px, py, pz]) => [
      width * .5 + (px - x * .4) / pz * width * .64,
      height * .4 - (py - 1.35 - y * .18) / pz * width * .64
    ];
    function line(start, end) {
      ctx.moveTo(...project(start));
      ctx.lineTo(...project(end));
    }
    const near = 1.15, far = 4.6, edge = 1.6, ceiling = 2.4;
    ctx.lineWidth = Math.max(.9, width / 250);
    ctx.strokeStyle = '#646970';
    ctx.beginPath();
    for (let z = near + .4; z < far; z += .48) line([-edge, 0, z], [edge, 0, z]);
    for (let col = -3; col <= 3; col++) line([col * .4, 0, near], [col * .4, 0, far]);
    ctx.stroke();
    const back = [[-edge,0,far],[edge,0,far],[edge,ceiling,far],[-edge,ceiling,far]];
    ctx.beginPath();
    back.forEach(([px,py,pz], i) => {
      line([px,py,pz], back[(i+1)%4]);
      line([px,py,pz], [px,py,near]);
    });
    ctx.strokeStyle = '#d0d2d1'; ctx.stroke();
    ctx.beginPath();
    [[0,0,3.05],[.26,0,2.45],[0,0,2.62],[-.26,0,2.45]].forEach((pt,i) => {
      if (i) ctx.lineTo(...project(pt)); else ctx.moveTo(...project(pt));
    });
    ctx.closePath(); ctx.fillStyle = '#e9e5db'; ctx.fill();
  }
  async function readTexture(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight / 2;
    const surface = document.createElement('canvas');
    surface.width = w; surface.height = h * 2;
    const ctx = surface.getContext('2d', {willReadFrequently:true});
    ctx.drawImage(img, 0, 0);
    const color = ctx.getImageData(0, 0, w, h).data;
    const gray = ctx.getImageData(0, h, w, h).data;
    const depth = new Float32Array(w*h);
    for (let i=0; i<depth.length; i++) depth[i] = gray[i*4] / 255 - .45;
    return {w,h,color,depth};
  }
  function shade(tex, frame, x, y) {
    const {w,h,color,depth} = tex;
    const fw = frame.width, fh = frame.height, pixels = frame.data;
    const strideX = .9*w/fw, strideY = .9*h/fh;
    let ox = x*.072, oy = y*.072;
    const k = Math.min(1,.045/(Math.hypot(ox,oy) || 1));
    ox *= k*w; oy *= k*h;
    for (let row=0, dst=0; row<fh; row++) {
      const v = (row+.5)*strideY+.05*h-.5;
      for (let col=0; col<fw; col++,dst+=4) {
        const u = (col+.5)*strideX+.05*w-.5;
        let px=u, py=v;
        for (let j=0;j<5;j++) {
          const d = depth[Math.round(py)*w+Math.round(px)];
          px=u-ox*d; py=v-oy*d;
        }
        const ix=Math.floor(px), iy=Math.floor(py), fx=px-ix, fy=py-iy;
        const a=4*(iy*w+ix), b=a+w*4;
        for (let ch=0;ch<3;ch++) {
          const top=color[a+ch]*(1-fx)+color[a+4+ch]*fx;
          const bottom=color[b+ch]*(1-fx)+color[b+4+ch]*fx;
          pixels[dst+ch]=top*(1-fy)+bottom*fy;
        }
        pixels[dst+3]=255;
      }
    }
  }
  for (const label of dock.querySelectorAll('label')) {
    const cv = label.querySelector('canvas');
    const ctx = cv.getContext('2d', {alpha:false});
    if (!ctx) continue;
    let texture, x=0, y=0, queued=false;
    const wire = label.dataset.scene === 'tracked';
    const frame = ctx.createImageData(cv.width,cv.height);
    function draw() {
      queued=false;
      if (wire) drawWire(ctx,cv.width,cv.height,x,y);
      else if (texture) {shade(texture,frame,x,y);ctx.putImageData(frame,0,0);}
      else return;
      cv.style.opacity=1;
    }
    function aim(nx,ny) {
      x=reduced.matches ? 0 : nx; y=reduced.matches ? 0 : ny;
      if (!queued) {queued=true;requestAnimationFrame(draw);}
    }
    function point(e) {
      const r=cv.getBoundingClientRect();
      aim(clamp((e.clientX-r.left)/r.width,1)*2-1,clamp((e.clientY-r.top)/r.height,1)*2-1);
    }
    cv.addEventListener('pointermove',point);
    cv.addEventListener('pointerdown',point);
    cv.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')aim(0,0);});
    cv.addEventListener('pointercancel',()=>aim(0,0));
    reduced.addEventListener('change',()=>aim(0,0));
    if (wire) draw();
    else readTexture(textures[label.dataset.scene]).then(t=>{texture=t;draw();}).catch(()=>{ /* The static room preview is already visible. */ });
  }
})();
