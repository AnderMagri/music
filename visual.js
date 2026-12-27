'use strict';
// Equalizer behind the cover art. The levels are worked out from a copy of the song,
// so playback itself is left alone and keeps going with the screen locked.
const Visual = (() => {
  const BARS = 28, LINES = 60, THICK = 3, FPS = 20, RATE = 11025, SIZE = 512;
  const canvas = $('eq'), draw = canvas.getContext('2d'), shown = new Float32Array(LINES);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let levels = null, colors = ['#f26a21', '#e4571f', '#d5461c', '#c73a1b', '#b9301a'], job = 0, frame = 0;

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

  // Five harmonious colours from the brightest hues in the artwork, never white or grey.
  function paint(img) {
    const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    c.width = c.height = 64;
    x.drawImage(img, 0, 0, 64, 64);
    const px = x.getImageData(0, 0, 64, 64).data;
    const bins = Array.from({ length: 36 }, (_, i) => ({ i, n: 0, w: 0, r: 0, g: 0, b: 0 }));   // 10° of hue each
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2], max = Math.max(r, g, b), d = max - Math.min(r, g, b);
      if (max < 70 || d / max < 0.3) continue;   // too dark, or close to white or grey
      const hue = ((max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360;
      const bin = bins[Math.floor(hue / 10)], w = Math.pow(max / 255, 3) * (d / max);   // brighter counts for much more
      bin.n++; bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
    }
    // Harmony rule: one colour family. The leading hue sets the key, and only hues within
    // 30° of it may join (analogous colours), all at the same strength and brightness.
    const score = (bin) => bin.w / bin.n * Math.pow(bin.n, 0.25);   // mostly brightness, a little amount
    const usable = bins.filter((bin) => bin.n >= 4);
    let found = [[200, 200, 200], [180, 180, 180], [160, 160, 160], [145, 145, 145], [130, 130, 130]];
    if (usable.length) {
      const key = usable.reduce((p, q) => (score(q) > score(p) ? q : p));
      const family = usable.map((bin) => ({ bin, off: (bin.i - key.i + 54) % 36 - 18 })).filter((f) => Math.abs(f.off) <= 3);
      let low = Math.min(...family.map((f) => f.off)) * 10, high = Math.max(...family.map((f) => f.off)) * 10;
      const room = Math.max(0, 30 - (high - low)) / 2;   // a narrow family still needs to read as a gradient
      low -= room; high += room;
      let sat = 0, weight = 0;
      for (const { bin } of family) { sat += (1 - Math.min(bin.r, bin.g, bin.b) / Math.max(bin.r, bin.g, bin.b)) * bin.w; weight += bin.w; }
      sat = Math.min(0.75, Math.max(0.45, sat / weight));
      found = [0, 1, 2, 3, 4].map((k) => {
        const hue = (key.i * 10 + 5 + low + (high - low) * k / 4 + 360) % 360;
        return [5, 3, 1].map((n) => { const t = (n + hue / 60) % 6; return 255 * (1 - sat * Math.max(0, Math.min(t, 4 - t, 1))); });
      });
    }
    colors = found.map((rgb) => `rgb(${rgb.map(Math.round).join()})`);
    $('now').style.setProperty('--tint', colors[2]);   // the faint wash behind the cover
  }

  function tick() {
    frame = 0;
    const ratio = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const playing = !audio.paused && !still.matches;
    const now = levels && levels[Math.min(levels.length - 1, Math.floor(audio.currentTime * FPS))];
    const fill = draw.createLinearGradient(0, 0, w, 0);
    // The cover hides the middle, so all the colours are laid out over the two sides that show.
    const side = Math.min(0.5, Math.max(0.15, (w - $('cover').offsetWidth * ratio) / 2 / w));
    [0, side / 2, side, 1 - side / 2, 1].forEach((stop, i) => fill.addColorStop(stop, colors[i]));
    fill.addColorStop(1 - side, colors[2]);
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
    // And towards the sides, so the bars melt into the background instead of stopping short.
    const edges = draw.createLinearGradient(0, 0, w, 0);
    [[0, 0], [side * 0.8, 1], [1 - side * 0.8, 1], [1, 0]].forEach(([stop, alpha]) => edges.addColorStop(stop, `rgba(0,0,0,${alpha})`));
    draw.fillStyle = edges;
    draw.fillRect(0, 0, w, h);
    draw.globalCompositeOperation = 'source-over';
    if (moving && $('now').classList.contains('open')) run();
  }
  const run = () => { if (!frame) frame = requestAnimationFrame(tick); };

  return { analyse, paint, run, get colors() { return colors; } };
})();
