'use strict';
/*
 * OpenNava start screen editor.
 *
 * The emulator always shows what the paired television shows: its pages arrive as screenshots
 * (signed request, see studio_tv.go) and the editable tiles and menu are drawn on top. Tiles sit
 * in a fixed grid of 6 × 3 cells. Without a paired television the editor only offers to pair one.
 */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const scene = $('.scene');
const brands = window.NavaBrands || {};
const nativeTiles = new Map([...$('#native-tiles').content.querySelectorAll('.tile')].map((n) => [n.classList[1], n]));
const NATIVE = ['live', 'library', 'youtube'];
const names = { live: 'Live-TV', library: 'Mediatheken', youtube: 'YouTube' };

/* ---------- grid ---------- */
const GRID = { x: 64, y: 124, w: 1152, h: 500, cols: 6, rows: 3, gap: 16 };
const COL = (GRID.w - GRID.gap * (GRID.cols - 1)) / GRID.cols;
const ROW = (GRID.h - GRID.gap * (GRID.rows - 1)) / GRID.rows;
const MENU_RECT = [265, 637, 750, 59];
function rectOf(c) {
  const x = Math.round(GRID.x + c.c * (COL + GRID.gap));
  const y = Math.round(GRID.y + c.r * (ROW + GRID.gap));
  const right = Math.round(GRID.x + (c.c + c.cw) * (COL + GRID.gap) - GRID.gap);
  const bottom = Math.round(GRID.y + (c.r + c.rh) * (ROW + GRID.gap) - GRID.gap);
  return { x, y, w: right - x, h: bottom - y };
}
function cellsOf(v) {
  const cw = Math.max(1, Math.min(GRID.cols, Math.round((v.w + GRID.gap) / (COL + GRID.gap))));
  const rh = Math.max(1, Math.min(GRID.rows, Math.round((v.h + GRID.gap) / (ROW + GRID.gap))));
  const c = Math.max(0, Math.min(GRID.cols - cw, Math.round((v.x - GRID.x) / (COL + GRID.gap))));
  const r = Math.max(0, Math.min(GRID.rows - rh, Math.round((v.y - GRID.y) / (ROW + GRID.gap))));
  return { c, r, cw, rh };
}
const overlaps = (a, b) => a.c < b.c + b.cw && b.c < a.c + a.cw && a.r < b.r + b.rh && b.r < a.r + a.rh;
const inside = (a) => a.c >= 0 && a.r >= 0 && a.c + a.cw <= GRID.cols && a.r + a.rh <= GRID.rows;
function fits(cells, items, except) {
  return inside(cells) && items.every((v) => v.id === except || !overlaps(cells, cellsOf(v)));
}
function freeSlot(items, cw, rh) {
  for (let r = 0; r + rh <= GRID.rows; r++)
    for (let c = 0; c + cw <= GRID.cols; c++) if (fits({ c, r, cw, rh }, items)) return { c, r, cw, rh };
  return null;
}
const SIZES = [
  { cw: 1, rh: 1, name: 'Klein' },
  { cw: 2, rh: 1, name: 'Breit' },
  { cw: 2, rh: 2, name: 'Groß' },
  { cw: 3, rh: 1, name: 'Extra breit' },
  { cw: 3, rh: 2, name: 'Sehr groß' },
  { cw: 6, rh: 1, name: 'Ganze Zeile' },
];
const COLORS = [
  ['', 'Automatisch'],
  ['#242730', 'Graphit'],
  ['#1c3d6e', 'Nachtblau'],
  ['#0e6b5c', 'Petrol'],
  ['#5b2a86', 'Violett'],
  ['#a2385c', 'Beere'],
  ['#c5560a', 'Orange'],
  ['#e8d9fb', 'Flieder'],
];

/* ---------- what tiles and menu points can open ---------- */
const SYSTEM_PAGES = {
  home: 'Startseite',
  watchlist: 'Merkliste',
  apps: 'Apps',
  library: 'Mediatheken',
  youtube: 'YouTube',
  live: 'Live-TV',
  search: 'Suche',
  settings: 'Einstellungen',
};
const BLOCKS = [
  { kind: 'text', label: 'Text', hint: 'Überschrift oder Notiz', icon: 'T', size: [2, 1] },
  { kind: 'clock', label: 'Uhr', hint: 'Aktuelle Uhrzeit', icon: '◷', size: [1, 1] },
  { kind: 'date', label: 'Datum', hint: 'Heutiges Datum', icon: '▦', size: [1, 1] },
  { kind: 'image', label: 'Eigenes Bild', hint: 'Foto oder Grafik hochladen', icon: '▣', size: [2, 1] },
  { kind: 'link', label: 'Webseite', hint: 'Öffnet eine Adresse', icon: '↗', size: [1, 1] },
  { kind: 'page', label: 'Eigene Seite', hint: 'Neue Seite mit eigenen Kacheln', icon: '❐', size: [2, 1] },
  { kind: 'myapps', label: 'Meine Apps vom Handy', hint: 'Apps aus der OpenNava-Handy-App', icon: '▤', size: [6, 1] },
  ...NATIVE.map((k) => ({ kind: k, label: names[k], hint: 'Original-Kachel', icon: '★', size: [2, 2] })),
];
const kindName = { search: 'Suchfeld', text: 'Text', clock: 'Uhr', date: 'Datum', image: 'Bild', link: 'Webseite', logo: 'Logo', app: 'App', myapps: 'Meine Apps', ...names };
const defaultMenu = () => [
  { id: 'start', label: 'Start', action: 'page', target: 'home', children: [] },
  { id: 'watchlist', label: 'Merkliste', action: 'page', target: 'watchlist', children: [] },
  { id: 'apps', label: 'Apps', action: 'page', target: 'apps', children: [] },
  { id: 'settings', label: 'Einstellungen', action: 'page', target: 'settings', children: [] },
];
// With phone apps the three tiles share the top row and "Meine Apps" takes the second.
const defaultItems = (withApps = false) => [
  ...NATIVE.map((kind, i) => ({ id: kind, kind, label: names[kind], ...rectOf({ c: i * 2, r: 0, cw: 2, rh: withApps ? 1 : 2 }) })),
  searchTile(),
];
// The TV's search field: a tile that can be moved and shrunk to one cell, but not removed.
const searchTile = () => ({ id: 'search', kind: 'search', label: 'Suche', ...rectOf({ c: 1, r: 2, cw: 4, rh: 1 }) });
const fixedTile = (v) => v?.kind === 'search';
const myAppsTile = () => ({ id: 'myapps', kind: 'myapps', label: 'Meine Apps', ...rectOf({ c: 0, r: 1, cw: 6, rh: 1 }) });

/* ---------- state ---------- */
const uid = (prefix = '') => prefix + crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const clone = (value) => structuredClone(value);
const history = [],
  future = [],
  images = new Map();
let doc, // { revision, items, menu, pages }
  view = 'home', // 'home' | own page id | 'sys:<system page>'
  sel = null, // tile id, or 'menu:<index>'
  tv = { paired: false, reachable: false },
  screens = {},
  phoneApps = [],
  busy = false,
  connecting = false,
  drag = null,
  dirty = false,
  editorSettings = {},
  libraries = []; // own media libraries: { id, name, url, color }
const host = window.parent === window ? window : window.parent;
const backend = () => host.go?.main?.StudioBackend;
const demo = !backend() && new URLSearchParams(location.search).has('demo');
const fallbackKey = 'opennava-studio-document-v2';

function message(s) {
  $('.status').textContent = s;
}

/* ---------- Luna appearance ---------- */
function syncLunaAppearance() {
  if (host === window) return;
  const source = host.getComputedStyle(host.document.documentElement);
  const target = document.documentElement;
  for (const name of [
    'ink', 'ink2', 'mute', 'mute2', 'card', 'panel', 'input', 'hover', 'line', 'line3',
    'acc', 'pri', 'pri-fg', 'pri-h', 'err', 'lg-card', 'lg-edge', 'lg-hi', 'lg-shadow',
  ]) {
    const value = source.getPropertyValue('--' + name);
    if (value) target.style.setProperty('--' + name, value);
  }
  target.dataset.theme = host.document.documentElement.dataset.theme || 'light';
  target.style.colorScheme = target.dataset.theme;
}
if (host !== window) {
  const appearance = new MutationObserver(syncLunaAppearance);
  appearance.observe(host.document.documentElement, { attributes: true });
  appearance.observe(host.document.head, { subtree: true, childList: true, characterData: true });
  window.addEventListener('pagehide', () => appearance.disconnect(), { once: true });
}
syncLunaAppearance();

/* ---------- small helpers ---------- */
function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('aria-') || k === 'role') n.setAttribute(k, v);
    else n[k] = v;
  }
  n.append(...children.filter((c) => c != null));
  return n;
}
// Our own dialog: the Mac WebView does not reliably show prompt() and confirm().
function ask({ title, text, value, ok = 'OK', cancel = 'Abbrechen', cancelValue = null, danger = false, placeholder = '' }) {
  return new Promise((resolve) => {
    const input = value !== undefined ? el('input', { value, placeholder, maxLength: 2048 }) : null;
    const done = (result) => {
      box.remove();
      resolve(result);
    };
    const okButton = el('button', { className: danger ? 'primary danger' : 'primary', textContent: ok });
    const form = el(
      'form',
      { className: 'dialog-card' },
      el('h3', { textContent: title }),
      text ? el('p', { textContent: text }) : null,
      input,
      el('div', { className: 'dialog-buttons' }, cancel ? el('button', { type: 'button', textContent: cancel, onclick: () => done(cancelValue) }) : null, okButton),
    );
    form.onsubmit = (e) => {
      e.preventDefault();
      done(input ? input.value : true);
    };
    const box = el('div', { className: 'dialog', role: 'dialog', 'aria-modal': 'true' }, form);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        done(null);
      }
    });
    box.onclick = (e) => { if (e.target === box) done(null); };
    document.body.append(box);
    (input || okButton).focus();
    input?.select();
  });
}
function validURL(url) {
  try {
    return /^https?:$/.test(new URL(url).protocol) && /^https?:\/\/\S+$/i.test(url);
  } catch {
    return false;
  }
}

