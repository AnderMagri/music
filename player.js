'use strict';
const audio = new Audio();
const cache = new Map();   // file name -> Promise of a temporary in-memory URL
const COPIES = 7;            // how many times the row of albums repeats
const blobs = new Map();   // that URL -> the decrypted data behind it
let library, albumIndex = 0, queue = null, current = -1, lines = [], plain = [], activeLine = -1, token = 0;
// A tiny silent clip, played on the first tap so phones allow playback after decrypting.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
let unlocked = false;

function load(file) {
  if (!cache.has(file.file)) {
    const p = fetch('data/media/' + file.file).then((r) => {
      if (!r.ok) throw new Error('not found');
      return r.arrayBuffer();
    }).then((b) => openFile(b, file.key)).then((b) => {
      const blob = new Blob([b], { type: file.type }), url = URL.createObjectURL(blob);
      blobs.set(url, blob);
      return url;
    });
    p.catch(() => cache.delete(file.file));
    cache.set(file.file, p);
  }
  return cache.get(file.file);
}

(async () => {
  try {
    const res = await fetch('data/library.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('No music has been published yet.');
    library = await res.json();
    start();
  } catch (err) { $('albumTitle').textContent = err.message; }
})();

function setImage(img, album) {
  img.removeAttribute('src');
  img.dataset.album = album.id;
  if (album.cover) load(album.cover).then((u) => { if (img.dataset.album === album.id) img.src = u; });
}

function start() {
  document.title = library.title || 'My Music';
  if (!library.albums.length) { $('albumTitle').textContent = 'No albums available right now'; return; }
  buildFlow(0);
  openWhenReady();
}

// The albums repeat on both sides, so swiping never reaches an end.
function buildFlow(first) {
  const count = library.albums.length, copies = count > 1 ? COPIES : 1;
  $('flow').replaceChildren();
  for (let c = 0; c < copies; c++) $('flow').append(...library.albums.map((album) => {
    const b = document.createElement('button'), img = document.createElement('img'), card = document.createElement('span');
    b.ariaLabel = album.title;
    img.alt = '';
    setImage(img, album);
    card.append(img);
    if (album.tag) {
      const tag = document.createElement('em');
      tag.textContent = album.tag;
      card.append(tag);
      b.ariaLabel += `, ${album.tag}`;
    }
    b.append(card);
    if (c !== (copies - 1) / 2) { b.tabIndex = -1; b.ariaHidden = 'true'; }
    b.onclick = () => b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    return b;
  }));
  showAlbum(first);
  centre($('flow').children[(copies - 1) / 2 * count + first]);
}

function openWhenReady() {
  // The link needs every script on the page, and the song list can arrive before the last one has run.
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', openLinked, { once: true });
  else openLinked();
}

// A shared link (…#song=ID) opens straight on that song. Albums and songs that are Off are not found.
function openLinked() {
  const id = new URLSearchParams(location.hash.slice(1)).get('song');
  if (!id) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  const a = library.albums.findIndex((album) => album.songs.some((s) => s.id === id));
  if (a < 0) { $('albumCount').textContent = 'That song is not available right now'; return; }
  const count = library.albums.length;
  centre($('flow').children[(count > 1 ? (COPIES - 1) / 2 * count : 0) + a]);
  queue = library.albums[a];
  openNow();
  // Browsers only allow sound after a tap, so the song is made ready and waits for Play.
  play(queue.songs.findIndex((s) => s.id === id), false);
}
addEventListener('hashchange', () => { if (library) openLinked(); });

let copied = 0;
$('share').onclick = async () => {
  if (!queue) return;
  const song = queue.songs[current], url = new URL(`s/${song.id}.html`, location.href.split('#')[0]).href;
  try {
    if (navigator.share) return await navigator.share({ title: song.title, url });
    await navigator.clipboard.writeText(url);
    const label = $('share').querySelector('span');
    label.textContent = 'Link copied';
    clearTimeout(copied);
    copied = setTimeout(() => { label.textContent = 'Share'; }, 2000);
  } catch (err) {
    if (err.name !== 'AbortError') prompt('Copy this link', url);
  }
};

function centre(item) {
  const flow = $('flow');
  flow.scrollLeft = item.offsetLeft + item.offsetWidth / 2 - flow.clientWidth / 2;
  tilt();
}

const middleItem = () => {
  const flow = $('flow'), middle = flow.scrollLeft + flow.clientWidth / 2;
  const distance = (b) => Math.abs(b.offsetLeft + b.offsetWidth / 2 - middle);
  return [...flow.children].reduce((best, b) => (distance(b) < distance(best) ? b : best));
};

// Once a swipe has come to rest, hop back to the same album in the middle copy (it looks identical).
let settle = 0, touching = false;
function recentre() {
  clearTimeout(settle);
  settle = setTimeout(() => {
    const items = [...$('flow').children], count = library.albums.length;
    if (touching || items.length <= count) return;
    const at = items.indexOf(middleItem()), home = (COPIES - 1) / 2 * count + at % count;
    if (at !== home) centre(items[home]);
  }, 140);
}

// Cover flow: the centred cover is flat, its neighbours turn away and fade.
function tilt() {
  const flow = $('flow'), items = [...flow.children];
  if (!items.length) return;
  const middle = flow.scrollLeft + flow.clientWidth / 2;
  let nearest = 0, best = Infinity;
  items.forEach((b, i) => {
    const d = (b.offsetLeft + b.offsetWidth / 2 - middle) / b.offsetWidth;
    const c = Math.max(-1, Math.min(1, d));
    b.firstChild.style.transform = `translateX(${-c * 12}%) perspective(700px) rotateY(${-c * 40}deg) scale(${1 - Math.abs(c) * 0.18})`;
    b.style.opacity = 1 - Math.min(Math.abs(d), 2) * 0.3;
    b.style.zIndex = 10 - Math.round(Math.abs(d));
    if (Math.abs(d) < best) { best = Math.abs(d); nearest = i; }
  });
  nearest %= library.albums.length;
  if (nearest !== albumIndex) showAlbum(nearest);
}
$('flow').addEventListener('scroll', () => { requestAnimationFrame(tilt); recentre(); }, { passive: true });
$('flow').addEventListener('touchstart', () => { touching = true; }, { passive: true });
for (const type of ['touchend', 'touchcancel']) $('flow').addEventListener(type, () => { touching = false; recentre(); }, { passive: true });
addEventListener('resize', () => { if ($('flow').children.length) centre(middleItem()); if (queue) drawLyrics(); });

function showAlbum(i) {
  albumIndex = i;
  const album = library.albums[i];
  $('albumTitle').textContent = album.title;
  $('albumCount').textContent = album.songs.length === 1 ? '1 song' : `${album.songs.length} songs`;
  $('songs').replaceChildren(...album.songs.map((song, n) => {
    const li = document.createElement('li'), b = document.createElement('button');
    const img = document.createElement('img'), name = document.createElement('span');
    img.alt = '';
    setImage(img, album);
    name.textContent = song.title;
    b.append(img, name);
    b.onclick = () => {
      if (queue !== album || current !== n) { queue = album; play(n); }
      else if (audio.paused) audio.play().catch(() => {});
      openNow();
    };
    li.append(b);
    li.classList.toggle('secret', !!song.hidden);
    return li;
  }));
  markSong();
}

function markSong() {
  const here = queue === library.albums[albumIndex];
  [...$('songs').children].forEach((li, n) => li.classList.toggle('active', here && n === current));
}

// Hidden extras: tapping the cover of one of these songs turns it over to show a little film.
const EGGS = {
  '5b1db8011663452a1e9d3c36': 'eggs/two-left-paws.mp4',        // Two Left Paws
  '5ce6ee195c33bf73eff5f70d': 'eggs/under-the-full-moon.mp4',  // Under the Full Moon
};
function setEgg(song) {
  const film = $('egg'), src = EGGS[song.id] || '';
  if ((film.getAttribute('src') || '') === src) return;
  $('flip').classList.remove('flipped');
  film.pause();
  if (src) film.src = src; else film.removeAttribute('src');
  film.preload = src ? 'auto' : 'none';
}
$('flip').onclick = () => {
  const film = $('egg');
  if (!film.getAttribute('src')) return;
  if ($('flip').classList.toggle('flipped')) film.play().catch(() => {}); else film.pause();
};

function showSong() {
  const song = queue.songs[current];
  setEgg(song);
  $('share').hidden = !!song.hidden;   // hidden songs have no link to send
  $('songTitle').textContent = $('miniTitle').textContent = song.title;
  $('songAlbum').textContent = $('miniAlbum').textContent = queue.title;
  setImage($('cover'), queue);
  setImage($('miniCover'), queue);
  $('mini').hidden = false;
  markSong();
  const parsed = parseLyrics(song.lyrics);
  activeLine = -1;
  lines = parsed.synced ? parsed.lines : [];
  plain = parsed.synced ? [] : parsed.lines;
  drawLyrics();
}

// Timed lyrics show three lines: the one before, the one being sung, the one after.
// Lyrics without timing are a small list to scroll by hand.
function drawLyrics(roll) {
  const box = $('lyrics'), timed = lines.length > 0;
  // Five lines where the space under the cover is tall enough, three where it is not.
  const roomy = timed && box.clientHeight >= 220, around = roomy ? [-2, -1, 0, 1, 2] : [-1, 0, 1];
  const middle = Math.max(activeLine, 0), waiting = activeLine < 0;
  const shown = timed ? around.map((d) => lines[middle + d] || null) : plain;
  // Where each line stood before the redraw, so the new ones can roll up from there.
  const still = !roll || !box.offsetParent || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const before = still ? [] : [...box.querySelectorAll('p:not(.leaving)')].map((p) => ({ p, top: p.offsetTop, height: p.offsetHeight, opacity: getComputedStyle(p).opacity }));
  box.classList.toggle('synced', timed);
  box.classList.toggle('roomy', roomy);
  box.replaceChildren(...shown.map((l, n) => {
    const p = document.createElement('p'), span = document.createElement('span');
    span.textContent = l ? l.line : '';
    if (timed) p.className = around[n] === 0 ? (waiting ? 'active waiting' : 'active') : Math.abs(around[n]) === 2 ? 'far' : '';
    p.append(span);
    return p;
  }));
  box.scrollTop = 0;
  if (before.length === around.length) rollUp(box, before);
}

// Each line slides up one place as it changes strength; the top one fades out, a new one fades in.
function rollUp(box, before) {
  const timing = { duration: 340, easing: 'cubic-bezier(.3,.7,.3,1)' };
  const rows = [...box.children], step = before[1].top - before[0].top;
  rows.forEach((p, i) => {
    const old = before[i + 1];
    const shift = old ? old.top + old.height / 2 - (p.offsetTop + p.offsetHeight / 2) : step;
    p.animate([{ transform: `translateY(${shift}px)`, opacity: old ? old.opacity : 0 }, { transform: 'none', opacity: getComputedStyle(p).opacity }], timing);
  });
  const gone = before[0].p;
  gone.classList.add('leaving');
  gone.style.top = `${before[0].top}px`;
  box.append(gone);
  gone.animate([{ opacity: before[0].opacity }, { transform: `translateY(${-step}px)`, opacity: 0 }], { ...timing, fill: 'forwards' }).onfinish = () => gone.remove();
}

// The player is a history entry, so a phone's Back button closes it.
let depth = 0;
function show(level) {
  depth = level;
  $('now').classList.toggle('open', level > 0);
  $('now').inert = level === 0;
  $('home').inert = $('mini').inert = level > 0;
  if (level) Visual.run();
  else { $('flip').classList.remove('flipped'); $('egg').pause(); }
}
const openNow = () => { if (depth === 0) { history.pushState(1, ''); show(1); } };
addEventListener('popstate', (e) => show(queue && e.state ? 1 : 0));
if (history.state) history.replaceState(null, '');
$('miniOpen').onclick = openNow;
$('closeNow').onclick = () => history.back();

// Pull down on the cover to close the player.
function pull(node, direction, action) {
  let from = null;
  node.addEventListener('touchstart', (e) => { from = e.touches[0].clientY; }, { passive: true });
  node.addEventListener('touchend', (e) => {
    if (from !== null && (e.changedTouches[0].clientY - from) * direction > 40) { e.preventDefault(); action(); }
    from = null;
  });
}
pull($('now').querySelector('.art'), 1, () => history.back());

async function play(n, autoplay = true) {
  if (autoplay && !unlocked) { unlocked = true; audio.src = SILENCE; audio.play().catch(() => {}); }
  current = n;
  const mine = ++token, album = queue, song = album.songs[n];
  audio.pause();
  showSong();
  $('status').textContent = 'Loading…';
  try {
    const url = await load(song.audio);
    if (mine !== token) return;
    audio.src = url;
    $('status').textContent = autoplay ? '' : 'Tap play to start';
    setMediaSession(album, song);
    Visual.analyse(blobs.get(url));
    if (autoplay) await audio.play();
    const next = album.songs[n + 1];
    if (next) load(next.audio).catch(() => {});   // ready in advance, even with the screen off
  } catch (err) {
    if (mine === token) $('status').textContent = err.name === 'NotAllowedError' ? 'Tap play to start' : 'Could not load this song';
  }
}

function setMediaSession(album, song) {
  if (!('mediaSession' in navigator)) return;
  const meta = (art) => navigator.mediaSession.metadata = new MediaMetadata({ title: song.title, album: album.title, artist: library.title, artwork: art ? [{ src: art, sizes: '512x512' }] : [] });
  meta();
  if (album.cover) load(album.cover).then(meta);
  const actions = { play: () => audio.play(), pause: () => audio.pause(), previoustrack: () => step(-1), nexttrack: () => step(1), seekto: (e) => { audio.currentTime = e.seekTime; setPosition(); } };
  for (const [name, fn] of Object.entries(actions)) navigator.mediaSession.setActionHandler(name, fn);
}

// Keeps the progress bar on the lock screen and the car display in step.
function setPosition() {
  const { duration, currentTime, playbackRate } = audio;
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !isFinite(duration) || audio.src.startsWith('data:')) return;
  navigator.mediaSession.setPositionState({ duration, playbackRate, position: Math.min(currentTime, duration) });
}
audio.addEventListener('durationchange', setPosition);
audio.addEventListener('playing', setPosition);
audio.addEventListener('seeked', setPosition);

