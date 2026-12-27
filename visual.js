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

  // Up to three colours taken straight from the artwork: its most present, liveliest shades.
  function paint(img) {
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    c.width = c.height = 64;
    x.drawImage(img, 0, 0, 64, 64);
    const px = x.getImageData(0, 0, 64, 64).data, bins = new Map();
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2], max = Math.max(r, g, b);
      if (max < 70) continue;   // too dark to show
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5), bin = bins.get(key) || { n: 0, w: 0, r: 0, g: 0, b: 0 };
      bin.n++; bin.w += 0.08 + Math.pow((max - Math.min(r, g, b)) / max, 2); bin.r += r; bin.g += g; bin.b += b;
      bins.set(key, bin);
    }
    const picked = [];
    for (const bin of [...bins.values()].sort((a, b) => b.w - a.w)) {
      const rgb = [bin.r, bin.g, bin.b].map((v) => v / bin.n);
      if (picked.some((p) => Math.hypot(...p.map((v, k) => v - rgb[k])) < 75)) continue;
      picked.push(rgb);
      if (picked.length === 3) break;
    }
    colors = picked.map((rgb) => {
      const lift = Math.max(1, 170 / Math.max(...rgb));   // only the dark ones are brightened
      return `rgb(${rgb.map((v) => Math.round(Math.min(255, v * lift))).join()})`;
    });
    if (!colors.length) colors = ['#c4c4c4', '#8a8a8a'];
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
    }
    // A soft glow (two wide, faint passes) under the thin lines. Cheaper on phones than a blur.
    for (const [spread, alpha] of [[4, 0.06], [2.2, 0.12], [1, 1]]) {
      const wide = bar * spread;
      draw.globalAlpha = alpha;
      draw.beginPath();
      for (let i = 0; i < LINES; i++) {
        const tall = Math.max(bar, shown[i] * h * 0.94) + wide - bar, x = i * (bar + gap) - (wide - bar) / 2;
        if (draw.roundRect) draw.roundRect(x, (h - tall) / 2, wide, tall, wide / 2);
        else draw.rect(x, (h - tall) / 2, wide, tall);
      }
      draw.fill();
    }
    draw.globalAlpha = 1;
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