/* ---------- document ---------- */
const itemsOf = (page = view) => (page === 'home' ? doc.items : doc.pages.find((p) => p.id === page)?.items || []);
const pageOf = (id) => doc.pages.find((p) => p.id === id);
const editable = () => view === 'home' || !!pageOf(view);
const byId = (id) => itemsOf().find((v) => v.id === id);
const optional = ['url', 'logo', 'color', 'color2', 'textColor', 'radius', 'opacity', 'fontSize', 'image', 'hidden', 'action', 'target'];
function clean(v) {
  const n = { ...v };
  for (const key of optional) if (n[key] === undefined || n[key] === null || n[key] === '' || n[key] === false) delete n[key];
  if (!n.action) delete n.target;
  return n;
}
// Older drafts were placed freely: every tile moves to the nearest free grid position.
function snapAll(items) {
  const placed = [];
  for (const v of items) {
    let cells = cellsOf(v);
    if (!fits(cells, placed)) cells = freeSlot(placed, cells.cw, cells.rh) || freeSlot(placed, 1, 1);
    if (!cells) continue;
    placed.push({ ...v, ...rectOf(cells) });
  }
  return placed;
}
function normalize(d) {
  // The search field is placed first so it keeps its place; older drafts get it back.
  const home = d.items || [];
  const search = home.find((v) => v.kind === 'search') || searchTile();
  let items = snapAll([search, ...home.filter((v) => v !== search)]);
  if (!items.some(fixedTile)) items = [{ ...search, ...rectOf(freeSlot(items, 1, 1) || { c: 5, r: 2, cw: 1, rh: 1 }) }, ...items.slice(0, -1)];
  return {
    revision: d.revision || 0,
    items,
    menu: d.menu?.length ? d.menu : defaultMenu(),
    pages: (d.pages || []).map((p) => ({ ...p, items: snapAll((p.items || []).filter((v) => !fixedTile(v))) })),
  };
}
const snapshot = () => ({ items: clone(doc.items), menu: clone(doc.menu), pages: clone(doc.pages) });
function adopt(saved) {
  libraries = saved.libraries || libraries;
  doc = { revision: saved.revision, items: saved.items || [], menu: saved.menu || [], pages: saved.pages || [] };
}

async function save(state) {
  const items = state.items.map(clean);
  const pages = state.pages.map((p) => ({ ...p, items: p.items.map(clean) }));
  if (backend()) return backend().SaveDocument(doc.revision, items, state.menu, pages);
  const saved = { revision: doc.revision + 1, items, menu: state.menu, pages };
  localStorage.setItem(fallbackKey, JSON.stringify(saved));
  return saved;
}
async function commit(mutate, note) {
  if (busy) return false;
  const before = snapshot();
  const next = snapshot();
  if (mutate(next) === false) return false;
  busy = true;
  let ok = false;
  try {
    adopt(await save(next));
    history.push(before);
    if (history.length > 80) history.shift();
    future.length = 0;
    dirty = true;
    ok = true;
    message(note || 'Gespeichert · noch nicht auf dem Fernseher');
  } catch (e) {
    message(String(e?.message || e));
  } finally {
    busy = false;
    if (!editable() && !view.startsWith('sys:')) view = 'home';
    if (sel && !sel.startsWith('menu:') && !byId(sel)) sel = null;
    draw();
  }
  return ok;
}
async function travel(from, to) {
  if (busy || !from.length) return;
  const state = from.pop();
  const current = snapshot();
  busy = true;
  try {
    adopt(await save(state));
    to.push(current);
    dirty = true;
  } catch (e) {
    from.push(state);
    message(String(e?.message || e));
  } finally {
    busy = false;
    if (!editable() && !view.startsWith('sys:')) view = 'home';
    if (sel && !sel.startsWith('menu:') && !byId(sel)) sel = null;
    draw();
  }
}
const undo = () => travel(history, future);
const redo = () => travel(future, history);
function mutateItems(state, fn, page = view) {
  if (page === 'home') state.items = fn(state.items);
  else {
    const p = state.pages.find((q) => q.id === page);
    if (p) p.items = fn(p.items);
  }
}

/* ---------- images ---------- */
async function imageSrc(id) {
  if (brands[id]) return brands[id].src;
  if (!images.has(id)) {
    const data = backend() ? await backend().ReadLogo(id) : localStorage.getItem('studio-logo-' + id);
    if (!data) throw Error('Bild fehlt');
    images.set(id, 'data:image/png;base64,' + data);
  }
  return images.get(id);
}
async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function prepareImage(file, maxSide = 1280) {
  if (file.size > 16 * 1024 * 1024) throw Error('Das Bild ist größer als 16 MB');
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((x, i) => b[i] === x);
  const jpg = b[0] === 255 && b[1] === 216 && b[2] === 255;
  const webp = String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
  if (!png && !jpg && !webp) throw Error('Bitte ein PNG-, JPEG- oder WebP-Bild wählen');
  const bitmap = await createImageBitmap(file);
  try {
    let scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 6; attempt++) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bitmap.width * scale));
      c.height = Math.max(1, Math.round(bitmap.height * scale));
      c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/png').split(',')[1];
      if (data.length <= 5500000) return data;
      scale *= 0.75;
    }
    throw Error('Bild zu groß');
  } finally {
    bitmap.close();
  }
}
async function storeImage(file) {
  const data = await prepareImage(file);
  const id = backend() ? await backend().ImportImage(data) : await sha256(data);
  if (!backend()) localStorage.setItem('studio-logo-' + id, data);
  images.set(id, 'data:image/png;base64,' + data);
  return id;
}
// "Bild wählen": a picture from this computer or one found with Luna's search engine.
// Either way the picture itself is stored in Luna and sent to the TV; no link is kept.
const lunaApp = () => host.go?.main?.App;
const fromBase64 = (data) => new Blob([Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))]);
function pickImage(query = '') {
  return new Promise((resolve) => {
    const done = (result) => {
      box.remove();
      resolve(result);
    };
    const store = async (load, note) => {
      card.setAttribute('aria-busy', 'true');
      status.textContent = note;
      try {
        const data = await load();
        if (!data) return card.removeAttribute('aria-busy'), (status.textContent = '');
        message('Bild wird vorbereitet …');
        const id = await storeImage(fromBase64(data));
        message('Bild gespeichert – es liegt jetzt in Luna, nicht im Internet');
        done(id);
      } catch (e) {
        card.removeAttribute('aria-busy');
        status.textContent = String(e?.message || e);
      }
    };
    const status = el('p', { className: 'picker-status', role: 'status' });
    const own = el('button', { className: 'picker-choice' }, el('i', { textContent: '🖼' }), el('span', {}, el('b', { textContent: 'Eigenes Bild' }), el('small', { textContent: 'Foto oder Grafik von diesem Mac' })));
    const web = el('button', { className: 'picker-choice' }, el('i', { textContent: '⌕' }), el('span', {}, el('b', { textContent: 'Im Internet suchen' }), el('small', { textContent: 'Mit deiner Suchmaschine in Luna' })));
    own.onclick = () => {
      if (lunaApp()?.StudioPickPicture) return store(() => lunaApp().StudioPickPicture(), 'Bild wird geöffnet …');
      // Outside the app (preview in a browser) the normal file field works.
      const input = $('#image-file');
      input.value = '';
      input.onchange = () => input.files?.[0] && store(async () => {
        const url = await new Promise((r) => {
          const reader = new FileReader();
          reader.onload = () => r(String(reader.result).split(',')[1]);
          reader.readAsDataURL(input.files[0]);
        });
        return url;
      }, 'Bild wird geöffnet …');
      input.click();
    };
    web.onclick = () => showSearch();
    const card = el('div', { className: 'dialog-card picker' }, el('h3', { textContent: 'Bild wählen' }), el('div', { className: 'picker-choices' }, own, web), status, el('div', { className: 'dialog-buttons' }, el('button', { type: 'button', textContent: 'Abbrechen', onclick: () => done(null) })));
    const box = el('div', { className: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Bild wählen' }, card);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        done(null);
      }
    });
    box.onclick = (e) => { if (e.target === box) done(null); };
    document.body.append(box);
    own.focus();

    function showSearch() {
      const field = el('input', { type: 'search', value: query, placeholder: 'Was soll auf dem Bild sein?', maxLength: 200, 'aria-label': 'Bildersuche' });
      const grid = el('div', { className: 'picker-grid' });
      const source = el('small', { className: 'picker-source' });
      const form = el('form', { className: 'picker-search' }, el('i', { textContent: '⌕' }), field, el('button', { className: 'primary', textContent: 'Suchen' }));
      form.onsubmit = async (e) => {
        e.preventDefault();
        const q = field.value.trim();
        if (!q) return;
        if (!lunaApp()?.SearchImages) return (status.textContent = 'Die Bildersuche gibt es nur in der Luna-App.');
        status.textContent = 'Suche läuft …';
        grid.replaceChildren(...Array.from({ length: 8 }, () => el('div', { className: 'picker-skeleton' })));
        try {
          const page = await lunaApp().SearchImages(q);
          const found = (page?.images || []).filter((x) => x.full?.startsWith('https://') && x.thumb);
          source.textContent = page?.provider ? `Gesucht mit ${page.provider} · Luna Search` : 'Luna Search';
          if (page?.provider === 'Tavily' && !found.length) status.textContent = 'Deine gewählte Suchmaschine (Tavily) liefert keine Bilder. Wechsle in Luna zu Brave, um Bilder zu suchen.';
          else status.textContent = found.length ? 'Klicke auf ein Bild, um es zu übernehmen.' : 'Keine passenden Bilder gefunden.';
          grid.replaceChildren(
            ...found.map((x) => {
              const b = el('button', { className: 'picker-hit', title: `${x.title || ''}${x.host ? ' · ' + x.host : ''}` }, el('img', { src: x.thumb, alt: x.title || '', loading: 'lazy', referrerPolicy: 'no-referrer' }), el('small', { textContent: x.host || '' }));
              b.onclick = () => store(() => lunaApp().StudioFetchPicture(x.full).catch(() => (x.thumb.startsWith('https://') ? lunaApp().StudioFetchPicture(x.thumb) : Promise.reject(Error('Dieses Bild lässt sich nicht laden')))), 'Bild wird heruntergeladen …');
              return b;
            }),
          );
        } catch (err) {
          grid.replaceChildren();
          status.textContent = String(err?.message || err);
        }
      };
      card.classList.add('wide');
      card.replaceChildren(
        el('div', { className: 'picker-head' }, el('button', { type: 'button', className: 'sys-back', textContent: '←', title: 'Zurück', onclick: () => { card.classList.remove('wide'); card.replaceChildren(...first); own.focus(); } }), el('h3', { textContent: 'Bild im Internet suchen' })),
        form,
        status,
        grid,
        el('div', { className: 'dialog-buttons' }, source, el('button', { type: 'button', textContent: 'Abbrechen', onclick: () => done(null) })),
      );
      field.focus();
      if (query) form.requestSubmit();
    }
    const first = [...card.childNodes];
  });
}
// Brand logos are drawn by the editor; the television receives them as PNG files.
async function logoPNG(key) {
  const img = new Image();
  img.src = brands[key].src;
  await img.decode();
  const w = img.naturalWidth || 480,
    h = img.naturalHeight || 200;
  const scale = Math.min(1, 480 / Math.max(w, h)) * (w < 240 ? 2 : 1);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png').split(',')[1];
}

