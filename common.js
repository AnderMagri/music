'use strict';
const enc = new TextEncoder(), dec = new TextDecoder();
const $ = (id) => document.getElementById(id);

function b64(bytes) {
  const u = new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function passwordKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function sealJSON(obj, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await passwordKey(password, salt), enc.encode(JSON.stringify(obj)));
  return JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), data: b64(data) });
}
async function openJSON(text, password) {
  const box = JSON.parse(text);
  const key = await passwordKey(password, unb64(box.salt));
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.data))));
}
// Every audio and cover file gets its own random key, kept inside the encrypted library.
async function sealFile(buffer) {
  const key = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, buffer);
  const bytes = new Uint8Array(12 + data.byteLength);
  bytes.set(iv); bytes.set(new Uint8Array(data), 12);
  return { bytes, key: b64(key) };
}
async function openFile(buffer, keyText) {
  const k = await crypto.subtle.importKey('raw', unb64(keyText), 'AES-GCM', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: buffer.slice(0, 12) }, k, buffer.slice(12));
}

// Lyrics with [mm:ss.xx] timestamps follow the song; lyrics without them are shown as plain text.
function parseLyrics(text) {
  const timed = [], plain = [];
  for (const raw of (text || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const line = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (!line) continue;
    plain.push(line);
    for (const m of stamps) timed.push({ time: m[1] * 60 + Number(m[2]), line });
  }
  timed.sort((a, b) => a.time - b.time);
  return timed.length ? { synced: true, lines: timed } : { synced: false, lines: plain.map((line) => ({ line })) };
}
const clock = (s) => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';

// Each shared song has a small page of its own, so chat apps can preview its title and album cover.
const coverPath = (album) => album.cover ? `covers/${album.cover.file.replace('.bin', '.jpg')}` : 'icons/icon-512.png';
const escapeHTML = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function sharePage(song, album, site) {
  const title = escapeHTML(song.title), from = escapeHTML(album.title), image = escapeHTML(site + coverPath(album));
  const to = `../#song=${encodeURIComponent(song.id)}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${title}</title>
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${from}">
<meta property="og:image" content="${image}">
<meta property="og:url" content="${escapeHTML(site)}s/${song.id}.html">
<meta name="twitter:card" content="summary_large_image">
<link rel="apple-touch-icon" href="${image}">
<script>location.replace(${JSON.stringify(to)})</script>
</head>
<body><a href="${to}">Play ${title}</a></body>
</html>
`;
}

// Friends only receive the albums and songs that are On, so Off songs are not shared.
const visibleOnly = (state) => ({ title: state.title, albums: state.albums.filter((a) => a.on)
  .map((a) => ({ ...a, songs: a.songs.filter((s) => s.on) })).filter((a) => a.songs.length) });

// Writes a preview page for every shared song and a readable copy of each shared album cover,
// and takes away those of songs and albums that are no longer shared.
async function addSharePages({ api, branch, pending }, visible, baseTree, tree, say) {
  const published = new Set((await api(`/git/trees/${baseTree}?recursive=1`)).tree.map((f) => f.path));
  const wanted = new Set(), site = new URL('./', location.href).href;
  for (const album of visible.albums) {
    for (const song of album.songs) {
      const path = `s/${song.id}.html`;
      wanted.add(path);
      tree.push({ path, mode: '100644', type: 'blob', content: sharePage(song, album, site) });
    }
    if (!album.cover) continue;
    const path = coverPath(album);
    wanted.add(path);
    if (published.has(path)) continue;
    say(`Preparing the cover of ${album.title}…`);
    const bytes = pending.get(album.cover.file)
      || new Uint8Array(await (await api(`/contents/data/media/${album.cover.file}?ref=${branch}`, {}, true)).arrayBuffer());
    const image = await openFile(bytes.slice().buffer, album.cover.key);
    const blob = await api('/git/blobs', { method: 'POST', body: JSON.stringify({ content: b64(image), encoding: 'base64' }) });
    tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (const path of published) {
    if (/^(s|covers)\//.test(path) && !wanted.has(path)) tree.push({ path, mode: '100644', type: 'blob', sha: null });
  }
}