function step(d) {
  if (!queue) { queue = library.albums[albumIndex]; return play(0); }
  play((current + d + queue.songs.length) % queue.songs.length);
}

$('play').onclick = $('miniPlay').onclick = () => {
  if (!queue) return step(1);
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
};
$('prev').onclick = () => (audio.currentTime > 4 ? (audio.currentTime = 0) : step(-1));
$('next').onclick = $('miniNext').onclick = () => step(1);
$('seek').oninput = () => { if (audio.duration) audio.currentTime = $('seek').value / 1000 * audio.duration; };

const playIcon = (name) => ['play', 'miniPlay'].forEach((id) => $(id).replaceChildren(icon(name)));
audio.onplay = () => { if (!audio.src.startsWith('data:')) $('status').textContent = ''; playIcon('pause'); Visual.run(); };
audio.onpause = () => { playIcon('play'); Visual.run(); };
$('cover').onload = () => { Visual.paint($('cover')); Visual.run(); };
audio.onended = () => {
  if (audio.src.startsWith('data:')) return;
  if (current < queue.songs.length - 1) play(current + 1);
};
audio.ontimeupdate = () => {
  $('time').textContent = clock(audio.currentTime);
  $('total').textContent = clock(audio.duration);
  if (audio.duration) $('seek').value = audio.currentTime / audio.duration * 1000;
  if (!lines.length) return;
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1].time <= audio.currentTime + 0.15) i++;
  if (i === activeLine) return;
  const next = i === activeLine + 1 && activeLine >= 0;
  activeLine = i;
  drawLyrics(next);
};
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('dragstart', (e) => e.preventDefault());


