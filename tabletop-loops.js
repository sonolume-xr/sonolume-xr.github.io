(() => {
  const comparison = document.querySelector('.tabletop-comparison');
  if (!comparison) return;

  const video = comparison.querySelector('video');
  const tiles = Array.from(comparison.querySelectorAll('canvas'), canvas => canvas.getContext('2d'));
  if (!video.canPlayType('video/webm') || tiles.some(context => !context)) return;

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
    tiles.forEach((context, i) => {
      context.drawImage(video, (i % 2) * width, Math.floor(i / 2) * height, width, height,
        0, 0, context.canvas.width, context.canvas.height);
    });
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
      video.pause();
      return;
    }
    video.play().catch(error => {
      if (error.name !== 'AbortError') comparison.classList.remove('has-frames');
    });
  }

  video.addEventListener('playing', scheduleFrame);
  video.addEventListener('pause', stopDrawing);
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
