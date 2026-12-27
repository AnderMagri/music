'use strict';
// Equalizer behind the cover art. The levels are worked out from a copy of the song,
// so playback itself is left alone and keeps going with the screen locked.
const Visual = (() => {
  const BARS = 28, LINES = 60, THICK = 3, FPS = 20, RATE = 11025, SIZE = 512;
  const canvas = $('eq'), draw = canvas.getContext('2d'), shown = new Float32Array(LINES);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let levels = null, colors = ['#f26a21', '#b9301a'], job = 0, frame = 0;

  // Loudness of each frequency band (Goertzel), 20 times a second.
  async function analyse(blob) {
    const mine = ++job;
    levels = null;
    try {
      const audioData = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
      const pcm = audioData.getChannelData(0), hop = Math.round(RATE / FPS);
      const out = Array.from({ length: Math.max(0, Math.floor((pcm.length - SIZE) / hop)) }, () => new Float32Array(BARS));
      for (let b = 0; b < BARS; b++) {
        if (mine !== job) return;
        const k = 2 * Math.cos(2 * Math.PI * 60 * Math.pow(4500 / 60, b / (BARS - 1)) / RATE);
        for (let f = 0; f < out.length; f++) {
          let s1 = 0, s2 = 0;
          for (let n = f * hop, end = n + SIZE; n < end; n++) { const s = pcm[n] + k * s1 - s2; s2 = s1; s1 = s; }
          out[f][b] = Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2));
        }
        const sorted = out.map((o) => o[b]).sort((x, y) => x - y), top = sorted[Math.floor(sorted.length * 0.97)] || 1;
        for (const o of out) o[b] = Math.pow(Math.min(1, o[b] / top), 1.4);
        await new Promise((done) => setTimeout(done));   // keep the page responsive
      }
      if (mine === job) levels = out;
    } catch { /* the bars just stay calm */ }
  }

  // The two or three strongest colours of the cover, brightened to show on dark grey.
  function paint(img) {
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    c.width = c.height = 32;
    x.drawImage(img, 0, 0, 32, 32);
    const px = x.getImageData(0, 0, 32, 32).data, hues = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2], max = Math.max(r, g, b), d = max - Math.min(r, g, b);
      if (d < 30 || max < 50) continue;
      const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      const bucket = hues[Math.floor(h * 2) % 12], w = d / 255;
      bucket.w += w; bucket.r += r * w; bucket.g += g * w; bucket.b += b * w;
    }
    const best = hues.filter((h) => h.w > 2).sort((a, b) => b.w - a.w).slice(0, 3);
    colors = best.map((h) => {
      const rgb = [h.r, h.g, h.b].map((v) => v / h.w), lift = Math.max(1, 225 / Math.max(...rgb));
      return `rgb(${rgb.map((v) => Math.round(Math.min(255, v * lift))).join()})`;
    });
    if (!colors.length) colors = ['#d8d8d8', '#777777'];   // black and white cover
    if (colors.length === 1) colors.push(colors[0]);
  }

  function tick() {
    frame = 0;
    const ratio = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const playing = !audio.paused && !still.matches;
    const now = levels && levels[Math.min(levels.length - 1, Math.floor(audio.currentTime * FPS))];
    const fill = draw.createLinearGradient(0, 0, w, 0);
    colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color));
    draw.clearRect(0, 0, w, h);
    draw.fillStyle = fill;
    let moving = playing;
    const bar = THICK * ratio, gap = (w - LINES * bar) / (LINES - 1);
    for (let i = 0; i < LINES; i++) {
      // More lines than measured bands: blend the two nearest ones.
      const at = i / (LINES - 1) * (BARS - 1), low = Math.floor(at), high = Math.min(BARS - 1, low + 1);
      const target = !playing ? 0.04 : now ? now[low] + (now[high] - now[low]) * (at - low) : 0.12 + 0.08 * Math.sin(performance.now() / 400 + i / 4);
      shown[i] += (target - shown[i]) * (target > shown[i] ? 0.45 : 0.12);
      if (Math.abs(target - shown[i]) > 0.01) moving = true;
      const tall = Math.max(bar, shown[i] * h), x = i * (bar + gap);
      draw.beginPath();
      if (draw.roundRect) draw.roundRect(x, (h - tall) / 2, bar, tall, bar / 2);
      else draw.rect(x, (h - tall) / 2, bar, tall);
      draw.fill();
    }
    // Fade the lines out towards their top and bottom.
    const fade = draw.createLinearGradient(0, 0, 0, h);
    [[0, 0], [0.35, 1], [0.65, 1], [1, 0]].forEach(([stop, alpha]) => fade.addColorStop(stop, `rgba(0,0,0,${alpha})`));
    draw.globalCompositeOperation = 'destination-in';
    draw.fillStyle = fade;
    draw.fillRect(0, 0, w, h);
    draw.globalCompositeOperation = 'source-over';
    if (moving && $('now').classList.contains('open')) run();
  }
  const run = () => { if (!frame) frame = requestAnimationFrame(tick); };

  return { analyse, paint, run };
})();