/* ---------- television ---------- */
async function tvCall(name, ...args) {
  if (!backend()) throw Error('Die Verbindung zum Fernseher gibt es nur in der Luna-App.');
  return backend()[name](...args);
}
function gate(kind, text) {
  const loading = kind === 'loading';
  $('#studio-loader').hidden = !loading;
  $('#tv-gate').hidden = !kind || loading;
  $('#studio').hidden = !!kind;
  $('.publish-button').disabled = !!kind;
  if (!kind) return;
  if (loading) {
    $('#loading-message').textContent = text;
    return;
  }
  const connect = kind === 'none';
  $('#gate-title').textContent = connect ? 'Kein Fernseher verbunden' : 'Fernseher nicht erreichbar';
  $('#gate-text').textContent = connect ? 'Möchtest du einen Fernseher verbinden?' : text || '';
  $('#gate-connect').hidden = !connect;
  $('#gate-retry').hidden = kind !== 'offline';
  $('#gate-unpair').hidden = kind !== 'offline' || !tv.paired;
  $('#pair-form').hidden = true;
  $('#gate-actions').hidden = false;
  $('#tv-gate').dataset.kind = kind;
  $('#gate-note').textContent = connect && !backend() ? 'Fernseher lassen sich nur in der Luna-App verbinden.' : '';
}
function updateDevices() {
  const row = $$('#page-devices .device-row')[1];
  if (!row) return;
  row.querySelector('small').textContent = tv.paired ? `Gekoppelt · ${tv.address || ''}` : 'Kein TV verbunden';
  const state = row.querySelector('.device-state');
  state.textContent = !tv.paired ? 'Nicht verbunden' : tv.reachable ? 'Verbunden' : 'Nicht erreichbar';
  state.classList.toggle('active-state', !!(tv.paired && tv.reachable));
  const note = $('#page-devices .connection-note');
  if (!note) return;
  const button = el('button', { textContent: tv.paired ? 'Kopplung mit diesem Fernseher lösen' : 'Fernseher verbinden' });
  button.onclick = async () => {
    if (busy || connecting) return;
    if (tv.paired) {
      const yes = await ask({
        title: 'Kopplung lösen?',
        text: 'Luna vergisst die Verbindung auf diesem Computer. Dein lokaler Entwurf und das Layout auf dem Fernseher bleiben erhalten.',
        ok: 'Kopplung lösen',
        danger: true,
      });
      if (!yes || busy || connecting) return;
      connecting = true;
      button.disabled = true;
      try {
        await tvCall('UnpairTV');
        tv = { paired: false };
        screens = {};
        phoneApps = [];
        history.length = future.length = 0;
        sel = null;
        view = 'home';
        gate('none');
        updateDevices();
        draw();
        message('Kopplung auf diesem Computer gelöst');
      } catch (e) {
        message('Kopplung konnte nicht gelöst werden. ' + String(e?.message || e));
      } finally {
        connecting = false;
        button.disabled = false;
      }
      return;
    }
    $('[data-page-target="editor"]')?.click();
    await connectTV();
    if (!tv.paired && $('#tv-gate').dataset.kind === 'none') showPairForm();
  };
  note.replaceChildren(button);
}
async function connectTV(force = false) {
  if (connecting) return;
  connecting = true;
  try {
    if (demo) {
      tv = { paired: true, reachable: true, address: 'Demo' };
      phoneApps = ['Netflix', 'Spotify', 'Kodi'];
      if (!doc) {
        const stored = JSON.parse(localStorage.getItem(fallbackKey) || 'null');
        doc = normalize(stored || { items: [...defaultItems(true), myAppsTile()] });
      }
      gate(null);
      return;
    }
    if (!backend()) {
      tv = { paired: false };
      return gate('none');
    }
    gate('loading', 'Verbindung zum Fernseher wird geprüft …');
    tv = await tvCall('TVStatus');
    if (!tv.paired) return gate('none');
    gate('loading', 'Startbildschirm und Vorschauen werden geladen …');
    let state = await tvCall('SyncFromTV', force);
    if (state.dirty) {
      $('#loading-message').textContent = 'Lokale Änderungen gefunden';
      const keep = await ask({
        title: 'Änderungen noch nicht auf dem Fernseher',
        text: 'Du hast hier Änderungen gemacht, die der Fernseher noch nicht hat. Möchtest du sie behalten oder die Ansicht vom Fernseher laden?',
        ok: 'Behalten',
        cancel: 'Vom Fernseher laden',
        cancelValue: false,
      });
      // Escape and backdrop clicks dismiss the dialog without discarding local work.
      if (keep === false) {
        $('#loading-message').textContent = 'TV-Layout wird geladen …';
        state = await tvCall('SyncFromTV', true);
      }
      dirty = keep !== false;
    } else dirty = false;
    tv.reachable = true;
    screens = state.screens || {};
    phoneApps = state.phoneApps || [];
    const before = doc && JSON.stringify(snapshot());
    doc = normalize(state.draft);
    libraries = state.draft.libraries || [];
    if (before !== JSON.stringify(snapshot())) {
      history.length = 0;
      future.length = 0;
    }
    if (!editable() && !view.startsWith('sys:')) view = 'home';
    gate(null);
    message(state.adopted ? 'Ansicht vom Fernseher übernommen' : dirty ? 'Noch nicht auf dem Fernseher' : 'Wie auf dem Fernseher');
  } catch (e) {
    tv.reachable = false;
    gate('offline', String(e?.message || e));
  } finally {
    connecting = false;
    updateDevices();
    draw();
  }
}
function showPairForm() {
  $('#pair-form').hidden = false;
  $('#gate-actions').hidden = true;
  $('#pair-error').textContent = '';
  $('#pair-address').focus();
}
$('#gate-connect').onclick = showPairForm;
$('#gate-retry').onclick = () => connectTV();
// PairTV replaces the saved connection only after a successful pairing.
$('#gate-unpair').onclick = showPairForm;
$('#pair-code').oninput = (e) => (e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6));
$('#pair-form').onsubmit = async (e) => {
  e.preventDefault();
  const button = $('#pair-submit');
  button.disabled = true;
  button.textContent = 'Verbinde …';
  $('#pair-error').textContent = '';
  try {
    await tvCall('PairTV', $('#pair-address').value, $('#pair-code').value);
    $('#pair-code').value = '';
    message('Fernseher verbunden');
    await connectTV();
  } catch (err) {
    $('#pair-error').textContent = String(err?.message || err);
  } finally {
    button.disabled = false;
    button.textContent = 'Verbinden';
  }
};
async function publish() {
  if (busy || connecting || !doc || !tv.paired || !tv.reachable) return;
  busy = true;
  const revision = doc.revision;
  const button = $('.publish-button');
  button.disabled = true;
  message('Wird auf den Fernseher übertragen …');
  try {
    const used = new Set();
    for (const v of [...doc.items, ...doc.pages.flatMap((p) => p.items)]) {
      for (const key of [v.logo, v.kind === 'app' ? v.target : null]) if (key && brands[key]) used.add(key);
    }
    const logos = {};
    for (const key of used) {
      const png = await logoPNG(key).catch(() => null);
      if (png) logos[key] = png;
    }
    if (demo) await new Promise((r) => setTimeout(r, 400));
    else await tvCall('PublishToTV', revision, logos);
    dirty = false;
    message('Auf dem Fernseher übernommen ✓');
  } catch (e) {
    message(String(e?.message || e));
  } finally {
    busy = false;
    button.disabled = false;
    draw();
  }
}
$('.publish-button').onclick = publish;

