(() => {
  const comparison = document.querySelector('.tabletop-comparison');
  if (!comparison) return;

  const video = comparison.querySelector('video');
  const tiles = Array.from(comparison.querySelectorAll('canvas'), canvas => canvas.getContext('2d'));
  if (tiles.some(context => !context)) return;
  const viewer = document.getElementById('viewer');
  const closeup = viewer.querySelector('canvas').getContext('2d');
  const viewerImage = viewer.querySelector('img');

  // The four quadrants are recorded on one timeline, including both listener turns.
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let inView = false;
  let pendingFrame;
  let lastTime = -1;
  const decodeCallback = typeof video.requestVideoFrameCallback === 'function';

  function draw(time) {
    const width = video.videoWidth / 2;
    const height = video.videoHeight / 2;
    if (!width || !height || time === lastTime) return;
    function drawTile(context, i) {
      context.drawImage(video, (i % 2) * width, Math.floor(i / 2) * height, width, height,
        0, 0, context.canvas.width, context.canvas.height);
    }
    tiles.forEach(drawTile);
    if (closeup && viewer.open && viewer.hasAttribute('data-tabletop')) {
      drawTile(closeup, Number(viewer.dataset.tabletop));
      closeup.canvas.hidden = false;
      viewerImage.hidden = true;
    }
    lastTime = time;
    comparison.classList.add('has-frames');
  }

  function scheduleFrame() {
    if (video.paused || pendingFrame !== undefined) return;
    pendingFrame = decodeCallback
      ? video.requestVideoFrameCallback((_, frame) => nextFrame(frame.mediaTime))
      : requestAnimationFrame(() => nextFrame(video.currentTime));
  }

  function nextFrame(time) {
    pendingFrame = undefined;
    if (reducedMotion.matches || document.hidden) {
      updatePlayback();
      return;
    }
    if (video.paused) return;
    draw(time);
    scheduleFrame();
  }

  function stopDrawing() {
    if (pendingFrame === undefined) return;
    if (decodeCallback) video.cancelVideoFrameCallback(pendingFrame);
    else cancelAnimationFrame(pendingFrame);
    pendingFrame = undefined;
  }

  function updatePlayback() {
    if (reducedMotion.matches || !inView || document.hidden) {
      stopDrawing();
      video.pause();
      if (reducedMotion.matches) {
        comparison.classList.remove('has-frames');
        if (closeup) closeup.canvas.hidden = true;
        viewerImage.hidden = false;
      }
      return;
    }
    video.play().catch(error => {
      if (error.name !== 'AbortError') comparison.classList.remove('has-frames');
    });
  }

  function resizeTiles() {
    for (const context of tiles) {
      const canvas = context.canvas;
      const width = Math.max(1, Math.min(1536, Math.ceil(canvas.clientWidth * devicePixelRatio)));
      if (canvas.width !== width) {
        canvas.width = width;
        canvas.height = Math.round(width * 45 / 64);
      }
    }
    lastTime = -1;
    if (!video.paused && video.readyState >= 2) draw(video.currentTime);
  }

  new ResizeObserver(resizeTiles).observe(comparison.querySelector('.tabletop-grid'));
  window.addEventListener('resize', resizeTiles);
  video.addEventListener('playing', scheduleFrame);
  video.addEventListener('pause', () => { if (video.paused) stopDrawing(); });
  video.addEventListener('error', () => {
    stopDrawing();
    comparison.classList.remove('has-frames');
  });
  reducedMotion.addEventListener('change', updatePlayback);
  document.addEventListener('visibilitychange', updatePlayback);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  }).observe(comparison);
})();
