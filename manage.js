'use strict';
let gh, state, ownerPass, loadedText = null;
const pending = new Map();   // new encrypted files waiting to be published
const removed = new Set();   // files to delete on publish
let dirty = false;

async function api(path, options = {}, raw = false) {
  const res = await fetch(`https://api.github.com/repos/${gh.owner}/${gh.repo}${path}`, {
    ...options, cache: 'no-store',
    headers: { Authorization: `Bearer ${gh.token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
  });
  if (!res.ok) throw Object.assign(new Error(`GitHub answered ${res.status}. Check the user, repository, branch and token.`), { status: res.status });
  return raw ? res : res.json();
}
async function readOwnerFile() {
  try { return await (await api(`/contents/data/owner.json?ref=${gh.branch}`, {}, true)).text(); }
  catch (e) { if (e.status === 404) return null; throw e; }
}

// Before the first publish from this page, start from the songs already on the site.
async function readPublished() {
  try { return await (await api(`/contents/data/library.json?ref=${gh.branch}`, {}, true)).json(); }
  catch (e) { if (e.status === 404) return { title: 'My Music', albums: [] }; throw e; }
}

const saved = JSON.parse(localStorage.getItem('gh') || '{}');
const host = location.hostname.match(/^(.+)\.github\.io$/);
$('owner').value = saved.owner || (host ? host[1] : '');
$('repo').value = saved.repo || (host ? location.pathname.split('/')[1] : '');
$('branch').value = saved.branch || 'main';
$('ghToken').value = saved.token || '';
$('keep').checked = !!saved.token;

$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('loginMsg').textContent = 'Opening…';
  gh = { owner: $('owner').value.trim(), repo: $('repo').value.trim(), branch: $('branch').value.trim(), token: $('ghToken').value.trim() };
  ownerPass = $('ownerPass').value;
  try {
    await api(`/git/ref/heads/${gh.branch}`);
    loadedText = await readOwnerFile();
    if (loadedText) {
      try { state = await openJSON(loadedText, ownerPass); }
      catch { throw new Error('Wrong owner password.'); }
    } else state = await readPublished();
    localStorage.setItem('gh', JSON.stringify($('keep').checked ? gh : { ...gh, token: '' }));
    $('login').hidden = true;
    $('admin').hidden = false;
    $('title').value = state.title;
    render();
  } catch (err) { $('loginMsg').textContent = err.message; }
};

function change() { dirty = true; $('msg').textContent = 'You have changes that are not published yet.'; }
$('title').oninput = () => { state.title = $('title').value; change(); };
window.onbeforeunload = () => (dirty ? true : undefined);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const toggle = (item) => el('label', { className: 'switch' },
  el('input', { type: 'checkbox', checked: item.on, onchange(e) { item.on = e.target.checked; change(); render(); } }),
  item.on ? 'On' : 'Off');
const move = (list, i, d) => () => {
  if (!list[i + d]) return;
  [list[i], list[i + d]] = [list[i + d], list[i]];
  change(); render();
};
const drop = (ref) => { if (!ref) return; if (!pending.delete(ref.file)) removed.add(ref.file); };
const button = (name, label, onclick) => el('button', { onclick, ariaLabel: label, title: label }, icon(name));
const filePicker = (name, label, accept, multiple, onFiles) => el('label', { className: 'file' }, icon(name), label,
  el('input', { type: 'file', accept, multiple, async onchange(e) {
    const files = [...e.target.files];
    try { await onFiles(files); } catch (err) { $('msg').textContent = err.message; }
  } }));

async function addFile(file, type) {
  if (file.size > 40 * 1024 * 1024) throw new Error(`${file.name} is over 40 MB. Use an MP3 instead.`);
  const { bytes, key } = await sealFile(await file.arrayBuffer());
  const name = randomId() + '.bin';
  pending.set(name, bytes);
  return { file: name, key, type };
}

// An imported file supplies titles, lyrics, order and On/Off for songs, matched by file name.
const songKey = (name) => name.replace(/\([^)]*\)/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function applyImport(album) {
  const known = (state.imports || []).find((a) => songKey(a.title) === songKey(album.title));
  const all = (state.imports || []).flatMap((a) => a.songs);
  for (const song of album.songs) {
    const info = !song.matched && all.find((s) => songKey(s.title) === songKey(song.title));
    if (info) Object.assign(song, { title: info.title, on: info.on, lyrics: info.lyrics, matched: true });
  }
  if (!known) return;
  const order = known.songs.map((s) => songKey(s.title));
  const rank = (s) => (order.indexOf(songKey(s.title)) + 1) || order.length + 1;
  album.songs.sort((a, b) => rank(a) - rank(b));
}
$('importFile').onchange = async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(data.albums)) throw new Error('bad file');
    state.imports = data.albums;
    for (const info of data.albums) {
      if (!state.albums.some((a) => songKey(a.title) === songKey(info.title)))
        state.albums.push({ id: randomId(), title: info.title, on: true, cover: null, songs: [] });
    }
    state.albums.forEach(applyImport);
    change(); render();
    $('msg').textContent = 'Loaded. Now add the cover and the MP3s to each album.';
  } catch { $('msg').textContent = 'That file could not be read.'; }
  e.target.value = '';
};

// Covers are reduced to 1000 px so they load quickly on phones.
async function shrinkImage(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1000 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
  return new File([blob], 'cover.jpg', { type: 'image/jpeg' });
}

async function addSongs(album, files) {
  const stem = (f) => f.name.replace(/\.[^.]+$/, '');
  const isText = (f) => /\.(lrc|txt)$/i.test(f.name);
  const texts = new Map();
  for (const f of files.filter(isText)) texts.set(stem(f), await f.text());
  for (const f of files.filter((x) => !isText(x)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    $('msg').textContent = `Encrypting ${f.name}…`;
    album.songs.push({ id: randomId(), title: stem(f).replace(/^\d+[\s._-]+/, ''), on: true,
      audio: await addFile(f, f.type || 'audio/mpeg'), lyrics: texts.get(stem(f)) || '' });
  }
  applyImport(album);
  change(); render();
}

function songRow(album, song, i) {
  const lyrics = el('textarea', { value: song.lyrics, rows: 8, placeholder: 'Paste the lyrics here', oninput(e) { song.lyrics = e.target.value; change(); } });
  return el('div', { className: 'song' + (song.on ? '' : ' off') },
    el('div', { className: 'row' }, toggle(song),
      el('input', { value: song.title, oninput(e) { song.title = e.target.value; change(); } })),
    el('details', {},
      el('summary', { textContent: parseLyrics(song.lyrics).synced ? 'Lyrics (synced ✓) and options' : 'Lyrics (not synced) and options' }),
      lyrics,
      el('div', { className: 'row' },
        el('button', { onclick: () => openSync(song) }, icon('sync'), 'Sync lyrics'),
        button('up', 'Move song up', move(album.songs, i, -1)),
        button('down', 'Move song down', move(album.songs, i, 1)),
        button('trash', 'Delete song', () => {
          if (!confirm(`Delete "${song.title}"?`)) return;
          drop(song.audio); album.songs.splice(i, 1); change(); render();
        }))));
}

function render() {
  $('list').replaceChildren(...state.albums.map((album, a) => el('section', { className: 'album' + (album.on ? '' : ' off') },
    el('div', { className: 'row' }, toggle(album),
      el('input', { value: album.title, oninput(e) { album.title = e.target.value; change(); } })),
    el('label', {}, 'Tag on the cover',
      el('input', { value: album.tag || '', placeholder: 'For example: Out now', oninput(e) { album.tag = e.target.value.trim(); change(); } })),
    el('div', { className: 'row' },
      filePicker('image', album.cover ? 'Change cover' : 'Add cover', 'image/*', false, async ([f]) => {
        const small = await shrinkImage(f);
        const next = await addFile(small, small.type);
        drop(album.cover); album.cover = next; change(); render();
      }),
      filePicker('music', 'Add songs', 'audio/*,.lrc,.txt', true, (files) => addSongs(album, files)),
      button('up', 'Move album up', move(state.albums, a, -1)),
      button('down', 'Move album down', move(state.albums, a, 1)),
      button('trash', 'Delete album', () => {
        if (!confirm(`Delete the album "${album.title}" and its songs?`)) return;
        drop(album.cover); album.songs.forEach((s) => drop(s.audio)); state.albums.splice(a, 1); change(); render();
      })),
    ...album.songs.map((s, i) => songRow(album, s, i)))));
}

$('addAlbum').onclick = () => {
  state.albums.push({ id: randomId(), title: 'New album', on: true, cover: null, songs: [] });
  change(); render();
};

// Writes a preview page for every shared song and a readable copy of each shared album cover,
// and takes away those of songs and albums that are no longer shared.
async function addSharePages(visible, baseTree, tree, say) {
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
      || new Uint8Array(await (await api(`/contents/data/media/${album.cover.file}?ref=${gh.branch}`, {}, true)).arrayBuffer());
    const image = await openFile(bytes.slice().buffer, album.cover.key);
    const blob = await api('/git/blobs', { method: 'POST', body: JSON.stringify({ content: b64(image), encoding: 'base64' }) });
    tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (const path of published) {
    if (/^(s|covers)\//.test(path) && !wanted.has(path)) tree.push({ path, mode: '100644', type: 'blob', sha: null });
  }
}

$('publish').onclick = async () => {
  const say = (t) => { $('msg').textContent = t; };
  $('publish').disabled = true;
  $('admin').inert = true;
  try {
    say('Checking…');
    const head = (await api(`/git/ref/heads/${gh.branch}`)).object.sha;
    if (await readOwnerFile() !== loadedText) throw new Error('The library was changed somewhere else. Reload this page and try again.');
    const baseTree = (await api(`/git/commits/${head}`)).tree.sha;

    // Friends only receive the albums and songs that are On, so Off songs are not shared.
    const visible = { title: state.title, albums: state.albums.filter((a) => a.on)
      .map((a) => ({ ...a, songs: a.songs.filter((s) => s.on) })).filter((a) => a.songs.length) };
    const ownerText = await sealJSON(state, ownerPass);
    const tree = [
      { path: 'data/owner.json', mode: '100644', type: 'blob', content: ownerText },
      { path: 'data/library.json', mode: '100644', type: 'blob', content: JSON.stringify(visible) },
    ];
    let n = 0;
    for (const [name, bytes] of pending) {
      say(`Uploading file ${++n} of ${pending.size}…`);
      const blob = await api('/git/blobs', { method: 'POST', body: JSON.stringify({ content: b64(bytes), encoding: 'base64' }) });
      tree.push({ path: 'data/media/' + name, mode: '100644', type: 'blob', sha: blob.sha });
    }
    await addSharePages(visible, baseTree, tree, say);
    for (const name of removed) tree.push({ path: 'data/media/' + name, mode: '100644', type: 'blob', sha: null });
    say('Saving…');
    const newTree = await api('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: baseTree, tree }) });
    const commit = await api('/git/commits', { method: 'POST', body: JSON.stringify({ message: 'Update music library', tree: newTree.sha, parents: [head] }) });
    await api(`/git/refs/heads/${gh.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
    loadedText = ownerText;
    pending.clear(); removed.clear(); dirty = false;
    say('Published ✓ Your friends will see it in a few minutes.');
  } catch (err) { say(err.message); }
  $('publish').disabled = false;
  $('admin').inert = false;
};

// ---- Tap to sync ----
let sync;
async function songURL(ref) {
  let bytes = pending.get(ref.file);
  if (!bytes) bytes = new Uint8Array(await (await api(`/contents/data/media/${ref.file}?ref=${gh.branch}`, {}, true)).arrayBuffer());
  return URL.createObjectURL(new Blob([await openFile(bytes.slice().buffer, ref.key)], { type: ref.type }));
}
async function openSync(song) {
  const lines = parseLyrics(song.lyrics).lines.map((l) => l.line);
  if (!lines.length) return alert('Paste the lyrics first.');
  sync = { song, lines, times: [], audio: new Audio() };
  const mine = sync;
  $('syncTitle').textContent = song.title;
  $('tap').textContent = 'Loading…';
  $('tap').disabled = true;
  drawSync();
  $('sync').showModal();
  try {
    mine.url = await songURL(song.audio);
    if (sync !== mine) return;
    mine.audio.src = mine.url;
    $('tap').textContent = 'Start';
    $('tap').disabled = false;
  } catch (err) { $('tap').textContent = err.message; }
}
function drawSync() {
  const i = sync.times.length;
  $('syncPrev').textContent = sync.lines[i - 1] || '';
  $('syncNext').textContent = sync.lines[i] || 'All lines done. Press Save.';
}
$('tap').onclick = () => {
  if (sync.audio.paused && !sync.times.length) { sync.audio.play(); $('tap').textContent = 'Tap: next line'; return; }
  if (sync.times.length < sync.lines.length) { sync.times.push(sync.audio.currentTime); drawSync(); }
};
$('undo').onclick = () => {
  sync.times.pop();
  sync.audio.currentTime = Math.max(0, (sync.times.at(-1) || 0) - 1);
  drawSync();
};
function closeSync() { sync.audio.pause(); if (sync.url) URL.revokeObjectURL(sync.url); sync = null; $('sync').close(); }
$('syncCancel').onclick = closeSync;
$('sync').oncancel = (e) => { e.preventDefault(); closeSync(); };
$('syncSave').onclick = () => {
  if (sync.times.length < sync.lines.length) return alert('Tap every line first.');
  const stamp = (t) => `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}]`;
  sync.song.lyrics = sync.lines.map((l, i) => stamp(sync.times[i]) + l).join('\n');
  closeSync(); change(); render();
};
