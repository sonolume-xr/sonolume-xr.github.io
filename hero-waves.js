(() => {
  const canvas = document.querySelector('.cover-field');
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;

  const hero = canvas.closest('.hero');
  const orb = hero.querySelector('.cover-orb');
  const orbButton = hero.querySelector('.cover-orb-button');
  const logo = hero.querySelector('.cover-logo');
  const controls = hero.querySelector('.cover-wave-controls');
  const toggle = hero.querySelector('.cover-wave-toggle');
  const staticLight = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active), print');
  // Silhouette of the diorama in sonolume-mark.png, excluding the soft ground shadow.
  const logoOutline = [[512, 275], [812, 447], [812, 572], [512, 746], [209, 574], [209, 447]];
  const padding = 7;
  const depthScale = .68; // Screen projection of distance along the tabletop's depth axis.
  // Each stroke ends at the front. Overlap builds a taper toward the source.
  const trailProfile = [[26, .014], [22, .024], [18, .031], [15, .042],
    [12, .05], [9, .057], [6, .068], [3, .07]];

  let field;
  let visible = false;
  let paused = false;
  let frameId = 0;
  let lastPaint = 0;
  let phase = 0;
  let flash = 0;

  function classifyRay(edges, dx, dy) {
    let enter = 0;
    let leave = 1;
    let inside = true;

    for (const {nx, ny, origin} of edges) {
      const slope = nx * dx + ny * dy;
      inside &&= origin + slope >= 0;
      if (slope > 0) enter = Math.max(enter, -origin / slope);
      else if (slope < 0) leave = Math.min(leave, -origin / slope);
      else if (origin < 0) return 0;
      if (enter > leave) return 0;
    }

    return inside ? 2 : 1;
  }

  function resize() {
    const bounds = hero.getBoundingClientRect();
    if (bounds.width < 1 || bounds.height < 1 || staticLight.matches) return;

    const source = orb.getBoundingClientRect();
    const art = logo.getBoundingClientRect();
    const sourceX = source.left + source.width / 2 - bounds.left;
    const sourceY = source.top + source.height / 2 - bounds.top;
    const artScaleX = art.width / (logo.naturalWidth || Number(logo.getAttribute('width')));
    const artScaleY = art.height / (logo.naturalHeight || Number(logo.getAttribute('height')));
    const outline = logoOutline.map(([x, y]) => [
      art.left - bounds.left + x * artScaleX,
      art.top - bounds.top + y * artScaleY
    ]);
    const edges = outline.map(([x, y], index) => {
      const [nextX, nextY] = outline[(index + 1) % outline.length];
      const nx = y - nextY;
      const ny = nextX - x;
      return {nx, ny, origin:nx * (sourceX - x) + ny * (sourceY - y)};
    });
    const logoClip = new Path2D();
    logoClip.rect(0, 0, bounds.width + 1, bounds.height + 1);
    logoClip.moveTo(...outline[0]);
    for (const point of outline.slice(1)) logoClip.lineTo(...point);
    logoClip.closePath();

    const cell = Math.max(3.5, bounds.width / 250, bounds.height / (150 * depthScale));
    const rowHeight = cell * depthScale;
    const maxLift = 34 * Math.max(.66, Math.min(1, bounds.width / 640));
    const columns = Math.ceil(bounds.width / cell) + 2 * padding + 1;
    // A footprint below the viewport can still project its upper lip into view.
    const rows = Math.ceil((bounds.height + maxLift) / rowHeight) + 2 * padding + 1;
    const direct = new Float32Array(columns * rows);
    const arrival = new Float32Array(direct.length);
    const logoMask = new Uint8Array(direct.length);
    for (let row = 0; row < rows; row++) {
      const dy = (row - padding) * rowHeight - sourceY;
      for (let col = 0; col < columns; col++) {
        const dx = (col - padding) * cell - sourceX;
        const index = row * columns + col;
        direct[index] = Math.hypot(dx, dy / depthScale);
        logoMask[index] = classifyRay(edges, dx, dy);
        arrival[index] = logoMask[index] ? Infinity : direct[index];
      }
    }

    const scale = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.ceil(bounds.width * scale);
    canvas.height = Math.ceil(bounds.height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    field = {
      width:bounds.width, height:bounds.height, columns, rows, cell, rowHeight, maxLift, direct, arrival, logoClip, sourceX, sourceY,
      spacing:Math.max(148, Math.min(338, bounds.width * .25)),
      speed:Math.max(82, Math.min(152, bounds.width * .112))
    };

    solveArrival(logoMask);
    phase = phase % field.spacing || field.spacing * .4;
    paint();
  }

  function solveArrival(logoMask) {
    const {cell, columns, rows, arrival} = field;
    // Extend the unobstructed wavefront into the shadow of the diorama.
    const cellSquared = cell * cell;
    const rowOrders = [[1, rows - 1, 1], [rows - 2, 0, -1]];
    const columnOrders = [[1, columns - 1, 1], [columns - 2, 0, -1]];
    for (let pass = 0; pass < 2; pass++) {
      for (const [firstRow, endRow, rowStep] of rowOrders) {
        for (const [firstCol, endCol, colStep] of columnOrders) {
          for (let row = firstRow; row !== endRow; row += rowStep) {
            for (let col = firstCol; col !== endCol; col += colStep) {
              const index = row * columns + col;
              if (logoMask[index] !== 1) continue;
              const horizontal = Math.min(arrival[index - 1], arrival[index + 1]);
              const vertical = Math.min(arrival[index - columns], arrival[index + columns]);
              const near = Math.min(horizontal, vertical);
              if (!Number.isFinite(near)) continue;
              const difference = Math.abs(horizontal - vertical);
              const value = difference >= cell
                ? near + cell
                : (horizontal + vertical + Math.sqrt(2 * cellSquared - difference * difference)) / 2;
              arrival[index] = Math.min(arrival[index], value);
            }
          }
        }
      }
    }
  }

  function addShellSegment(material, p, q, radius, maxLift) {
    // Raise a translucent lip above the footprint, with a wider visible face on the near side.
    function upperPoint([x, y]) {
      const dx = x - field.sourceX;
      const dy = y - field.sourceY;
      const near = Math.max(0, Math.min(1, .5 + dy / (2 * radius * depthScale)));
      const lift = Math.min(radius * .19, maxLift) * (.32 + .68 * near);
      return [x - dx / radius * lift * .14, y - dy / radius * lift * .14 - lift];
    }
    const upperP = upperPoint(p);
    const upperQ = upperPoint(q);
    material.face.moveTo(...p);
    material.face.lineTo(...q);
    material.face.lineTo(...upperQ);
    material.face.lineTo(...upperP);
    material.face.closePath();
    material.lip.moveTo(...upperP);
    material.lip.lineTo(...upperQ);
  }

  function paint() {
    const {width, height, cell, rowHeight, columns, rows, direct, spacing, arrival, logoClip} = field;
    const scale = Math.max(.66, Math.min(1, width / 640));
    const layers = trailProfile.map(([length, opacity]) => ({
      lag:length * scale / 2, width:length * scale, opacity, warm:new Path2D(), cool:new Path2D()
    }));
    const front = {lag:0, warm:new Path2D(), cool:new Path2D()};
    const shells = {
      warm:{face:new Path2D(), lip:new Path2D(), color:'173, 124, 65', rim:'141, 93, 42'},
      cool:{face:new Path2D(), lip:new Path2D(), color:'92, 145, 168', rim:'58, 108, 132'}
    };
    const contours = [...layers, front];
    const longestLag = layers[0].lag;

    for (let row = padding - 3; row < rows - padding - 1; row++) {
      for (let col = padding - 3; col < columns - padding + 2; col++) {
        const index = row * columns + col;
        const a = arrival[index];
        const b = arrival[index + 1];
        const c = arrival[index + columns + 1];
        const d = arrival[index + columns];
        if (!Number.isFinite(a + b + c + d)) continue;

        const nearest = Math.min(a, b, c, d);
        const farthest = Math.max(a, b, c, d);
        const wave = phase + Math.max(0, Math.ceil((nearest - phase) / spacing)) * spacing;
        if (wave - longestLag >= farthest) continue;

        const x = (col - padding) * cell;
        const y = (row - padding) * rowHeight;
        const delay = Math.max(a - direct[index], b - direct[index + 1],
          c - direct[index + columns + 1], d - direct[index + columns]);
        const diffracted = delay > cell * .9;
        for (const contour of contours) {
          const level = wave - contour.lag;
          if (level <= nearest || level >= farthest) continue;
          const points = [];
          if ((a < level) !== (b < level)) points.push([x + cell * (level - a) / (b - a), y]);
          if ((b < level) !== (c < level)) points.push([x + cell, y + rowHeight * (level - b) / (c - b)]);
          if ((d < level) !== (c < level)) points.push([x + cell * (level - d) / (c - d), y + rowHeight]);
          if ((a < level) !== (d < level)) points.push([x, y + rowHeight * (level - a) / (d - a)]);
          const path = diffracted ? contour.cool : contour.warm;
          for (let i = 0; i + 1 < points.length; i += 2) {
            path.moveTo(...points[i]);
            path.lineTo(...points[i + 1]);
            if (contour === front) {
              addShellSegment(diffracted ? shells.cool : shells.warm, points[i], points[i + 1], wave, field.maxLift);
            }
          }
        }
      }
    }

    context.clearRect(0, 0, width + 1, height + 1);
    context.save();
    context.clip(logoClip, 'evenodd');
    for (const layer of layers) {
      context.lineWidth = layer.width;
      context.strokeStyle = 'rgba(' + shells.warm.color + ', ' + layer.opacity + ')';
      context.stroke(layer.warm);
      context.strokeStyle = 'rgba(' + shells.cool.color + ', ' + layer.opacity + ')';
      context.stroke(layer.cool);
    }
    context.globalAlpha = .85 + .15 * flash;
    for (const [name, material] of Object.entries(shells)) {
      const faceLight = context.createLinearGradient(0, 0, 0, height);
      faceLight.addColorStop(0, 'rgba(' + material.color + ', .025)');
      faceLight.addColorStop(.48, 'rgba(' + material.color + ', .085)');
      faceLight.addColorStop(1, 'rgba(' + material.color + ', .22)');
      context.fillStyle = faceLight;
      context.fill(material.face);
      context.lineWidth = .85 * scale;
      context.strokeStyle = 'rgba(' + material.color + ', .26)';
      context.stroke(material.lip);
      const rimLight = context.createLinearGradient(0, 0, 0, height);
      rimLight.addColorStop(0, 'rgba(' + material.color + ', .29)');
      rimLight.addColorStop(.45, 'rgba(' + material.color + ', .75)');
      rimLight.addColorStop(1, 'rgba(' + material.rim + ', .98)');
      context.lineWidth = 1.75 + .65 * scale;
      context.strokeStyle = rimLight;
      context.stroke(front[name]);
    }
    context.restore();
  }

  function frame(time) {
    const elapsed = time - lastPaint;
    if (elapsed >= 26) {
      const seconds = Math.min(100, elapsed) / 1000;
      phase = (phase + field.speed * seconds) % field.spacing;
      flash = Math.max(0, flash - seconds * 2.4);
      paint();
      lastPaint = time;
    }
    frameId = requestAnimationFrame(frame);
  }

  function updatePlayback() {
    if (!visible || paused || document.hidden || staticLight.matches) {
      cancelAnimationFrame(frameId);
      frameId = 0;
      return;
    }
    if (frameId) return;
    if (!field) resize();
    if (!field) return;
    lastPaint = performance.now();
    frameId = requestAnimationFrame(frame);
  }

  function updateMotion() {
    controls.hidden = staticLight.matches;
    if (!staticLight.matches && visible) resize();
    updatePlayback();
  }

  orbButton.addEventListener('click', () => {
    if (frameId) flash = 1;
  });
  toggle.addEventListener('click', () => {
    paused = !paused;
    toggle.textContent = paused ? '继续声波' : '暂停声波';
    updatePlayback();
  });
  document.addEventListener('visibilitychange', updatePlayback);
  staticLight.addEventListener('change', updateMotion);
  new ResizeObserver(() => {
    if (visible) resize();
    else field = null;
  }).observe(hero);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updatePlayback();
  }).observe(hero);
  updateMotion();
})();