/* ---------- drawing the emulator ---------- */
function clockValue(kind) {
  return new Intl.DateTimeFormat('de-DE', kind === 'clock' ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'long' }).format(new Date());
}
function setArt(node, id, native, plain = false) {
  const apply = (src) => {
    if (native) node.style.setProperty('--art', `url(${src})`);
    else node.style.backgroundImage = plain ? `url(${src})` : `linear-gradient(rgb(0 0 0 / .1), rgb(0 0 0 / .35)), url(${src})`;
  };
  if (images.has(id)) apply(images.get(id));
  else imageSrc(id).then(apply).catch(() => {});
}
// Tiles that can show a chosen picture (the three big tiles have their own artwork slot).
const PICTURE_ON = ['app', 'text', 'link', 'clock', 'date'];
const pictureAllowed = (v) => ['image', ...NATIVE, ...PICTURE_ON].includes(v.kind);
const brandOf = (v) => brands[v.logo] || brands[v.kind === 'app' ? v.target : ''];
const LIBRARIES = { ard: 'ARD Mediathek', zdf: 'ZDF Mediathek', arte: 'ARTE' };
const libraryName = (id) => LIBRARIES[id] || libraries.find((l) => l.id === id)?.name || 'Mediathek';
function targetLabel(action, target = '') {
  if (action === 'library') return libraryName(target);
  if (action === 'page') return pageOf(target)?.title || SYSTEM_PAGES[target] || 'Seite';
  if (action === 'app') return brands[target]?.name || target;
  if (action === 'url') return target.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return '';
}
function renderItem(v) {
  const native = nativeTiles.has(v.kind);
  const node = native ? nativeTiles.get(v.kind).cloneNode(true) : document.createElement('div');
  node.className = 'tile ' + (native || fixedTile(v) ? v.kind : 'widget ' + v.kind);
  node.dataset.id = v.id;
  node.tabIndex = 0;
  node.setAttribute('aria-label', (v.label || kindName[v.kind]) + ' – bearbeitbar');
  Object.assign(node.style, { left: v.x + 'px', top: v.y + 'px', width: v.w + 'px', height: v.h + 'px' });
  node.toggleAttribute('data-selected', sel === v.id);
  const handle = el('i', { className: 'resize', title: 'Ziehen ändert die Größe' });
  const badge = el('b', { className: 'edit-badge', textContent: '✎', 'aria-hidden': 'true' });
  if (native) {
    node.querySelector('span').textContent = v.label || names[v.kind];
    if (v.w < 260) node.style.setProperty('--tile-font', '21px');
    // An own picture replaces the whole tile: no logo, name or arrow on top of it.
    if (v.image) {
      setArt(node, v.image, true);
      node.classList.add('picture-only');
    }
    else if (v.color) node.style.background = v.color;
    node.append(badge, handle);
    return node;
  }
  if (v.color) node.style.background = v.color;
  if (v.color && /^#(e|f|d)/i.test(v.color)) node.style.color = '#292333';
  const value = el('span', { className: 'value' });
  if (v.image && PICTURE_ON.includes(v.kind)) {
    setArt(node, v.image, false, ['app', 'link'].includes(v.kind));
    node.classList.add('has-picture');
    // App and website tiles show only the picture; text, clock and date keep their words.
    if (!['app', 'link'].includes(v.kind)) node.append(el('span', { className: 'caption on-image', textContent: v.kind === 'clock' || v.kind === 'date' ? clockValue(v.kind) : v.label || kindName[v.kind] }));
    else node.classList.add('picture-only');
    node.append(badge, handle);
    return node;
  }
  switch (v.kind) {
    case 'search': {
      const compact = v.w < 300;
      node.classList.toggle('compact', compact);
      const lens = el('i');
      lens.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>';
      node.append(el('div', { className: 'search-pill' }, lens, el('span', { textContent: compact || v.w < 430 ? 'Suchen' : 'Was möchtest du ansehen?' }), v.w >= 640 ? el('small', { textContent: 'Mediatheken · YouTube' }) : null));
      node.title = 'Suchfeld – verschieben und verkleinern, aber nicht löschen';
      break;
    }
    case 'app': {
      const b = brandOf(v);
      // ARD, ZDF and ARTE wear the broadcaster's picture with its logo, as on the TV.
      if (b?.cover && !v.color) {
        node.classList.add('channel');
        node.style.backgroundImage = `linear-gradient(to bottom, rgba(4,13,24,.118), rgba(4,13,24,.35) 50%, rgba(4,13,24,.784)), url(${b.cover})`;
        node.append(el('img', { className: 'channel-logo', src: b.src, alt: '' }), el('span', { className: 'channel-name', textContent: v.w < 260 ? b.name : v.label || b.name }));
        break;
      }
      if (!v.color) node.style.background = b?.bg2 ? `linear-gradient(135deg, ${b.bg}, ${b.bg2})` : b?.bg || '#242730';
      if (b) node.append(el('img', { src: b.src, alt: '' }));
      else value.textContent = v.label;
      break;
    }
    case 'clock':
    case 'date':
      value.textContent = clockValue(v.kind);
      break;
    case 'image':
      if (v.image) {
        setArt(node, v.image, false);
        if (v.label) node.append(el('span', { className: 'caption on-image', textContent: v.label }));
      } else value.textContent = 'Bild wählen';
      break;
    case 'myapps': {
      const row = el('div', { className: 'myapps-row' });
      for (const name of phoneApps.slice(0, 10)) row.append(el('div', {}, el('i', { textContent: name.slice(0, 1).toUpperCase() }), el('small', { textContent: name })));
      if (!phoneApps.length) row.textContent = 'Apps in der OpenNava-Handy-App anheften';
      node.append(el('b', { className: 'myapps-title', textContent: v.label || 'Meine Apps' }), row, badge, handle);
      return node;
    }
    default:
      value.textContent = v.label || kindName[v.kind];
  }
  if (value.textContent) node.append(value);
  if (v.action === 'page' || v.action === 'url') node.dataset.opens = 'true';
  node.append(badge, handle);
  return node;
}
function renderMenu() {
  const [x, y, w, h] = MENU_RECT;
  const bar = el('div', { className: 'navmenu', title: 'Menüleiste – bearbeitbar' });
  Object.assign(bar.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  const n = Math.max(1, doc.menu.length);
  const gap = 5;
  const width = (w - 16 - gap * (n - 1)) / n;
  const current = view.startsWith('sys:') ? view.slice(4) : view;
  doc.menu.forEach((entry, i) => {
    const pill = el('div', { className: 'pill', tabIndex: 0, 'aria-label': `Menüpunkt ${entry.label} – bearbeitbar` }, el('span', { textContent: entry.label + (entry.children?.length ? ' ▴' : '') }));
    pill.dataset.menu = i;
    Object.assign(pill.style, { left: 8 + i * (width + gap) + 'px', width: width + 'px' });
    if (entry.action === 'page' && entry.target === current && !entry.children?.length) pill.dataset.active = '';
    if (sel === 'menu:' + i) pill.dataset.selected = '';
    bar.append(pill);
  });
  return bar;
}
function draw() {
  if (!doc) return;
  const sys = view.startsWith('sys:') ? view.slice(4) : null;
  // 'library:<id>' shows the TV's library overview for one media library.
  const lib = sys?.startsWith('library:') ? sys.slice(8) : null;
  const data = screens[lib ? 'library' : sys || 'home'];
  const shot = typeof data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(data) ? data : '';
  scene.style.backgroundImage = shot
    ? `linear-gradient(rgb(0 0 0 / var(--nava-background-dim, 0)), rgb(0 0 0 / var(--nava-background-dim, 0))), url(data:image/jpeg;base64,${shot})`
    : 'linear-gradient(rgb(0 0 0 / var(--nava-background-dim, 0)), rgb(0 0 0 / var(--nava-background-dim, 0))), url(background.png)';
  scene.dataset.view = sys ? 'system' : 'edit';
  const nodes = [];
  if (!sys) {
    const own = pageOf(view);
    if (own) nodes.push(el('div', { className: 'page-title', textContent: own.title }));
    // Free cells show where new tiles can go.
    const items = itemsOf();
    for (let r = 0; r < GRID.rows; r++)
      for (let c = 0; c < GRID.cols; c++) {
        const cell = { c, r, cw: 1, rh: 1 };
        if (!fits(cell, items)) continue;
        const free = el('div', { className: 'free-cell', title: 'Freies Feld – klicken zum Hinzufügen' }, el('span', { textContent: '+' }));
        free.dataset.c = c;
        free.dataset.r = r;
        const rect = rectOf(cell);
        Object.assign(free.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
        nodes.push(free);
      }
    for (const v of items) nodes.push(renderItem(v));
  } else {
    const banner = el(
      'div',
      { className: 'system-banner' },
      el('button', { className: 'sys-back', textContent: '← Zurück', onclick: () => go('home') }),
      lib
        ? el('span', {}, 'Hier öffnet der Fernseher die Mediathek „', el('b', { textContent: libraryName(lib) }), '“. Ihre Sendungen lädt er selbst – im Emulator siehst du die Übersicht der Mediatheken.')
        : el('span', {}, 'So zeigt dein Fernseher „', el('b', { textContent: SYSTEM_PAGES[sys] || sys }), '“. Diese Seite kommt vom System – die Menüleiste unten kannst du trotzdem bearbeiten.'),
    );
    nodes.push(banner);
    if (!shot) nodes.push(el('div', { className: 'system-missing', textContent: 'Für diese Seite hat der Fernseher kein Bild geliefert.' }));
  }
  nodes.push(renderMenu());
  scene.replaceChildren(...nodes);
  drawTabs();
  drawProps();
  $('#undo').disabled = !history.length || busy;
  $('#redo').disabled = !future.length || busy;
  $('.publish-button').textContent = dirty ? 'Auf TV übernehmen •' : 'Auf TV übernehmen';
  scale();
}
function scale() {
  const viewport = $('.viewport');
  if (viewport?.clientWidth) scene.style.transform = `scale(${viewport.clientWidth / 1280})`;
}
new ResizeObserver(scale).observe($('.viewport'));
setInterval(() => {
  for (const n of $$('.widget.clock .value, .widget.date .value', scene)) n.textContent = clockValue(n.parentElement.classList.contains('clock') ? 'clock' : 'date');
}, 15000);

/* ---------- pages ---------- */
function go(target) {
  view = target;
  sel = null;
  closeOverlay();
  draw();
}
function drawTabs() {
  const tabs = $('#page-tabs');
  const list = [{ id: 'home', title: 'Startseite' }, ...doc.pages];
  tabs.replaceChildren(
    ...list.map((p) => {
      const b = el('button', { textContent: p.title, 'aria-current': view === p.id ? 'page' : 'false' });
      b.onclick = () => go(p.id);
      b.oncontextmenu = (e) => {
        e.preventDefault();
        if (p.id !== 'home') openContext(e, pageMenu(p));
      };
      return b;
    }),
    el('button', { className: 'add-page', textContent: '+ Seite', title: 'Neue eigene Seite anlegen', onclick: () => newPage() }),
  );
  if (view.startsWith('sys:')) tabs.append(el('button', { textContent: SYSTEM_PAGES[view.slice(4)] + ' (System)', 'aria-current': 'page', disabled: true }));
}
// Creates a page and returns its id (the view stays where it is).
async function newPage() {
  if (doc.pages.length >= 8) {
    message('Höchstens 8 eigene Seiten');
    return null;
  }
  const title = await ask({ title: 'Neue Seite', text: 'Wie soll die Seite heißen?', value: 'Meine Seite', ok: 'Anlegen' });
  if (!title?.trim()) return null;
  const id = 'p-' + uid().slice(0, 10).toLowerCase();
  const ok = await commit((s) => {
    s.pages.push({ id, title: title.trim().slice(0, 40), items: [] });
  }, 'Seite angelegt – öffne sie über eine Kachel oder einen Menüpunkt');
  return ok ? id : null;
}
function pageMenu(p) {
  return [
    { label: 'Umbenennen …', run: () => renamePage(p) },
    { label: 'Seite löschen', danger: true, run: () => deletePage(p) },
  ];
}
async function renamePage(p) {
  const title = await ask({ title: 'Seite umbenennen', value: p.title, ok: 'Speichern' });
  if (!title?.trim()) return;
  commit((s) => {
    s.pages.find((q) => q.id === p.id).title = title.trim().slice(0, 40);
  });
}
async function deletePage(p) {
  const yes = await ask({ title: `Seite „${p.title}“ löschen?`, text: 'Kacheln und Menüpunkte, die sie öffnen, öffnen danach die Startseite.', ok: 'Löschen', danger: true });
  if (!yes) return;
  const unlink = (v) => (v.action === 'page' && v.target === p.id ? { ...v, target: 'home' } : v);
  const fixMenu = (m) => m.map((e) => ({ ...unlink(e), children: fixMenu(e.children || []) }));
  if (view === p.id) view = 'home';
  commit((s) => {
    s.pages = s.pages.filter((q) => q.id !== p.id).map((q) => ({ ...q, items: q.items.map(unlink) }));
    s.items = s.items.map(unlink);
    s.menu = fixMenu(s.menu);
  }, 'Seite gelöscht');
}

/* ---------- adding ---------- */
function exists(kind) {
  return doc.items.some((v) => v.kind === kind) || doc.pages.some((p) => p.items.some((v) => v.kind === kind));
}
async function addBlock(kind, at, extra = {}) {
  if (!editable()) go('home');
  const page = view;
  const block = BLOCKS.find((b) => b.kind === kind) || { label: kindName[extra.kind] || 'Kachel', size: [2, 1] };
  if ((NATIVE.includes(kind) || kind === 'myapps') && exists(kind)) return message(`„${block.label}“ ist schon da`);
  const items = itemsOf(page);
  const size = { cw: block.size[0], rh: block.size[1] };
  let cells = at && fits({ c: at.c, r: at.r, ...size }, items) ? { c: at.c, r: at.r, ...size } : null;
  if (!cells && at && fits({ c: at.c, r: at.r, cw: 1, rh: 1 }, items)) cells = { c: at.c, r: at.r, cw: 1, rh: 1 };
  cells ||= freeSlot(items, size.cw, size.rh) || freeSlot(items, 1, 1);
  if (!cells) return message('Kein freies Feld mehr – mach eine Kachel kleiner oder lege eine neue Seite an.');
  const v = { id: uid(kind.slice(0, 3)), kind, label: block.label, ...extra, ...rectOf(cells) };
  if (kind === 'page') {
    const id = await newPage();
    if (!id) return;
    Object.assign(v, { kind: 'text', label: pageOf(id).title, action: 'page', target: id });
  } else if (kind === 'image') {
    const image = await pickImage();
    if (!image) return;
    Object.assign(v, { image, label: '' });
  } else if (kind === 'link') {
    const url = await ask({ title: 'Webseite', text: 'Welche Adresse soll die Kachel öffnen?', value: 'https://', ok: 'Hinzufügen' });
    if (!url) return;
    if (!validURL(url)) return message('Bitte eine vollständige Adresse mit https:// eingeben');
    Object.assign(v, { url, action: 'url', target: url, label: new URL(url).hostname.replace(/^www\./, '') });
  }
  if (!fits(cellsOf(v), itemsOf(page))) {
    const again = freeSlot(itemsOf(page), cellsOf(v).cw, cellsOf(v).rh);
    if (!again) return message('Kein freies Feld mehr');
    Object.assign(v, rectOf(again));
  }
  if (await commit((s) => mutateItems(s, (list) => [...list, v], page), `${kindName[v.kind] || 'Kachel'} hinzugefügt`)) {
    view = page;
    select(v.id);
  }
}
const addNavaTube = (at) => addBlock('app', at, { label: 'NavaTube', logo: 'youtube', action: 'page', target: 'youtube' });
function addLibrary(id, at) {
  if (LIBRARIES[id]) return addBlock('app', at, { label: LIBRARIES[id], logo: id, action: 'library', target: id });
  const l = libraries.find((x) => x.id === id);
  if (l) addBlock('app', at, { label: l.name, color: l.color || '#1c3d6e', action: 'library', target: id });
}
async function saveLibraries(list, note) {
  if (busy) return false;
  busy = true;
  try {
    if (backend()) {
      const saved = await backend().SaveLibraries(doc.revision, list);
      adopt(saved);
    } else {
      libraries = list;
      doc.revision++;
    }
    dirty = true;
    message(note);
    return true;
  } catch (e) {
    message(String(e?.message || e));
    return false;
  } finally {
    busy = false;
    draw();
    drawAddPanel();
  }
}
async function newLibrary() {
  if (libraries.length >= 12) return message('Höchstens 12 eigene Mediatheken');
  const url = await ask({ title: 'Mediathek hinzufügen', text: 'Adresse der Mediathek (opennava.mediathek/1 oder ein Video-Feed als RSS/Atom):', value: 'https://', ok: 'Weiter' });
  if (!url) return;
  if (!/^https:\/\/[^\s]+$/.test(url.trim()) || !validURL(url.trim())) return message('Bitte eine vollständige Adresse mit https:// eingeben');
  const host = new URL(url.trim()).hostname.replace(/^www\./, '');
  const name = await ask({ title: 'Name der Mediathek', text: 'So heißt sie auf dem Fernseher.', value: host, ok: 'Hinzufügen' });
  if (!name?.trim()) return;
  const base = name.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'mediathek';
  let id = /^[a-z0-9]/.test(base) && base.length > 1 ? base : 'm-' + base;
  while (LIBRARIES[id] || libraries.some((l) => l.id === id)) id = base.slice(0, 20) + '-' + uid().slice(0, 4).toLowerCase();
  if (!(await saveLibraries([...libraries, { id, name: name.trim().slice(0, 60), url: url.trim() }], `Mediathek „${name.trim()}“ hinzugefügt`))) return;
  if (editable() && freeSlot(itemsOf(), 1, 1)) addLibrary(id);
  else message(`Mediathek „${name.trim()}“ hinzugefügt – mach ein Feld frei, um sie als Kachel einzufügen`);
}
async function removeLibrary(l) {
  const yes = await ask({ title: `Mediathek „${l.name}“ entfernen?`, text: 'Kacheln, die sie öffnen, öffnen danach die Übersicht der Mediatheken.', ok: 'Entfernen', danger: true });
  if (!yes) return;
  const unlink = (v) => (v.action === 'library' && v.target === l.id ? { ...v, action: 'page', target: 'library' } : v);
  const fixMenu = (m) => m.map((e) => ({ ...unlink(e), children: fixMenu(e.children || []) }));
  const used = [doc.items, ...doc.pages.map((p) => p.items)].flat().some((v) => v.action === 'library' && v.target === l.id);
  if (used)
    await commit((s) => {
      s.items = s.items.map(unlink);
      s.pages = s.pages.map((p) => ({ ...p, items: p.items.map(unlink) }));
      s.menu = fixMenu(s.menu);
    });
  await saveLibraries(libraries.filter((x) => x.id !== l.id), 'Mediathek entfernt');
}
const addApp = (key, at) => addBlock('app', at, { label: brands[key].name, logo: key, action: 'app', target: key });
function drawAddPanel() {
  const navaTube = el('button', { className: 'brand navatube', title: 'NavaTube hinzufügen – YouTube in OpenNava', draggable: true }, el('img', { src: brands.youtube?.src || '', alt: '' }), el('b', { textContent: 'NavaTube' }));
  navaTube.onclick = () => addNavaTube();
  navaTube.ondragstart = (e) => e.dataTransfer.setData('text/nava', 'navatube:');
  const libraryButton = (id, name, style, logo) => {
    const b = el('button', { className: 'brand library', title: `${name} als Kachel einfügen`, draggable: true }, logo ? el('img', { src: logo, alt: name }) : el('b', { textContent: name }));
    Object.assign(b.style, style);
    b.onclick = () => addLibrary(id);
    b.ondragstart = (e) => e.dataTransfer.setData('text/nava', 'library:' + id);
    return b;
  };
  $('#library-grid').replaceChildren(
    ...Object.keys(LIBRARIES).map((id) => {
      const b = brands[id];
      const back = b?.cover ? `linear-gradient(rgb(4 13 24 / .15), rgb(4 13 24 / .55)), url(${b.cover}) center / cover` : b?.bg || '#1c3d6e';
      const button = libraryButton(id, LIBRARIES[id], { background: back }, b?.src);
      button.classList.toggle('cover', !!b?.cover);
      return button;
    }),
    ...libraries.map((l) => {
      const b = libraryButton(l.id, l.name, { background: l.color || '#1c3d6e' });
      b.oncontextmenu = (e) => {
        e.preventDefault();
        openContext(e, [
          { label: 'Als Kachel einfügen', run: () => addLibrary(l.id) },
          { label: 'Mediathek entfernen', danger: true, run: () => removeLibrary(l) },
        ]);
      };
      b.title += ' · Rechtsklick zum Entfernen';
      return b;
    }),
    el('button', { className: 'brand add-library', title: 'Eigene Mediathek über ihre Adresse hinzufügen', textContent: '+ Eigene', onclick: () => newLibrary() }),
  );
  $('#app-grid').replaceChildren(
    navaTube,
    ...Object.values(brands).filter((b) => !LIBRARIES[b.key]).map((b) => {
      const button = el('button', { className: 'brand', title: b.name + ' hinzufügen', draggable: true }, el('img', { src: b.src, alt: b.name }));
      button.style.background = b.bg2 ? `linear-gradient(135deg, ${b.bg}, ${b.bg2})` : b.bg;
      button.onclick = () => addApp(b.key);
      button.ondragstart = (e) => e.dataTransfer.setData('text/nava', 'app:' + b.key);
      return button;
    }),
  );
  $('#block-list').replaceChildren(
    ...BLOCKS.map((b) => {
      const button = el('button', { className: 'block', draggable: true }, el('i', { textContent: b.icon }), el('span', {}, el('b', { textContent: b.label }), el('small', { textContent: b.hint })));
      button.onclick = () => addBlock(b.kind);
      button.ondragstart = (e) => e.dataTransfer.setData('text/nava', 'block:' + b.kind);
      return button;
    }),
  );
}
function cellAt(e) {
  const box = scene.getBoundingClientRect();
  const k = box.width / 1280;
  const x = (e.clientX - box.left) / k,
    y = (e.clientY - box.top) / k;
  const c = Math.floor((x - GRID.x + GRID.gap / 2) / (COL + GRID.gap));
  const r = Math.floor((y - GRID.y + GRID.gap / 2) / (ROW + GRID.gap));
  return { c: Math.max(0, Math.min(GRID.cols - 1, c)), r: Math.max(0, Math.min(GRID.rows - 1, r)), x, y };
}
scene.addEventListener('dragover', (e) => {
  if (!editable()) return;
  e.preventDefault();
  const { c, r } = cellAt(e);
  for (const n of $$('.free-cell', scene)) n.toggleAttribute('data-over', +n.dataset.c === c && +n.dataset.r === r);
});
scene.addEventListener('dragleave', () => $$('.free-cell', scene).forEach((n) => n.removeAttribute('data-over')));
scene.addEventListener('drop', async (e) => {
  e.preventDefault();
  if (!editable()) return;
  const at = cellAt(e);
  const file = e.dataTransfer.files?.[0];
  if (file) {
    try {
      const image = await storeImage(file);
      await addBlock('photo', at, { kind: 'image', image, label: '' });
    } catch (err) {
      message(String(err?.message || err));
    }
    return;
  }
  const data = e.dataTransfer.getData('text/nava');
  if (data.startsWith('app:')) addApp(data.slice(4), at);
  else if (data.startsWith('navatube:')) addNavaTube(at);
  else if (data.startsWith('library:')) addLibrary(data.slice(8), at);
  else if (data.startsWith('block:')) addBlock(data.slice(6), at);
});

/* ---------- moving and resizing (pointer gestures) ---------- */
function ghost(cells, ok) {
  let g = $('.ghost', scene);
  if (!g) {
    g = el('div', { className: 'ghost' });
    scene.append(g);
  }
  const rect = rectOf(cells);
  Object.assign(g.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
  g.toggleAttribute('data-bad', !ok);
}
// A move onto a tile of the same size swaps the two.
function placeable(id, cells, mode) {
  const items = itemsOf();
  if (fits(cells, items, id)) return 'free';
  if (mode !== 'move') return false;
  const hit = items.filter((v) => v.id !== id && overlaps(cells, cellsOf(v)));
  if (hit.length !== 1) return false;
  const o = cellsOf(hit[0]);
  return o.c === cells.c && o.r === cells.r && o.cw === cells.cw && o.rh === cells.rh ? 'swap' : false;
}
scene.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !editable()) return;
  const tile = e.target.closest('.tile');
  if (!tile) return;
  const v = byId(tile.dataset.id);
  if (!v) return;
  select(v.id);
  const start = cellAt(e);
  const cells = cellsOf(v);
  drag = { id: v.id, mode: e.target.closest('.resize') ? 'resize' : 'move', start, cells, next: cells, moved: false, pointer: e.pointerId, timer: 0 };
  // Holding still opens the options, like a right click (useful on touch screens).
  drag.timer = setTimeout(() => {
    if (drag && !drag.moved) {
      const d = drag;
      drag = null;
      openContext({ clientX: e.clientX, clientY: e.clientY }, tileMenu(byId(d.id)));
    }
  }, 650);
});
scene.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  const at = cellAt(e);
  const k = scene.getBoundingClientRect().width / 1280;
  if (!drag.moved && Math.hypot(at.x - drag.start.x, at.y - drag.start.y) * k < 6) return;
  drag.moved = true;
  clearTimeout(drag.timer);
  // Captured only once it is a drag, so clicks and double clicks keep their real target.
  try {
    scene.setPointerCapture(e.pointerId);
  } catch {}
  scene.dataset.dragging = 'true';
  const c = drag.cells;
  let next;
  if (drag.mode === 'move') {
    const step = editorSettings.snap || 1;
    const snap = (delta) => Math.round(delta / step) * step;
    const dc = Math.round(snap(at.x - drag.start.x) / (COL + GRID.gap));
    const dr = Math.round(snap(at.y - drag.start.y) / (ROW + GRID.gap));
    next = { ...c, c: Math.max(0, Math.min(GRID.cols - c.cw, c.c + dc)), r: Math.max(0, Math.min(GRID.rows - c.rh, c.r + dr)) };
  } else {
    const origin = rectOf(c);
    const cw = Math.max(1, Math.min(GRID.cols - c.c, Math.round((at.x - origin.x + GRID.gap) / (COL + GRID.gap))));
    const rh = Math.max(1, Math.min(GRID.rows - c.r, Math.round((at.y - origin.y + GRID.gap) / (ROW + GRID.gap))));
    next = { ...c, cw, rh };
  }
  drag.next = next;
  ghost(next, placeable(drag.id, next, drag.mode));
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  clearTimeout(drag.timer);
  const d = drag;
  drag = null;
  delete scene.dataset.dragging;
  $('.ghost', scene)?.remove();
  if (!d.moved) return;
  const how = placeable(d.id, d.next, d.mode);
  if (!how) {
    message('Dort ist kein Platz');
    return draw();
  }
  const page = view;
  commit((s) =>
    mutateItems(
      s,
      (list) => {
        const old = cellsOf(list.find((v) => v.id === d.id));
        return list.map((v) => {
          if (v.id === d.id) return { ...v, ...rectOf(d.next) };
          if (how === 'swap' && overlaps(d.next, cellsOf(v))) return { ...v, ...rectOf({ ...old }) };
          return v;
        });
      },
      page,
    ),
  );
}
scene.addEventListener('pointerup', endDrag);
scene.addEventListener('pointercancel', endDrag);

