'use strict';
// The private page: everything after # is the key to the full list. It never leaves the browser.
const key = location.hash.slice(1), repo = 'AnderMagri/music', branch = 'main';
let token = localStorage.getItem('controlToken') || '';
const choice = new Map();   // song id -> visible to everyone

async function api(path, options = {}, raw = false) {
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...options, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' },
  });
  if (!res.ok) throw Object.assign(new Error('github'), { status: res.status });
  return raw ? res : res.json();
}
// With a token the list comes straight from GitHub, which is never out of date; the site takes a minute to follow.
const readOwner = async () => (token
  ? (await api(`/contents/data/owner.json?ref=${branch}`, {}, true)).text()
  : (await fetch('data/owner.json?t=' + Date.now(), { cache: 'no-store' })).text());

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function render(state) {
  $('list').replaceChildren(...state.albums.map((album) => el('section', { className: 'album' },
    el('h2', { textContent: album.title }),
    ...album.songs.map((song) => {
      choice.set(song.id, !!(album.on && song.on));
      const word = el('b'), row = el('label', { className: 'pick' });
      const box = el('input', { type: 'checkbox', checked: choice.get(song.id), onchange() { choice.set(song.id, box.checked); paint(); $('msg').textContent = 'Há mudanças não salvas.'; } });
      const paint = () => { word.textContent = box.checked ? 'Visível' : 'Oculta'; row.classList.toggle('off', !box.checked); };
      paint();
      row.append(el('span', { textContent: song.title }), word, box);
      return row;
    }))));
}

$('save').onsubmit = async (e) => {
  e.preventDefault();
  token = token || $('token').value.trim();
  if (!token) { $('tokenBox').hidden = false; $('msg').textContent = 'Cole o token para salvar.'; return; }
  const say = (t) => { $('msg').textContent = t; };
  $('go').disabled = true;
  try {
    say('Salvando…');
    const head = (await api(`/git/ref/heads/${branch}`)).object.sha;
    // Start from what GitHub has now, so nothing added elsewhere is lost.
    const state = await openJSON(await readOwner(), key);
    for (const album of state.albums) {
      if (!album.songs.length) continue;
      for (const song of album.songs) song.on = choice.has(song.id) ? choice.get(song.id) : !!(album.on && song.on);
      album.on = album.songs.some((s) => s.on);
    }
    const visible = visibleOnly(state);
    const tree = [
      { path: 'data/owner.json', mode: '100644', type: 'blob', content: await sealJSON(state, key) },
      { path: 'data/library.json', mode: '100644', type: 'blob', content: JSON.stringify(visible) },
    ];
    const baseTree = (await api(`/git/commits/${head}`)).tree.sha;
    await addSharePages({ api, branch, pending: new Map() }, visible, baseTree, tree, say);
    const newTree = await api('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: baseTree, tree }) });
    const commit = await api('/git/commits', { method: 'POST', body: JSON.stringify({ message: 'Show or hide songs', tree: newTree.sha, parents: [head] }) });
    await api(`/git/refs/heads/${branch}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha }) });
    localStorage.setItem('controlToken', token);
    $('tokenBox').hidden = true;
    say('Salvo ✓ O site muda em um ou dois minutos.');
  } catch (err) {
    if ([401, 403, 404].includes(err.status)) {
      token = '';
      localStorage.removeItem('controlToken');
      $('tokenBox').hidden = false;
      say('O GitHub recusou o token. Confira se ele tem "Contents: Read and write" no repositório music.');
    } else say('Não consegui salvar. Tente de novo.');
  }
  $('go').disabled = false;
};

(async () => {
  try {
    let state;
    try { state = await openJSON(await readOwner(), key); }
    catch (err) {
      if (!token) throw err;
      token = '';   // an old token must not lock the page
      state = await openJSON(await readOwner(), key);
      localStorage.removeItem('controlToken');
    }
    $('listen').href = './#owner=' + key;
    $('listen').hidden = false;
    $('intro').textContent = 'Marcada = aparece para todos. Desmarcada = só você ouve, pelo botão acima.';
    render(state);
    $('tokenBox').hidden = !!token;
    $('save').hidden = false;
  } catch { $('intro').textContent = 'Este link não abriu a lista. Confira se o endereço está completo, com tudo depois do #.'; }
})();
addEventListener('hashchange', () => location.reload());
