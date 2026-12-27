'use strict';
const audio = new Audio();
const cache = new Map();   // file name -> Promise of a temporary in-memory URL
let library, albumIndex = 0, queue = null, current = -1, lines = [], activeLine = -1, repeat = false, token = 0;
// A tiny silent clip, played on the first tap so phones allow playback after decrypting.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
let unlocked = false;

function load(file) {
  if (!cache.has(file.file)) {
    const p = fetch('data/media/' + file.file).then((r) => {
      if (!r.ok) throw new Error('not found');
      return r.arrayBuffer();
    }).then((b) => openFile(b, file.key)).then((b) => URL.createObjectURL(new Blob([b], { type: file.type })));
    p.catch(() => cache.delete(file.file));
    cache.set(file.file, p);
  }
  return cache.get(file.file);
}

async function unlock(password) {
  const res = await fetch('data/library.json?t=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error('No music has been published yet.');
  const text = await res.text();
  try { library = await openJSON(text, password); }
  catch { throw new Error('Wrong password.'); }
}

$('gate').onsubmit = async (e) => {
  e.preventDefault();
  $('gateMsg').textContent = 'Opening…';
  try {
    await unlock($('pass').value);
    if ($('remember').checked) localStorage.setItem('listenPass', $('pass').value);
    start();
  } catch (err) { $('gateMsg').textContent = err.message; }
};

(async () => {
  const saved = localStorage.getItem('listenPass');
  if (!saved) return;
  try { await unlock(saved); start(); } catch { localStorage.removeItem('listenPass'); }
})();

function start() {
  $('gate').hidden = true;
  $('app').hidden = false;
  $('siteTitle').textContent = document.title = library.title || 'My Music';
  if (!library.albums.length) { $('songTitle').textContent = 'No albums available right now'; return; }
  library.albums.forEach((album, i) => {
    const b = document.createElement('button');
    b.textContent = album.title;
    b.onclick = () => showAlbum(i);
    $('albums').append(b);
  });
  showAlbum(0);
}

function setCover(album) {
  $('cover').removeAttribute('src');
  if (album.cover) load(album.cover).then((u) => { if (library.albums[albumIndex] === album) $('cover').src = u; });
}

function showAlbum(i) {
  albumIndex = i;
  const album = library.albums[i];
  [...$('albums').children].forEach((b, n) => b.classList.toggle('active', n === i));
  setCover(album);
  $('albumTitle').textContent = album.title;
  $('songs').replaceChildren(...album.songs.map((song, n) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.textContent = song.title;
    b.onclick = () => { queue = album; play(n); };
    li.append(b);
    return li;
  }));
  if (queue !== album) {
    $('songTitle').textContent = 'Pick a song';
    $('lyrics').replaceChildren();
  } else showSong();
}

function showSong() {
  const song = queue.songs[current];
  if (library.albums[albumIndex] !== queue) return;
  $('songTitle').textContent = song.title;
  [...$('songs').children].forEach((li, n) => li.classList.toggle('active', n === current));
  const parsed = parseLyrics(song.lyrics);
  activeLine = -1;
  lines = parsed.synced ? parsed.lines : [];
  $('lyrics').replaceChildren(...parsed.lines.map((l) => {
    const p = document.createElement('p');
    p.textContent = l.line;
    if (parsed.synced) p.onclick = () => { audio.currentTime = l.time; };
    return p;
  }));
  $('lyrics').classList.toggle('synced', parsed.synced);
  $('lyrics').scrollTop = 0;
}

async function play(n) {
  if (!unlocked) { unlocked = true; audio.src = SILENCE; audio.play().catch(() => {}); }
  current = n;
  const mine = ++token, album = queue, song = album.songs[n];
  audio.pause();
  showSong();
  $('status').textContent = 'Loading…';
  try {
    const url = await load(song.audio);
    if (mine !== token) return;
    audio.src = url;
    $('status').textContent = '';
    setMediaSession(album, song);
    await audio.play();
    const next = album.songs[n + 1];
    if (next) load(next.audio).catch(() => {});   // ready in advance, even with the screen off
  } catch (err) {
    if (mine === token) $('status').textContent = err.name === 'NotAllowedError' ? 'Tap ▶ to play' : 'Could not load this song';
  }
}

function setMediaSession(album, song) {
  if (!('mediaSession' in navigator)) return;
  const meta = (art) => navigator.mediaSession.metadata = new MediaMetadata({ title: song.title, album: album.title, artist: library.title, artwork: art ? [{ src: art }] : [] });
  meta();
  if (album.cover) load(album.cover).then(meta);
  const actions = { play: () => audio.play(), pause: () => audio.pause(), previoustrack: () => step(-1), nexttrack: () => step(1) };
  for (const [name, fn] of Object.entries(actions)) navigator.mediaSession.setActionHandler(name, fn);
}

function step(d) {
  if (!queue) { queue = library.albums[albumIndex]; return play(0); }
  play((current + d + queue.songs.length) % queue.songs.length);
}

$('play').onclick = () => {
  if (!queue) return step(1);
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
};
$('prev').onclick = () => (audio.currentTime > 4 ? (audio.currentTime = 0) : step(-1));
$('next').onclick = () => step(1);
$('repeat').onclick = () => $('repeat').classList.toggle('active', (repeat = !repeat));
$('lyricsBtn').onclick = () => $('stage').classList.toggle('show-lyrics');
$('seek').oninput = () => { if (audio.duration) audio.currentTime = $('seek').value / 1000 * audio.duration; };

audio.onplay = () => { $('play').textContent = '⏸'; };
audio.onpause = () => { $('play').textContent = '▶'; };
audio.onended = () => {
  if (audio.src.startsWith('data:')) return;
  if (repeat) return play(current);
  if (current < queue.songs.length - 1) play(current + 1);
};
audio.ontimeupdate = () => {
  $('now').textContent = clock(audio.currentTime);
  $('total').textContent = clock(audio.duration);
  if (audio.duration) $('seek').value = audio.currentTime / audio.duration * 1000;
  if (!lines.length || library.albums[albumIndex] !== queue) return;
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1].time <= audio.currentTime + 0.15) i++;
  if (i === activeLine) return;
  activeLine = i;
  [...$('lyrics').children].forEach((p, n) => p.classList.toggle('active', n === i));
  const p = $('lyrics').children[i];
  if (p) $('lyrics').scrollTo({ top: p.offsetTop - $('lyrics').clientHeight / 2, behavior: 'smooth' });
};
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('dragstart', (e) => e.preventDefault());