/* ---------- clicks, double clicks, keyboard, swipes ---------- */
function select(id) {
  sel = id;
  for (const n of $$('[data-selected]', scene)) n.removeAttribute('data-selected');
  if (id?.startsWith('menu:')) $(`.pill[data-menu="${id.slice(5)}"]`, scene)?.setAttribute('data-selected', '');
  else if (id) $(`.tile[data-id="${id}"]`, scene)?.setAttribute('data-selected', '');
  drawProps();
}
scene.addEventListener('click', (e) => {
  if (e.target.closest('.overlay, .system-banner')) return;
  const pill = e.target.closest('.pill');
  if (pill) return select('menu:' + pill.dataset.menu);
  const free = e.target.closest('.free-cell');
  if (free) return openContext(e, addMenu({ c: +free.dataset.c, r: +free.dataset.r }));
  if (!e.target.closest('.tile')) select(null);
});
scene.addEventListener('dblclick', (e) => {
  if (e.target.closest('.overlay')) return;
  const pill = e.target.closest('.pill');
  if (pill) return open(doc.menu[+pill.dataset.menu]);
  const tile = e.target.closest('.tile');
  if (tile) open(byId(tile.dataset.id));
});
scene.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const pill = e.target.closest('.pill');
  if (pill) {
    select('menu:' + pill.dataset.menu);
    return openContext(e, menuEntryMenu(+pill.dataset.menu));
  }
  if (!editable()) return;
  const tile = e.target.closest('.tile');
  if (tile) {
    select(tile.dataset.id);
    return openContext(e, tileMenu(byId(tile.dataset.id)));
  }
  const at = cellAt(e);
  if (fits({ c: at.c, r: at.r, cw: 1, rh: 1 }, itemsOf())) openContext(e, addMenu(at));
});
// Two-finger swipe sideways flips through the pages.
let swipe = 0,
  swipeTimer = 0;