// Hidden songs: the owner's password opens the full list for ten minutes, then they are put away again.
const OPEN_FOR = 10 * 60 * 1000;
let publicAlbums = null, closeAt = 0, closing = 0;
fetch('data/owner.json', { method: 'HEAD', cache: 'no-store' }).then((r) => { $('unlock').hidden = !r.ok; }).catch(() => {});

// Swaps the list of albums, staying on the same album and keeping the song that is playing if it is still there.
function swapAlbums(albums) {
  const shown = library.albums[albumIndex]?.id, playing = queue && queue.songs[current];
  library.albums = albums;
  buildFlow(Math.max(0, albums.findIndex((a) => a.id === shown)));
  if (!queue) return;
  const same = albums.find((a) => a.id === queue.id), at = same ? same.songs.findIndex((s) => s.id === playing.id) : -1;
  if (at >= 0) { queue = same; current = at; return markSong(); }
  token++;
  audio.pause();
  audio.removeAttribute('src');
  queue = null; current = -1; lines = []; plain = [];
  $('mini').hidden = true;
  if (depth) history.back();
}

function hideAgain() {
  if (!publicAlbums) return;
  clearTimeout(closing);
  swapAlbums(publicAlbums);
  publicAlbums = null;
  $('unlock').textContent = 'Show hidden songs';
}