scene.addEventListener(
  'wheel',
  (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || e.ctrlKey) return;
    e.preventDefault();
    swipe += e.deltaX;
    clearTimeout(swipeTimer);
    swipeTimer = setTimeout(() => (swipe = 0), 220);
    if (Math.abs(swipe) < 120) return;
    const order = ['home', ...doc.pages.map((p) => p.id)];
    const i = Math.max(0, order.indexOf(view));
    const next = order[Math.max(0, Math.min(order.length - 1, i + Math.sign(swipe)))];
    swipe = 0;
    if (next !== view) go(next);
  },
  { passive: false },
);
document.addEventListener('keydown', (e) => {
  if (document.body.dataset.page !== 'editor' || $('#studio').hidden) return;
  if (e.target.closest?.('input, textarea, select, .dialog')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    return e.shiftKey ? redo() : undo();
  }
  if (e.key === 'Escape') {
    if (!$('#ctx').hidden) return closeContext();
    if ($('.overlay', scene)) return closeOverlay();
    if (view.startsWith('sys:')) return go('home');
    return select(null);
  }
  const v = sel && !sel.startsWith('menu:') ? byId(sel) : null;
  if (!v) return;
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    return removeItem(v);
  }
  if (e.key === 'Enter') return open(v);
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (dir) {
    e.preventDefault();
    const c = cellsOf(v);
    const next = { ...c, c: c.c + dir[0], r: c.r + dir[1] };
    if (!fits(next, itemsOf(), v.id)) return message('Dort ist kein Platz');
    setProp(v, rectOf(next));
  }
});
$('#undo').onclick = undo;
$('#redo').onclick = redo;
$('#restore').onclick = async () => {
  const yes = await ask({
    title: 'Standard wiederherstellen?',
    text: 'Startbildschirm und Menüleiste sehen danach wieder aus wie bei OpenNava ab Werk. Deine eigenen Seiten werden entfernt. Mit „Rückgängig“ kannst du das zurücknehmen.',
    ok: 'Wiederherstellen',
  });
  if (!yes) return;
  view = 'home';
  sel = null;
  commit((s) => {
    s.items = defaultItems(phoneApps.length > 0);
    if (phoneApps.length) s.items.push(myAppsTile());
    s.menu = defaultMenu();
    s.pages = [];
  }, 'Standard wiederhergestellt – noch nicht auf dem Fernseher');
};

/* ---------- what an element opens ---------- */
function closeOverlay() {
  $('.overlay', scene)?.remove();
}
function overlay(...content) {
  closeOverlay();
  const o = el('div', { className: 'overlay' }, ...content);
  o.addEventListener('click', (e) => {
    if (e.target === o || e.target.closest('.ov-close')) closeOverlay();
  });
  o.addEventListener('pointerdown', (e) => e.stopPropagation());
  scene.append(o);
  return o;
}
function emulatorStop(name) {
  overlay(
    el(
      'div',
      { className: 'stop' },
      el('div', { className: 'stop-sign', textContent: '✋' }),
      el('h3', { textContent: 'Halt, stopp! Das ist nur der Emulator.' }),
      el('p', { textContent: `Aber du kannst ${name ? `„${name}“` : 'es'} natürlich auf dem Fernseher ausprobieren.` }),
      el('button', { className: 'ov-close', textContent: 'Verstanden' }),
    ),
  );
}
function open(v) {
  if (!v) return;
  if (v.children?.length) return message('Dieser Menüpunkt öffnet auf dem Fernseher ein Untermenü.');
  let { action, target } = v;
  if (!action) {
    if (v.kind === 'search') return go('sys:search');
    if (v.kind === 'library' || v.kind === 'youtube') [action, target] = ['page', v.kind];
    else if (v.kind === 'live') [action, target] = ['page', 'live'];
    else if (v.kind === 'link') [action, target] = ['url', v.url];
    else if (v.kind === 'myapps') return emulatorStop(phoneApps[0]);
    else return message('Diese Kachel öffnet nichts. Über „Öffnet“ legst du fest, was passiert.');
  }
  if (action === 'page') {
    if (target === 'home') return go('home');
    if (pageOf(target)) return go(target);
    if (target === 'live') return emulatorStop('Live-TV');
    return go('sys:' + target);
  }
  if (action === 'library') return go('sys:library:' + target);
  if (action === 'app') return emulatorStop(brands[target]?.name || v.label);
  if (action === 'url') return emulatorStop(targetLabel('url', target));
  emulatorStop(v.label);
}

/* ---------- context menu ---------- */
function openContext(e, entries) {
  const ctx = $('#ctx');
  ctx.replaceChildren(
    ...entries.filter(Boolean).map((entry) => {
      if (entry.sep) return el('hr');
      if (entry.row) return el('div', { className: 'ctx-row' }, entry.title ? el('small', { textContent: entry.title }) : null, el('div', {}, ...entry.row));
      const b = el('button', { role: 'menuitem', textContent: entry.label, className: entry.danger ? 'danger' : '', disabled: !!entry.disabled });
      b.onclick = () => {
        closeContext();
        entry.run();
      };
      return b;
    }),
  );
  ctx.hidden = false;
  const w = ctx.offsetWidth,
    h = ctx.offsetHeight;
  ctx.style.left = Math.max(8, Math.min(e.clientX, innerWidth - w - 8)) + 'px';
  ctx.style.top = Math.max(8, Math.min(e.clientY, innerHeight - h - 8)) + 'px';
  ctx.querySelector('button:not(:disabled)')?.focus();
}
function closeContext() {
  $('#ctx').hidden = true;
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#ctx')) closeContext();
});
$('#ctx').addEventListener('keydown', (e) => {
  const buttons = $$('#ctx button:not(:disabled)');
  const i = buttons.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  }
  if (e.key === 'Escape') closeContext();
});
window.addEventListener('blur', closeContext);
function sizeFor(v, s) {
  const items = itemsOf();
  const c = cellsOf(v);
  const next = { ...c, cw: s.cw, rh: s.rh };
  next.c = Math.min(next.c, GRID.cols - next.cw);
  next.r = Math.min(next.r, GRID.rows - next.rh);
  if (fits(next, items, v.id)) return next;
  return freeSlot(items.filter((x) => x.id !== v.id), s.cw, s.rh);
}
function sizeButtons(v) {
  const c = cellsOf(v);
  return SIZES.map((s) => {
    const b = el('button', { className: 'size-chip', title: s.name, 'aria-label': `Größe ${s.name}`, disabled: !sizeFor(v, s) }, el('i'));
    b.firstChild.style.cssText = `--w:${s.cw};--h:${s.rh}`;
    if (s.cw === c.cw && s.rh === c.rh) b.dataset.on = '';
    b.onclick = () => {
      closeContext();
      const next = sizeFor(v, s);
      if (next) setProp(v, rectOf(next));
    };
    return b;
  });
}
function colorButtons(v) {
  return COLORS.map(([value, name]) => {
    const b = el('button', { className: 'swatch-chip', title: name, 'aria-label': `Farbe ${name}` });
    b.style.background = value || 'conic-gradient(#e8d9fb, #1c3d6e, #a2385c, #e8d9fb)';
    if ((v.color || '') === value) b.dataset.on = '';
    b.onclick = () => {
      closeContext();
      setProp(v, { color: value || undefined, color2: undefined, textColor: undefined });
    };
    return b;
  });
}
function focusOpens(id) {
  select(id);
  $('#props .opens select')?.focus();
}
function tileMenu(v) {
  if (!v) return [];
  const fixedName = ['app', 'clock', 'date', 'search'].includes(v.kind);
  if (fixedTile(v))
    return [
      { label: 'Öffnen wie auf dem Fernseher', run: () => open(v) },
      { sep: true },
      { title: 'Größe', row: sizeButtons(v) },
      { sep: true },
      { label: 'Entfernen – das Suchfeld bleibt immer', disabled: true },
    ];
  return [
    { label: 'Öffnen wie auf dem Fernseher', run: () => open(v) },
    { label: 'Umbenennen …', disabled: fixedName, run: () => renameItem(v) },
    { label: 'Öffnet …', disabled: v.kind === 'myapps', run: () => focusOpens(v.id) },
    { label: v.image ? 'Anderes Bild …' : 'Bild wählen …', disabled: !pictureAllowed(v), run: () => chooseImage(v) },
    v.image && v.kind !== 'image' ? { label: 'Bild entfernen', run: () => setProp(v, { image: undefined }) } : null,
    { sep: true },
    { title: 'Größe', row: sizeButtons(v) },
    { title: 'Farbe', row: colorButtons(v) },
    { sep: true },
    { label: 'Duplizieren', disabled: NATIVE.includes(v.kind) || v.kind === 'myapps', run: () => duplicate(v) },
    { label: 'Entfernen', danger: true, run: () => removeItem(v) },
  ];
}
function addMenu(at) {
  const apps = ['netflix', 'youtube', 'prime', 'disney', 'spotify']
    .filter((k) => brands[k])
    .map((k) => {
      const b = el('button', { className: 'brand mini', title: brands[k].name }, el('img', { src: brands[k].src, alt: brands[k].name }));
      b.style.background = brands[k].bg;
      b.onclick = () => {
        closeContext();
        addApp(k, at);
      };
      return b;
    });
  return [
    { title: 'App hier einfügen', row: apps },
    { sep: true },
    { label: 'NavaTube einfügen', run: () => addNavaTube(at) },
    ...[...Object.keys(LIBRARIES), ...libraries.map((l) => l.id)].map((id) => ({ label: `${libraryName(id)} einfügen`, run: () => addLibrary(id, at) })),
    { sep: true },
    ...BLOCKS.filter((b) => !NATIVE.includes(b.kind) && !(b.kind === 'myapps' && exists('myapps'))).map((b) => ({ label: `${b.label} einfügen`, run: () => addBlock(b.kind, at) })),
  ];
}
function menuEntryMenu(i) {
  const entry = doc.menu[i];
  return [
    { label: 'Öffnen wie auf dem Fernseher', run: () => open(entry) },
    { label: 'Umbenennen …', run: () => renameMenu(i) },
    { label: 'Öffnet …', run: () => focusOpens('menu:' + i) },
    { sep: true },
    { label: '← Nach links', disabled: i === 0, run: () => moveMenu(i, -1) },
    { label: 'Nach rechts →', disabled: i === doc.menu.length - 1, run: () => moveMenu(i, 1) },
    { sep: true },
    { label: 'Neuer Menüpunkt daneben', disabled: doc.menu.length >= 8, run: () => addMenuEntry(i + 1) },
    { label: 'Entfernen', danger: true, disabled: doc.menu.length <= 1, run: () => removeMenu(i) },
  ];
}

/* ---------- edits ---------- */
function setProp(v, patch) {
  const page = view;
  return commit((s) => mutateItems(s, (list) => list.map((x) => (x.id === v.id ? clean({ ...x, ...patch }) : x)), page));
}
async function renameItem(v) {
  const label = await ask({ title: 'Umbenennen', value: v.label || '', ok: 'Speichern' });
  if (label !== null) setProp(v, { label: label.slice(0, 200) });
}
async function chooseImage(v) {
  const image = await pickImage(v.label || '');
  if (image) setProp(v, { image });
}
function duplicate(v) {
  const items = itemsOf();
  const c = cellsOf(v);
  const cells = freeSlot(items, c.cw, c.rh) || freeSlot(items, 1, 1);
  if (!cells) return message('Kein freies Feld mehr');
  const copy = { ...clone(v), id: uid(v.kind.slice(0, 3)), ...rectOf(cells) };
  const page = view;
  sel = copy.id;
  commit((s) => mutateItems(s, (list) => [...list, copy], page), 'Dupliziert');
}
function removeItem(v) {
  if (fixedTile(v)) return message('Das Suchfeld bleibt – du kannst es verschieben und bis auf ein Feld verkleinern.');
  const page = view;
  sel = null;
  commit((s) => mutateItems(s, (list) => list.filter((x) => x.id !== v.id), page), `„${v.label || kindName[v.kind]}“ entfernt – Rückgängig mit ⌘Z`);
}
async function renameMenu(i) {
  const label = await ask({ title: 'Menüpunkt umbenennen', value: doc.menu[i].label, ok: 'Speichern' });
  if (!label?.trim()) return;
  commit((s) => void (s.menu[i].label = label.trim().slice(0, 40)));
}
function moveMenu(i, d) {
  const j = i + d;
  if (j < 0 || j >= doc.menu.length) return;
  sel = 'menu:' + j;
  commit((s) => void ([s.menu[i], s.menu[j]] = [s.menu[j], s.menu[i]]));
}
function addMenuEntry(at = doc.menu.length) {
  if (doc.menu.length >= 8) return message('Höchstens 8 Menüpunkte');
  sel = 'menu:' + at;
  commit((s) => void s.menu.splice(at, 0, { id: uid('m'), label: 'Neu', action: 'page', target: 'home', children: [] }), 'Menüpunkt hinzugefügt');
}
function removeMenu(i) {
  if (doc.menu.length <= 1) return;
  sel = null;
  commit((s) => void s.menu.splice(i, 1), 'Menüpunkt entfernt');
}