function reveal(full) {
  publicAlbums = library.albums;
  const shared = new Set(publicAlbums.flatMap((a) => a.songs.map((s) => s.id)));
  const albums = full.albums.map((album) => {
    const open = publicAlbums.find((a) => a.id === album.id);
    const songs = album.songs.filter((s) => shared.has(s.id) || !(album.on && s.on)).map((s) => ({ ...s, hidden: !shared.has(s.id) }));
    const known = new Set(songs.map((s) => s.id));
    return { ...album, ...open, songs: songs.concat((open?.songs || []).filter((s) => !known.has(s.id))) };
  }).filter((a) => a.songs.length);
  swapAlbums(albums);
  closeAt = Date.now() + OPEN_FOR;
  closing = setTimeout(hideAgain, OPEN_FOR);
  $('unlock').textContent = 'Hide hidden songs';
}
// A phone can pause timers while the screen is off, so the time is checked again on return.
document.addEventListener('visibilitychange', () => { if (!document.hidden && publicAlbums && Date.now() >= closeAt) hideAgain(); });

$('unlock').onclick = () => {
  if (publicAlbums) return hideAgain();
  $('pass').value = $('unlockMsg').textContent = '';
  $('unlockBox').showModal();
};
$('unlockCancel').onclick = () => $('unlockBox').close();
$('unlockForm').onsubmit = async (e) => {
  e.preventDefault();
  $('unlockMsg').textContent = 'Opening…';
  try {
    const res = await fetch('data/owner.json?t=' + Date.now(), { cache: 'no-store' });
    const full = await openJSON(await res.text(), $('pass').value);
    if (!$('unlockBox').open) return;
    $('unlockBox').close();
    reveal(full);
  } catch { $('unlockMsg').textContent = 'That password did not work.'; }
};