/* ---------- properties panel ---------- */
// "Öffnet": one list with pages, own pages, apps and web addresses.
function opensEditor(value, onChange, { allowNone }) {
  const select = el('select', { 'aria-label': 'Öffnet' });
  const group = (label, options) => select.append(el('optgroup', { label }, ...options.map(([v, t]) => el('option', { value: v, textContent: t }))));
  if (allowNone) select.append(el('option', { value: '', textContent: 'Nichts' }));
  group('Seiten des Fernsehers', Object.entries(SYSTEM_PAGES).map(([k, t]) => ['page:' + k, t]));
  group('Eigene Seiten', [...doc.pages.map((p) => ['page:' + p.id, p.title]), ['new-page', '+ Neue Seite …']]);
  group('Mediathek', [...Object.keys(LIBRARIES), ...libraries.map((l) => l.id)].map((id) => ['library:' + id, libraryName(id)]));
  group('App starten', Object.values(brands).map((b) => ['app:' + b.key, b.name]));
  group('Webseite', [['url', value.action === 'url' ? targetLabel('url', value.target) : 'Webadresse …']]);
  const current = value.action === 'url' ? 'url' : value.action ? `${value.action}:${value.target}` : '';
  if (current && ![...select.options].some((o) => o.value === current)) select.prepend(el('option', { value: current, textContent: targetLabel(value.action, value.target) }));
  select.value = current;
  select.onchange = async () => {
    const v = select.value;
    if (v === 'new-page') {
      const id = await newPage();
      return id ? onChange({ action: 'page', target: id }) : draw();
    }
    if (v === 'url') {
      const url = await ask({ title: 'Webseite', text: 'Welche Adresse?', value: value.action === 'url' ? value.target : 'https://', ok: 'Übernehmen' });
      if (url && validURL(url)) return onChange({ action: 'url', target: url });
      if (url) message('Bitte eine vollständige Adresse mit https:// eingeben');
      return draw();
    }
    if (!v) return onChange({ action: undefined, target: undefined });
    const [action, ...rest] = v.split(':');
    onChange({ action, target: rest.join(':') });
  };
  return el('label', { className: 'opens' }, el('span', { textContent: 'Öffnet' }), select);
}
function drawProps() {
  const props = $('#props');
  if (!doc) return;
  if (sel?.startsWith('menu:')) return drawMenuProps(props, +sel.slice(5));
  const v = sel ? byId(sel) : null;
  if (!v) {
    const own = pageOf(view);
    const system = view.startsWith('sys:');
    props.replaceChildren(
      ...[
      el('h2', { textContent: own ? own.title : system ? 'Seite des Fernsehers' : 'Startseite' }),
      el('p', { className: 'hint', textContent: system ? 'Diese Seite zeigt der Fernseher selbst. Mit „← Zurück“ kommst du zur Startseite.' : 'Klicke auf eine lila umrandete Kachel oder auf die Menüleiste, um sie zu bearbeiten. Freie Felder füllst du mit einem Klick.' }),
      own ? el('div', { className: 'prop-actions' }, el('button', { textContent: 'Umbenennen', onclick: () => renamePage(own) }), el('button', { className: 'danger', textContent: 'Seite löschen', onclick: () => deletePage(own) })) : null,
      el('h3', { textContent: 'Menüleiste' }),
      el('p', { className: 'hint', textContent: doc.menu.map((m) => m.label).join(' · ') }),
      el('button', { className: 'wide', textContent: 'Menüleiste bearbeiten', onclick: () => select('menu:0') }),
      el(
        'div',
        { className: 'tips' },
        el('b', { textContent: 'So geht’s' }),
        el(
          'ul',
          {},
          ...['Ziehen verschiebt eine Kachel, die Ecke unten rechts ändert die Größe.', 'Doppelklick zeigt, was sich öffnet.', 'Rechtsklick oder langes Drücken zeigt alle Optionen.', 'Zwei Finger seitlich wischen wechselt die Seite.', '⌘Z macht alles rückgängig.'].map((t) => el('li', { textContent: t })),
        ),
      ),
    ].filter(Boolean));
    return;
  }
  const c = cellsOf(v);
  if (fixedTile(v)) {
    props.replaceChildren(
      el('h2', { textContent: 'Suchfeld' }),
      el('p', { className: 'kind', textContent: `Suchfeld · ${SIZES.find((s) => s.cw === c.cw && s.rh === c.rh)?.name || `${c.cw} × ${c.rh}`}` }),
      el('p', { className: 'hint', textContent: 'Damit sucht man auf dem Fernseher in Mediatheken und YouTube. Du kannst es verschieben und bis auf ein Feld verkleinern – dann zeigt es nur die Lupe. Löschen lässt es sich nicht.' }),
      el('h3', { textContent: 'Größe' }),
      el('div', { className: 'chips' }, ...sizeButtons(v)),
      el('div', { className: 'prop-actions' }, el('button', { textContent: 'Öffnen', onclick: () => open(v) })),
    );
    return;
  }
  const fixedName = ['app', 'clock', 'date'].includes(v.kind);
  const nameInput = fixedName ? null : el('input', { value: v.label || '', maxLength: 200 });
  if (nameInput) nameInput.onchange = () => setProp(v, { label: nameInput.value });
  props.replaceChildren(
      ...[
    el('h2', { textContent: v.label || kindName[v.kind] }),
    el('p', { className: 'kind', textContent: `${kindName[v.kind] || 'Kachel'} · ${SIZES.find((s) => s.cw === c.cw && s.rh === c.rh)?.name || `${c.cw} × ${c.rh}`}` }),
    nameInput ? el('label', {}, el('span', { textContent: v.kind === 'text' ? 'Text' : 'Name' }), nameInput) : null,
    v.kind === 'myapps'
      ? el('p', { className: 'hint', textContent: 'Zeigt die Apps, die in der OpenNava-Handy-App angeheftet sind. Welche Apps und in welcher Reihenfolge, legst du auf dem Handy fest.' })
      : opensEditor(NATIVE.includes(v.kind) && !v.action ? { action: 'page', target: v.kind } : v, (patch) => setProp(v, patch), { allowNone: !NATIVE.includes(v.kind) }),
    el('h3', { textContent: 'Größe' }),
    el('div', { className: 'chips' }, ...sizeButtons(v)),
    el('h3', { textContent: 'Farbe' }),
    el('div', { className: 'chips' }, ...colorButtons(v)),
    pictureAllowed(v)
      ? el('div', { className: 'prop-actions' }, el('button', { textContent: v.image ? 'Anderes Bild' : 'Bild wählen', onclick: () => chooseImage(v) }), v.image && v.kind !== 'image' ? el('button', { textContent: 'Bild entfernen', onclick: () => setProp(v, { image: undefined }) }) : null)
      : null,
    el('div', { className: 'prop-actions' }, el('button', { textContent: 'Öffnen', onclick: () => open(v) }), el('button', { className: 'danger', textContent: 'Entfernen', onclick: () => removeItem(v) })),
    ].filter(Boolean));
}
function drawMenuProps(props, active) {
  const list = el('ol', { className: 'menu-list' });
  doc.menu.forEach((entry, i) => {
    const input = el('input', { value: entry.label, maxLength: 40, 'aria-label': 'Name des Menüpunkts' });
    input.onchange = () => input.value.trim() && commit((s) => void (s.menu[i].label = input.value.trim()));
    input.onfocus = () => {
      sel = 'menu:' + i;
      $$('.menu-list li').forEach((li, j) => li.toggleAttribute('data-on', j === i));
      $$('.pill', scene).forEach((p) => p.toggleAttribute('data-selected', +p.dataset.menu === i));
    };
    const opens = entry.children?.length
      ? el('p', { className: 'hint', textContent: `Untermenü: ${entry.children.map((x) => x.label).join(', ')}` })
      : opensEditor(entry, (patch) => commit((s) => void Object.assign(s.menu[i], { action: patch.action || 'page', target: patch.target || 'home' })), { allowNone: false });
    const li = el(
      'li',
      { draggable: true },
      el('span', { className: 'grip', textContent: '⋮⋮', title: 'Ziehen zum Sortieren' }),
      el('div', { className: 'menu-fields' }, input, opens),
      el(
        'div',
        { className: 'menu-buttons' },
        el('button', { className: 'icon', title: 'Nach oben', textContent: '↑', disabled: i === 0, onclick: () => moveMenu(i, -1) }),
        el('button', { className: 'icon', title: 'Nach unten', textContent: '↓', disabled: i === doc.menu.length - 1, onclick: () => moveMenu(i, 1) }),
        el('button', { className: 'icon danger', title: 'Entfernen', textContent: '×', disabled: doc.menu.length <= 1, onclick: () => removeMenu(i) }),
      ),
    );
    if (i === active) li.dataset.on = '';
    li.ondragstart = (e) => e.dataTransfer.setData('text/menu', String(i));
    li.ondragover = (e) => {
      e.preventDefault();
      li.dataset.over = '';
    };
    li.ondragleave = () => delete li.dataset.over;
    li.ondrop = (e) => {
      e.preventDefault();
      const from = +e.dataTransfer.getData('text/menu');
      if (Number.isNaN(from) || from === i) return draw();
      sel = 'menu:' + i;
      commit((s) => {
        const [m] = s.menu.splice(from, 1);
        s.menu.splice(i, 0, m);
      });
    };
    list.append(li);
  });
  props.replaceChildren(
      ...[
    el('h2', { textContent: 'Menüleiste' }),
    el('p', { className: 'hint', textContent: 'Namen ändern, Reihenfolge ziehen und festlegen, was jeder Punkt öffnet.' }),
    list,
    el('button', { className: 'wide', textContent: '+ Menüpunkt', disabled: doc.menu.length >= 8, onclick: () => addMenuEntry() }),
    el('button', { className: 'wide quiet', textContent: 'Fertig', onclick: () => select(null) }),
    ].filter(Boolean));
}

/* ---------- start ---------- */
async function init() {
  drawAddPanel();
  await connectTV();
  // Coming back to the editor asks the television again, so the view stays current.
  new MutationObserver(() => {
    if (document.body.dataset.page === 'editor' && !busy) connectTV();
  }).observe(document.body, { attributes: true, attributeFilter: ['data-page'] });
}
window.navaEditor = {
  ready: init().catch((e) => {
    console.error(e);
    gate('offline', String(e?.message || e));
  }),
  getDraft: () => doc && { revision: doc.revision, items: clone(doc.items), menu: clone(doc.menu), pages: clone(doc.pages) },
  applySettings: (settings) => {
    editorSettings = { ...settings };
  },
  scale,
};
