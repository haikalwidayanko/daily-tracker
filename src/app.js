{
/* ---------- util ---------- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, '0');
const dk = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pk = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = pk(k); d.setDate(d.getDate() + n); return dk(d); };
const todayK = () => dk(new Date());
const nowHM = () => { const n = new Date(); return `${pad(n.getHours())}:${pad(n.getMinutes())}`; };
const fmtLong = k => pk(k).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtDay = k => pk(k).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtShort = k => pk(k).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
const dot = t => String(t || '').replace(':', '.');
const MOOD = ['Buruk', 'Kurang', 'Biasa', 'Baik', 'Mantap'];
const ENERGY = ['Habis', 'Lemah', 'Cukup', 'Segar', 'Penuh'];
const PH = 'Tulis sesuatu…  (# judul, - poin, [] checklist, > kutipan)';
const DEFAULT_CATS = [
  { id: 'keuangan', name: 'Keuangan', color: '#16a34a' },
  { id: 'karir', name: 'Karir', color: '#2563eb' },
  { id: 'hobi', name: 'Hobi', color: '#f97316' },
  { id: 'pribadi', name: 'Pribadi', color: '#db2777' }
];
const safeColor = v => /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#8a8a85';

/* ---------- state & simpan ---------- */
let state = null;
let view = { type: 'day', date: todayK() };
let todoFilter = 'all';
const blank = () => ({ version: 2, days: {}, habits: [], pages: [], cats: DEFAULT_CATS.map(c => ({ ...c })) });
const day = (k, make) => {
  let d = state.days[k];
  if (!d && make) d = state.days[k] = { mood: 0, energy: 0, todos: [], habits: {}, blocks: [] };
  return d || { mood: 0, energy: 0, todos: [], habits: {}, blocks: [] };
};
const cat = id => state.cats.find(c => c.id === id) || null;
const cvar = id => { const c = cat(id); return c ? `--c:${safeColor(c.color)}` : ''; };
const chip = (id, attrs = '') => { const c = cat(id); return c ? `<button type="button" class="chip" style="--c:${safeColor(c.color)}" ${attrs}>${esc(c.name)}</button>` : `<button type="button" class="chip none" ${attrs}>Tanpa area</button>`; };

let saveTimer = null;
function save() {
  if (!state) return;
  $('#saveState').textContent = 'Menyimpan…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try { await window.store.save(state); $('#saveState').textContent = 'Tersimpan ' + new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); }
    catch (e) { $('#saveState').textContent = 'Gagal menyimpan: ' + e.message; }
  }, 350);
}
function flush() { if (saveTimer && state) { clearTimeout(saveTimer); saveTimer = null; window.store.saveSync(state); } }
window.addEventListener('beforeunload', flush);

/* undo untuk aksi hapus */
let undoSnap = null, toastTimer = null;
function snapshot(msg) {
  undoSnap = JSON.stringify(state);
  $('#toastMsg').textContent = msg;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; undoSnap = null; }, 7000);
}
$('#toastUndo').addEventListener('click', () => {
  if (!undoSnap) return;
  state = JSON.parse(undoSnap); undoSnap = null; $('#toast').hidden = true;
  if (view.type === 'page' && !state.pages.find(p => p.id === view.id)) view = { type: 'day', date: todayK() };
  if (view.type === 'area' && !cat(view.id)) view = { type: 'day', date: todayK() };
  save(); render();
});

/* to-do yang belum selesai dari hari sebelumnya pindah ke hari ini */
function carryOver() {
  const t = todayK();
  let moved = 0;
  for (const k of Object.keys(state.days)) {
    if (k >= t) continue;
    const d = state.days[k];
    const left = d.todos.filter(x => !x.done);
    if (!left.length) continue;
    d.todos = d.todos.filter(x => x.done);
    const td = day(t, true);
    for (const x of left) td.todos.push({ ...x, from: x.from || k });
    moved += left.length;
  }
  if (moved) save();
}

/* ---------- menu pilih area ---------- */
let menuClose = null;
function openCatMenu(anchor, current, onPick) {
  const m = $('#menu');
  m.innerHTML = state.cats.map(c => `<button type="button" role="menuitemradio" aria-checked="${c.id === current}" data-id="${esc(c.id)}"><span class="dot" style="--c:${safeColor(c.color)}"></span>${esc(c.name)}</button>`).join('')
    + `<button type="button" role="menuitemradio" aria-checked="${!current}" data-id=""><span class="dot none"></span>Tanpa area</button>`;
  m.hidden = false;
  const r = anchor.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;
  m.style.left = Math.min(r.left, innerWidth - mw - 8) + 'px';
  m.style.top = (r.bottom + mh + 8 > innerHeight ? r.top - mh - 6 : r.bottom + 6) + 'px';
  (m.querySelector('[aria-checked=true]') || m.firstChild).focus();
  const close = () => { m.hidden = true; document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', key, true); menuClose = null; };
  const outside = e => { if (!m.contains(e.target)) close(); };
  const key = e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); anchor.focus(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const bs = [...m.querySelectorAll('button')], i = bs.indexOf(document.activeElement); bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus(); }
  };
  m.onclick = e => { const b = e.target.closest('button'); if (!b) return; close(); onPick(b.dataset.id || null); };
  menuClose?.(); menuClose = close;
  setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', key, true); }, 0);
}

/* ---------- quick add pintar ---------- */
// "14.00 Meeting vendor #karir !" -> jam 14:00, area Karir, penting. "besok" -> dijadwalkan besok.
function parseQuick(raw) {
  let text = ' ' + raw + ' ', time = '', catId = null, pri = false, offset = 0;
  const tm = text.match(/\s(?:jam\s)?([01]?\d|2[0-3])[.:]([0-5]\d)(?=\s)/i);
  if (tm) { time = `${pad(+tm[1])}:${tm[2]}`; text = text.replace(tm[0], ' '); }
  text = text.replace(/\s#([\p{L}\d-]{2,})(?=\s)/gu, (m, w) => {
    const c = state.cats.find(c => c.name.toLowerCase().startsWith(w.toLowerCase()) || c.id === w.toLowerCase());
    if (c && !catId) { catId = c.id; return ' '; }
    return m;
  });
  if (/\s!(?=\s)/.test(text)) { pri = true; text = text.replace(/\s!(?=\s)/g, ' '); }
  if (/\sbesok(?=\s)/i.test(text)) { offset = 1; text = text.replace(/\sbesok(?=\s)/i, ' '); }
  else if (/\slusa(?=\s)/i.test(text)) { offset = 2; text = text.replace(/\slusa(?=\s)/i, ' '); }
  return { text: text.replace(/\s+/g, ' ').trim(), time, cat: catId, pri, offset };
}

/* ---------- editor blok ala Notion ---------- */
const SHORT = [['## ', 'h2'], ['# ', 'h1'], ['- ', 'ul'], ['* ', 'ul'], ['[] ', 'todo'], ['[ ] ', 'todo'], ['> ', 'quote']];
function mountEditor(el, blocks) {
  if (!blocks.length) blocks.push({ id: uid(), type: 'p', text: '' });
  const find = id => blocks.findIndex(b => b.id === id);
  function draw() {
    el.innerHTML = blocks.map(b => `<div class="blk ${b.type}${b.done ? ' done' : ''}${blocks.length === 1 ? ' only' : ''}" data-id="${esc(b.id)}">${b.type === 'todo' ? `<input type="checkbox" class="chk"${b.done ? ' checked' : ''} aria-label="Selesai">` : ''}<div class="t" contenteditable="plaintext-only" spellcheck="false" data-ph="${esc(PH)}"></div></div>`).join('');
    el.querySelectorAll('.blk').forEach((n, i) => { n.querySelector('.t').textContent = blocks[i].text; });
  }
  function caret(t) {
    const s = getSelection(); if (!s.rangeCount || !t.contains(s.anchorNode)) return 0;
    const r = s.getRangeAt(0), pre = r.cloneRange(); pre.selectNodeContents(t); pre.setEnd(r.endContainer, r.endOffset);
    return pre.toString().length;
  }
  function focus(id, off) {
    const n = el.querySelector(`.blk[data-id="${CSS.escape(id)}"] .t`); if (!n) return;
    n.focus();
    const len = n.textContent.length; off = off == null || off > len ? len : off;
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let node, rest = off;
    const r = document.createRange();
    while ((node = w.nextNode())) { if (rest <= node.length) { r.setStart(node, rest); break; } rest -= node.length; }
    if (!node) { r.selectNodeContents(n); r.collapse(false); } else r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  el.addEventListener('input', e => {
    const n = e.target.closest('.blk'); if (!n || !e.target.classList.contains('t')) return;
    const b = blocks[find(n.dataset.id)]; b.text = e.target.textContent;
    const m = SHORT.find(([p]) => b.text.startsWith(p));
    if (m && b.type === 'p') {
      // Ubah tipe di tempat (tanpa gambar ulang) supaya posisi kursor tetap benar
      const t = e.target, tn = t.firstChild;
      if (tn && tn.nodeType === 3 && tn.length >= m[0].length) { const r = document.createRange(); r.setStart(tn, 0); r.setEnd(tn, m[0].length); r.deleteContents(); }
      else t.textContent = b.text.slice(m[0].length);
      b.type = m[1]; b.text = t.textContent; n.classList.replace('p', b.type);
      if (b.type === 'todo') { const c = document.createElement('input'); c.type = 'checkbox'; c.className = 'chk'; c.setAttribute('aria-label', 'Selesai'); n.insertBefore(c, t); }
    }
    save();
  });
  el.addEventListener('change', e => {
    if (!e.target.classList.contains('chk')) return;
    const n = e.target.closest('.blk'), b = blocks[find(n.dataset.id)];
    b.done = e.target.checked; n.classList.toggle('done', b.done); save();
  });
  el.addEventListener('keydown', e => {
    const t = e.target; if (!t.classList || !t.classList.contains('t') || e.isComposing) return;
    const i = find(t.closest('.blk').dataset.id), b = blocks[i];
    const off = caret(t), len = t.textContent.length, sel = getSelection();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      b.text = t.textContent;
      if (!b.text && b.type !== 'p') { b.type = 'p'; draw(); focus(b.id, 0); save(); return; }
      const after = b.text.slice(off); b.text = b.text.slice(0, off);
      const nb = { id: uid(), type: (b.type === 'ul' || b.type === 'todo') ? b.type : 'p', text: after };
      blocks.splice(i + 1, 0, nb); draw(); focus(nb.id, 0); save();
    } else if (e.key === 'Backspace' && off === 0 && sel.isCollapsed) {
      if (b.type !== 'p') { e.preventDefault(); b.type = 'p'; b.done = false; draw(); focus(b.id, 0); save(); }
      else if (i > 0) {
        e.preventDefault();
        const p = blocks[i - 1], pos = p.text.length; p.text += t.textContent;
        blocks.splice(i, 1); draw(); focus(p.id, pos); save();
      }
    } else if (e.key === 'ArrowUp' && off === 0 && i > 0) { e.preventDefault(); focus(blocks[i - 1].id); }
    else if (e.key === 'ArrowDown' && off === len && i < blocks.length - 1) { e.preventDefault(); focus(blocks[i + 1].id, 0); }
  });
  draw();
  return { focusEnd: () => focus(blocks[blocks.length - 1].id) };
}

/* ---------- sidebar ---------- */
function openTodos(catId) {
  const t = todayK(); let n = 0;
  for (const [k, d] of Object.entries(state.days)) if (k >= t) n += d.todos.filter(x => !x.done && (catId === undefined || x.cat === catId)).length;
  return n;
}
function renderSide() {
  $('#navToday').setAttribute('aria-current', view.type === 'day' && view.date === todayK());
  $('#navInsight').setAttribute('aria-current', view.type === 'insight');
  $('#navSettings').setAttribute('aria-current', view.type === 'settings');
  $('#catList').innerHTML = state.cats.map(c => { const n = openTodos(c.id); return `<button type="button" data-area="${esc(c.id)}" aria-current="${view.type === 'area' && view.id === c.id}"><span class="dot" style="--c:${safeColor(c.color)}"></span><span class="t">${esc(c.name)}</span>${n ? `<span class="n">${n}</span>` : ''}</button>`; }).join('');
  $('#pageList').innerHTML = state.pages.length
    ? state.pages.map(p => `<button type="button" data-page="${esc(p.id)}" aria-current="${view.type === 'page' && view.id === p.id}"><span class="dot${cat(p.cat) ? '' : ' none'}" style="${cvar(p.cat)}"></span><span class="t">${esc(p.title || 'Tanpa judul')}</span></button>`).join('')
    : '<p class="tiny">Belum ada halaman. Klik + buat bikin.</p>';
}
$('#pageList').addEventListener('click', e => { const b = e.target.closest('[data-page]'); if (b) go({ type: 'page', id: b.dataset.page }); });
$('#catList').addEventListener('click', e => { const b = e.target.closest('[data-area]'); if (b) go({ type: 'area', id: b.dataset.area }); });
$('#navToday').addEventListener('click', () => go({ type: 'day', date: todayK() }));
$('#navInsight').addEventListener('click', () => go({ type: 'insight' }));
$('#navSettings').addEventListener('click', () => go({ type: 'settings' }));
$('#newPage').addEventListener('click', () => newPage());
$('#openFolder').addEventListener('click', () => window.store.openFolder());
$('#search').addEventListener('input', e => { const q = e.target.value.trim(); if (q) go({ type: 'search', q }, true); else if (view.type === 'search') go({ type: 'day', date: todayK() }); });

function newPage(catId) {
  const p = { id: uid(), title: '', cat: catId || null, blocks: [], created: Date.now(), updated: Date.now() };
  state.pages.push(p); save(); go({ type: 'page', id: p.id });
  setTimeout(() => $('#ptitle')?.focus(), 0);
}
function go(v, keepSearch) {
  view = v;
  menuClose?.();
  if (!keepSearch) $('#search').value = '';
  if (v.type === 'day' && v.date === todayK()) carryOver();
  render();
  if (!keepSearch) $('#main').scrollTop = 0;
}

/* ---------- hari ---------- */
function streak(hid, k) {
  const done = x => !!state.days[x]?.habits?.[hid];
  let d = done(k) ? k : addDays(k, -1), n = 0;
  while (done(d)) { n++; d = addDays(d, -1); }
  return n;
}
const sortTodos = arr => arr.slice().sort((a, b) => (a.done - b.done) || ((a.time ? 0 : 1) - (b.time ? 0 : 1)) || String(a.time || '').localeCompare(String(b.time || '')) || ((b.pri ? 1 : 0) - (a.pri ? 1 : 0)));
function greet() { const h = new Date().getHours(); return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 19 ? 'Selamat sore' : 'Selamat malam'; }
function ring(done, total) {
  const R = 30, C = 2 * Math.PI * R, f = total ? done / total : 0;
  return `<svg class="ring" viewBox="0 0 72 72" role="img" aria-label="${done} dari ${total} tugas selesai"><circle class="bgc" cx="36" cy="36" r="${R}" fill="none" stroke-width="7"/><circle class="fg" cx="36" cy="36" r="${R}" fill="none" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - f)).toFixed(1)}" transform="rotate(-90 36 36)"/><text x="36" y="42" text-anchor="middle">${total ? Math.round(f * 100) + '%' : '–'}</text></svg>`;
}
function todoLi(x, opts = {}) {
  return `<li class="${x.done ? 'done' : ''}" data-id="${esc(x.id)}"${opts.day ? ` data-day="${esc(opts.day)}"` : ''} style="${cvar(x.cat)}">
    <input type="checkbox" class="chk"${x.done ? ' checked' : ''} aria-label="Selesai">
    ${opts.dayLabel ? `<span class="from">${esc(opts.dayLabel)}</span>` : `<button type="button" class="tmb${x.time ? ' on' : ''}" title="Atur jam">${x.time ? esc(dot(x.time)) : '+ jam'}</button>`}
    <input class="txt" value="${esc(x.text)}" aria-label="Tugas">
    ${x.from && !opts.dayLabel ? `<span class="from">dari ${esc(fmtShort(x.from))}</span>` : ''}
    ${chip(x.cat, 'data-catbtn')}
    <button type="button" class="pri" aria-pressed="${!!x.pri}" title="Tandai penting">!</button>
    <button type="button" class="x" title="Hapus" aria-label="Hapus">×</button></li>`;
}
// event to-do dipakai di halaman Hari ini dan halaman Area
function bindTodos(listEl, getDay, rerender) {
  const find = li => { const d = getDay(li); return { d, x: d.todos.find(y => y.id === li.dataset.id) }; };
  listEl.addEventListener('change', e => {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    const { x } = find(li);
    if (e.target.classList.contains('tmi')) { x.time = e.target.value || ''; save(); rerender(); return; }
    if (e.target.classList.contains('chk')) { x.done = e.target.checked; x.doneAt = x.done ? Date.now() : null; save(); rerender(); }
  });
  listEl.addEventListener('input', e => {
    const li = e.target.closest('li[data-id]'); if (!li || !e.target.classList.contains('txt')) return;
    find(li).x.text = e.target.value; save();
  });
  listEl.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.target.classList.contains('txt') || e.target.classList.contains('tmi'))) e.target.blur(); });
  listEl.addEventListener('focusout', e => { if (e.target.classList.contains('tmi')) setTimeout(rerender, 0); });
  listEl.addEventListener('click', e => {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    const { d, x } = find(li);
    if (e.target.closest('.pri')) { x.pri = !x.pri; save(); rerender(); }
    else if (e.target.closest('.x')) { snapshot('Tugas dihapus'); d.todos = d.todos.filter(y => y !== x); save(); rerender(); }
    else if (e.target.closest('[data-catbtn]')) openCatMenu(e.target.closest('[data-catbtn]'), x.cat, id => { x.cat = id; save(); rerender(); });
    else if (e.target.closest('.tmb')) {
      const b = e.target.closest('.tmb'), inp = document.createElement('input');
      inp.type = 'time'; inp.className = 'tmi'; inp.value = x.time || ''; inp.setAttribute('aria-label', 'Jam');
      b.replaceWith(inp); inp.focus(); try { inp.showPicker(); } catch (err) { /* abaikan */ }
    }
  });
}

function renderDay() {
  const k = view.date, d = day(k), t = todayK(), isToday = k === t;
  const diff = Math.round((pk(t) - pk(k)) / 864e5);
  const rel = diff === 0 ? greet() : diff === 1 ? 'Kemarin' : diff === -1 ? 'Besok' : diff > 0 ? diff + ' hari lalu' : Math.abs(diff) + ' hari lagi';
  const all = sortTodos(d.todos);
  const shown = todoFilter === 'all' ? all : all.filter(x => (x.cat || 'none') === todoFilter);
  const open = shown.filter(x => !x.done), done = shown.filter(x => x.done);
  const doneN = d.todos.filter(x => x.done).length;
  const habDone = state.habits.filter(h => d.habits[h.id]).length;
  const timed = d.todos.filter(x => x.time).sort((a, b) => a.time.localeCompare(b.time));
  const hm = nowHM();
  const next = timed.find(x => !x.done && (!isToday || x.time >= hm));
  const fcount = id => d.todos.filter(x => !x.done && (x.cat || 'none') === id).length;
  const seg = (arr, key) => `<div class="seg" data-scale="${key}" role="group">${arr.map((w, i) => `<button type="button" data-v="${i + 1}" aria-pressed="${d[key] === i + 1}">${w}</button>`).join('')}</div>`;

  // timeline: agenda berjam + penanda "sekarang"
  let tl = timed.map(x => ({ h: x.time, x }));
  if (isToday && timed.length) { const i = tl.findIndex(r => r.h > hm); tl.splice(i < 0 ? tl.length : i, 0, { h: hm, now: true }); }

  $('#main').innerHTML = `<div class="wrap">
    <div class="head"><div><p class="kicker">${esc(rel)}</p><h1>${esc(fmtDay(k))}</h1></div>
      <div class="dnav"><button type="button" class="btn sq" id="prev" title="Hari sebelumnya (Alt+←)" aria-label="Hari sebelumnya">‹</button><input type="date" id="pick" value="${k}" aria-label="Pilih tanggal"><button type="button" class="btn sq" id="next" title="Hari berikutnya (Alt+→)" aria-label="Hari berikutnya">›</button>${isToday ? '' : '<button type="button" class="btn go" id="toToday">Hari ini</button>'}</div></div>

    <div class="tiles">
      <div class="card tile">${ring(doneN, d.todos.length)}<div><p class="big">${doneN} dari ${d.todos.length}</p><p class="k">tugas selesai</p></div></div>
      <div class="card tile next"><div style="flex:1"><p class="k">${isToday ? 'Agenda berikutnya' : 'Agenda pertama'}</p>${next ? `<p class="big"><span class="tm">${esc(dot(next.time))}</span> · ${esc(next.text)}</p>` : `<p class="big">${timed.length ? 'Agenda hari ini udah lewat semua' : 'Belum ada agenda berjam'}</p>`}</div></div>
      <div class="card tile"><div class="hbar"><p><span class="big">${habDone}</span><span class="k"> / ${state.habits.length} habit</span></p><div class="track"><div class="fill" style="width:${state.habits.length ? habDone / state.habits.length * 100 : 0}%"></div></div></div></div>
    </div>

    <section class="card"><div class="scales">
      <div class="scale"><p class="lbl">Mood</p>${seg(MOOD, 'mood')}</div>
      <div class="scale"><p class="lbl">Energi</p>${seg(ENERGY, 'energy')}</div>
    </div></section>

    <div class="dayGrid">
      <div class="col">
        <section class="card"><div class="cardHead"><h2>To-do</h2><span class="count">${open.length} belum selesai</span></div>
          <div class="filters">
            <button type="button" class="chip all" data-f="all" aria-pressed="${todoFilter === 'all'}">Semua ${d.todos.filter(x => !x.done).length || ''}</button>
            ${state.cats.map(c => `<button type="button" class="chip" style="--c:${safeColor(c.color)}" data-f="${esc(c.id)}" aria-pressed="${todoFilter === c.id}">${esc(c.name)} ${fcount(c.id) || ''}</button>`).join('')}
          </div>
          <form class="qadd" id="qadd"><input id="todoNew" placeholder="Tambah tugas atau agenda…" autocomplete="off" aria-label="Tugas baru"><button type="submit" class="btn go">Tambah</button></form>
          <p class="qhint">Contoh: <code>14.00 Meeting vendor #karir !</code> · jam, <code>#area</code>, <code>!</code> penting, <code>besok</code></p>
          <ul class="todos" id="todoList">${open.length ? open.map(x => todoLi(x)).join('') : `<li class="empty">${todoFilter === 'all' ? 'Belum ada tugas. Yang belum selesai otomatis pindah ke besok.' : 'Nggak ada tugas di area ini.'}</li>`}
          ${done.length ? `<li class="sepl">Selesai (${done.length})</li>` + done.map(x => todoLi(x)).join('') : ''}</ul>
        </section>
        <section class="card"><div class="cardHead"><h2>Catatan</h2></div><div class="editor" id="ed"></div></section>
      </div>
      <div class="col">
        <section class="card"><div class="cardHead"><h2>Timeline</h2><span class="count">${timed.length} agenda</span></div>
          <ul class="tl">${tl.length ? tl.map(r => r.now ? `<li class="nowline"><span class="h">${esc(dot(r.h))}</span><span class="p"></span><span class="b">Sekarang</span></li>` : `<li class="${r.x.done ? 'isdone' : ''}${isToday && r.h < hm ? ' past' : ''}" style="${cvar(r.x.cat)}"><span class="h">${esc(dot(r.h))}</span><span class="p"></span><span class="b">${esc(r.x.text)}</span></li>`).join('') : '<li class="empty" style="display:block">Kasih jam di tugas, nanti muncul di sini dan di widget desktop.</li>'}</ul>
        </section>
        <section class="card"><div class="cardHead"><h2>Habit</h2><span class="count">${state.habits.length ? habDone + ' dari ' + state.habits.length : ''}</span></div>
          <ul class="habits" id="habitList">${state.habits.length ? state.habits.map(h => { const s = streak(h.id, k); return `<li data-id="${esc(h.id)}"><input type="checkbox" class="chk"${d.habits[h.id] ? ' checked' : ''} aria-label="${esc(h.name)}"><span class="name">${esc(h.name)}</span>${chip(h.cat, 'data-catbtn')}<span class="streak${s >= 3 ? ' hot' : ''}">${s ? s + ' hari' : ''}</span></li>`; }).join('') : '<li class="empty">Belum ada habit. Misalnya Olahraga atau Baca 10 halaman.</li>'}</ul>
          <div class="addline"><input id="habitNew" placeholder="Habit baru, tekan Enter  (bisa pakai #area)" autocomplete="off" aria-label="Habit baru"></div>
        </section>
      </div>
    </div>
  </div>`;

  $('#prev').onclick = () => go({ type: 'day', date: addDays(k, -1) });
  $('#next').onclick = () => go({ type: 'day', date: addDays(k, 1) });
  $('#pick').onchange = e => { if (e.target.value) go({ type: 'day', date: e.target.value }); };
  if ($('#toToday')) $('#toToday').onclick = () => go({ type: 'day', date: t });
  $$('.seg').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const dd = day(k, true), key = g.dataset.scale, v = +b.dataset.v;
    dd[key] = dd[key] === v ? 0 : v; save();
    g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', dd[key] === +x.dataset.v));
  }));
  $('.filters').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { todoFilter = b.dataset.f; renderDay(); } });
  $('#qadd').addEventListener('submit', e => {
    e.preventDefault();
    const raw = $('#todoNew').value.trim(); if (!raw) return;
    const q = parseQuick(raw); if (!q.text) return;
    const target = q.offset ? addDays(k, q.offset) : k;
    day(target, true).todos.push({ id: uid(), text: q.text, time: q.time, cat: q.cat || (todoFilter !== 'all' && todoFilter !== 'none' ? todoFilter : null), done: false, pri: q.pri, created: Date.now() });
    save(); renderDay(); renderSide();
    if (q.offset) { $('#saveState').textContent = 'Dijadwalkan ' + fmtShort(target); }
    $('#todoNew').focus();
  });
  bindTodos($('#todoList'), () => day(k, true), () => { renderDay(); renderSide(); });
  $('#habitList').addEventListener('change', e => {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    const dd = day(k, true); if (e.target.checked) dd.habits[li.dataset.id] = true; else delete dd.habits[li.dataset.id];
    save(); renderDay();
  });
  $('#habitList').addEventListener('click', e => {
    const b = e.target.closest('[data-catbtn]'); if (!b) return;
    const h = state.habits.find(x => x.id === b.closest('li').dataset.id);
    openCatMenu(b, h.cat, id => { h.cat = id; save(); renderDay(); });
  });
  $('#habitNew').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    const q = parseQuick(e.target.value.trim()); if (!q.text) return;
    state.habits.push({ id: uid(), name: q.text, cat: q.cat, created: Date.now() }); save(); renderDay(); $('#habitNew').focus();
  });
  mountEditor($('#ed'), day(k, true).blocks);
}

/* ---------- halaman ---------- */
function renderPage() {
  const p = state.pages.find(x => x.id === view.id);
  if (!p) return go({ type: 'day', date: todayK() });
  $('#main').innerHTML = `<div class="wrap">
    <div class="head" style="margin-bottom:14px"><p class="kicker">Halaman</p><button type="button" class="btn danger" id="delPage">Hapus halaman</button></div>
    <article class="paper" style="${cvar(p.cat)}">
      <input class="ptitle" id="ptitle" placeholder="Tanpa judul" value="${esc(p.title)}" aria-label="Judul halaman">
      <div class="pmeta">${chip(p.cat, 'id="pcat"')}<span>Diubah ${esc(new Date(p.updated).toLocaleString('id-ID', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))}</span></div>
      <div class="editor" id="ed" style="margin-top:14px"></div>
    </article>
    <p class="hint">Tips: ketik # spasi buat judul, - spasi buat poin, [] spasi buat checklist, > spasi buat kutipan.</p>
  </div>`;
  $('#ptitle').addEventListener('input', e => { p.title = e.target.value; p.updated = Date.now(); save(); renderSide(); });
  $('#ptitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ed.focusEnd(); } });
  $('#pcat').onclick = e => openCatMenu(e.currentTarget, p.cat, id => { p.cat = id; save(); renderPage(); renderSide(); });
  $('#delPage').onclick = () => { snapshot('Halaman "' + (p.title || 'Tanpa judul') + '" dihapus'); state.pages = state.pages.filter(x => x !== p); save(); go({ type: 'day', date: todayK() }); };
  const ed = mountEditor($('#ed'), p.blocks);
  $('#ed').addEventListener('input', () => { p.updated = Date.now(); });
}

/* ---------- area (kategori) ---------- */
function renderArea() {
  const c = cat(view.id);
  if (!c) return go({ type: 'day', date: todayK() });
  const t = todayK(), d30 = addDays(t, -29);
  const items = [];
  for (const [k, d] of Object.entries(state.days)) if (k >= t) for (const x of d.todos) if (!x.done && x.cat === c.id) items.push({ k, x });
  items.sort((a, b) => a.k.localeCompare(b.k) || String(a.x.time || '99').localeCompare(String(b.x.time || '99')));
  let done30 = 0;
  for (const [k, d] of Object.entries(state.days)) if (k >= d30 && k <= t) done30 += d.todos.filter(x => x.done && x.cat === c.id).length;
  const pages = state.pages.filter(p => p.cat === c.id);
  const habits = state.habits.filter(h => h.cat === c.id);
  const label = k => k === t ? 'Hari ini' : k === addDays(t, 1) ? 'Besok' : fmtShort(k);
  $('#main').innerHTML = `<div class="wrap">
    <header class="areaHead" style="--c:${safeColor(c.color)}"><p class="kicker">Area</p><h1><span class="dot"></span>${esc(c.name)}</h1>
      <div class="areaStats"><div><b>${items.length}</b><span>tugas terbuka</span></div><div><b>${done30}</b><span>selesai 30 hari</span></div><div><b>${habits.length}</b><span>habit</span></div><div><b>${pages.length}</b><span>halaman</span></div></div>
    </header>
    <div class="dayGrid" style="margin-top:0">
      <section class="card"><div class="cardHead"><h2>Tugas terbuka</h2></div>
        <form class="qadd" id="qadd"><input id="todoNew" placeholder="Tambah tugas ${esc(c.name)} buat hari ini…" autocomplete="off" aria-label="Tugas baru"><button type="submit" class="btn go">Tambah</button></form>
        <p class="qhint">Otomatis masuk area ${esc(c.name)}. Bisa pakai jam dan <code>besok</code>.</p>
        <ul class="todos" id="todoList">${items.length ? items.map(({ k, x }) => todoLi(x, { day: k, dayLabel: label(k) + (x.time ? ' ' + dot(x.time) : '') })).join('') : '<li class="empty">Nggak ada tugas terbuka di area ini.</li>'}</ul>
      </section>
      <div class="col">
        <section class="card"><div class="cardHead"><h2>Halaman</h2><button type="button" class="btn" id="areaNewPage">+ Halaman</button></div>
          <ul class="plist">${pages.length ? pages.map(p => `<li><button type="button" data-page="${esc(p.id)}">${esc(p.title || 'Tanpa judul')}</button><p class="d">Diubah ${esc(new Date(p.updated).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }))}</p></li>`).join('') : '<li class="empty">Belum ada halaman di area ini.</li>'}</ul>
        </section>
        <section class="card"><div class="cardHead"><h2>Habit</h2></div>
          <ul class="habits">${habits.length ? habits.map(h => { const s = streak(h.id, t); return `<li><span class="name">${esc(h.name)}</span><span class="streak${s >= 3 ? ' hot' : ''}">${s ? 'streak ' + s + ' hari' : 'belum ada streak'}</span></li>`; }).join('') : '<li class="empty">Belum ada habit di area ini. Atur area habit di halaman Hari ini.</li>'}</ul>
        </section>
      </div>
    </div>
  </div>`;
  $('#qadd').addEventListener('submit', e => {
    e.preventDefault();
    const q = parseQuick($('#todoNew').value.trim()); if (!q.text) return;
    day(addDays(t, q.offset), true).todos.push({ id: uid(), text: q.text, time: q.time, cat: c.id, done: false, pri: q.pri, created: Date.now() });
    save(); renderArea(); renderSide(); $('#todoNew').focus();
  });
  bindTodos($('#todoList'), li => day(li.dataset.day, true), () => { renderArea(); renderSide(); });
  $('.plist').addEventListener('click', e => { const b = e.target.closest('[data-page]'); if (b) go({ type: 'page', id: b.dataset.page }); });
  $('#areaNewPage').onclick = () => newPage(c.id);
}

/* ---------- insight ---------- */
function renderInsight() {
  const t = todayK();
  const last = n => Array.from({ length: n }, (_, i) => addDays(t, i - n + 1));
  const d30 = last(30), d7 = last(7);
  const logged = d30.filter(k => { const d = state.days[k]; return d && (d.mood || d.energy || d.todos.length || Object.keys(d.habits).length || d.blocks.some(b => b.text)); }).length;
  const moods = d30.map(k => state.days[k]?.mood || 0).filter(Boolean);
  const avg = moods.length ? (moods.reduce((a, b) => a + b, 0) / moods.length) : 0;
  const done7 = d7.reduce((n, k) => n + (state.days[k]?.todos.filter(x => x.done).length || 0), 0);
  const best = state.habits.map(h => ({ h, s: streak(h.id, t) })).sort((a, b) => b.s - a.s)[0];
  // fokus per area: tugas selesai 30 hari
  const per = {}; let tot = 0;
  for (const k of d30) for (const x of state.days[k]?.todos || []) if (x.done) { const id = cat(x.cat) ? x.cat : 'none'; per[id] = (per[id] || 0) + 1; tot++; }
  const rows = [...state.cats.map(c => ({ name: c.name, color: safeColor(c.color), n: per[c.id] || 0 })), ...(per.none ? [{ name: 'Tanpa area', color: '#8a8a85', n: per.none }] : [])].sort((a, b) => b.n - a.n);
  const maxN = Math.max(1, ...rows.map(r => r.n));
  const top = rows[0] && rows[0].n ? rows[0] : null;
  const now = new Date(), y = now.getFullYear(), m = now.getMonth(), dim = new Date(y, m + 1, 0).getDate();
  const mk = i => `${y}-${pad(m + 1)}-${pad(i)}`;
  const monthName = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const title = top ? `Fokus lu paling banyak di ${top.name}` : avg ? `Mood rata-rata lu ${avg.toFixed(1)} dari 5` : 'Insight 30 hari';
  $('#main').innerHTML = `<div class="wrap">
    <div class="head"><div><p class="kicker">30 hari terakhir</p><h1>${esc(title)}</h1></div></div>
    <div class="stats">
      <div class="card stat"><p class="v">${logged}</p><p class="k">hari tercatat dari 30</p></div>
      <div class="card stat"><p class="v">${avg ? avg.toFixed(1) : '–'}</p><p class="k">mood rata-rata${avg ? ' (' + MOOD[Math.round(avg) - 1] + ')' : ''}</p></div>
      <div class="card stat"><p class="v">${done7}</p><p class="k">tugas selesai 7 hari terakhir</p></div>
      <div class="card stat hl"><p class="v">${best && best.s ? best.s + ' hari' : '–'}</p><p class="k">${best && best.s ? 'streak terpanjang: ' + esc(best.h.name) : 'streak habit terpanjang'}</p></div>
    </div>
    <div class="igrid">
      <section class="card"><div class="cardHead"><h2>Mood dan energi</h2><div class="legend"><span>Mood</span><span class="e">Energi</span></div></div>
        <div class="bars">${d30.map(k => { const d = state.days[k] || {}; return `<div class="bar" title="${esc(fmtShort(k))}: mood ${d.mood || '–'}, energi ${d.energy || '–'}"><i style="height:${(d.mood || 0) * 20}%"></i><i class="e" style="height:${(d.energy || 0) * 20}%"></i></div>`; }).join('')}</div>
        <div class="axis"><span>${esc(fmtShort(d30[0]))}</span><span>${esc(fmtShort(d30[14]))}</span><span>Hari ini</span></div>
        ${moods.length ? '' : '<p class="empty">Isi mood dan energi di halaman Hari ini, nanti grafiknya muncul di sini.</p>'}
      </section>
      <section class="card"><div class="cardHead"><h2>Fokus per area</h2><span class="count">${tot} tugas selesai</span></div>
        <div class="cbars">${rows.map(r => `<div class="cbar" style="--c:${r.color}"><div class="top"><span>${esc(r.name)}</span><b>${r.n}</b></div><div class="track"><div class="fill" style="width:${r.n / maxN * 100}%"></div></div></div>`).join('')}</div>
        ${tot ? '' : '<p class="empty">Selesaikan tugas yang ada areanya, nanti kelihatan waktu lu habis ke mana.</p>'}
      </section>
    </div>
    <section class="card"><div class="cardHead"><h2>Habit bulan ${esc(monthName)}</h2></div>
      ${state.habits.length ? `<div class="heat"><table><thead><tr><th></th>${Array.from({ length: dim }, (_, i) => `<th>${i + 1}</th>`).join('')}</tr></thead><tbody>${state.habits.map(h => `<tr style="${cvar(h.cat)}"><th>${esc(h.name)}</th>${Array.from({ length: dim }, (_, i) => { const k = mk(i + 1); return `<td class="${state.days[k]?.habits?.[h.id] ? 'on' : ''}${k > t ? ' fut' : ''}" title="${esc(fmtShort(k))}"></td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="empty">Belum ada habit.</p>'}
      <div class="hmgr">${state.habits.map(h => `<span class="tag"><span class="dot${cat(h.cat) ? '' : ' none'}" style="${cvar(h.cat)}"></span>${esc(h.name)}<button type="button" data-hdel="${esc(h.id)}" title="Hapus habit" aria-label="Hapus ${esc(h.name)}">×</button></span>`).join('')}</div>
    </section>
  </div>`;
  $$('[data-hdel]').forEach(b => b.onclick = () => {
    const h = state.habits.find(x => x.id === b.dataset.hdel);
    snapshot('Habit "' + h.name + '" dihapus'); state.habits = state.habits.filter(x => x !== h); save(); renderInsight();
  });
}

/* ---------- cari ---------- */
function renderSearch() {
  const q = view.q.toLowerCase();
  const snip = txt => { const i = txt.toLowerCase().indexOf(q); if (i < 0) return esc(txt.slice(0, 120)); const s = Math.max(0, i - 50); return (s ? '…' : '') + esc(txt.slice(s, i)) + '<mark>' + esc(txt.slice(i, i + q.length)) + '</mark>' + esc(txt.slice(i + q.length, i + q.length + 80)); };
  const res = [];
  for (const p of state.pages) {
    const body = p.blocks.map(b => b.text).join(' ');
    if ((p.title || '').toLowerCase().includes(q) || body.toLowerCase().includes(q)) res.push({ label: p.title || 'Tanpa judul', cat: p.cat, go: { type: 'page', id: p.id }, txt: body, sort: p.updated });
  }
  for (const [k, d] of Object.entries(state.days)) {
    const body = [...d.blocks.map(b => b.text), ...d.todos.map(x => x.text)].join(' ');
    if (body.toLowerCase().includes(q)) res.push({ label: fmtLong(k), go: { type: 'day', date: k }, txt: body, sort: pk(k).getTime() });
  }
  res.sort((a, b) => b.sort - a.sort);
  $('#main').innerHTML = `<div class="wrap"><div class="head"><div><p class="kicker">Hasil pencarian untuk "${esc(view.q)}"</p><h1>${res.length} hasil</h1></div></div>
    <section class="card"><ul class="results">${res.map((r, i) => `<li><button type="button" data-r="${i}">${r.cat !== undefined ? `<span class="dot${cat(r.cat) ? '' : ' none'}" style="display:inline-block;margin-right:8px;${cvar(r.cat)}"></span>` : ''}${esc(r.label)}</button><p>${snip(r.txt)}</p></li>`).join('') || '<li class="empty">Nggak ketemu.</li>'}</ul></section></div>`;
  $('.results').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) go(res[+b.dataset.r].go); });
}

/* ---------- update & export ---------- */
let updHidden = false;
function updText(u) {
  if (u.enabled === false) return `Versi ${u.current} (mode pengembangan, update nonaktif)`;
  return `Versi ${u.current} · ` + ({ checking: 'lagi ngecek…', latest: 'udah versi terbaru', downloading: `download versi ${u.version || ''}${u.percent != null ? ' ' + u.percent + '%' : ''}…`, ready: `versi ${u.version} siap dipasang`, error: 'gagal cek update (' + (u.error || '') + ')' }[u.status] || 'belum dicek');
}
function showUpdate(u) {
  if (!u) return;
  const info = document.getElementById('updInfo'); if (info) info.textContent = updText(u);
  if (u.status === 'ready' && !updHidden) { $('#updMsg').textContent = `Update ${u.version} siap.`; $('#updBar').hidden = false; }
}
window.store.onUpdate(showUpdate);
window.store.updateGet().then(u => { $('#appVer').textContent = 'v' + (u.enabled === false ? 'dev' : u.current); showUpdate(u); });
$('#updBtn').addEventListener('click', () => { flush(); window.store.updateInstall(); });
$('#updLater').addEventListener('click', () => { updHidden = true; $('#updBar').hidden = true; });

async function exportPdf(st, btn) {
  flush(); if (btn) btn.disabled = true; if (st) { st.textContent = 'Lagi bikin PDF…'; st.className = 'mute'; }
  const r = await window.store.exportPdf();
  if (btn) btn.disabled = false;
  if (st) { st.textContent = r.ok ? 'Tersimpan: ' + r.file : r.canceled ? '' : r.msg; st.className = r.ok ? 'ok' : 'err'; }
  else if (!r.ok && !r.canceled) $('#saveState').textContent = r.msg;
}
$('#pdfSide').addEventListener('click', () => exportPdf(null, null));

/* ---------- pengaturan ---------- */
function renderSettings() {
  $('#main').innerHTML = `<div class="wrap">
    <div class="head"><div><p class="kicker">Pengaturan</p><h1>Atur app sesuai gaya lu</h1></div></div>
    <div class="set">
      <section class="card full"><h2>Area dan warna</h2>
        <p class="mute">Area dipakai buat ngelompokin tugas, habit, dan halaman. Ganti nama atau warnanya kapan aja. Di kolom tugas, ketik <b>#nama-area</b> buat langsung masuk ke area itu.</p>
        <div class="catrows" id="catRows">${state.cats.map(c => `<div class="catrow" data-id="${esc(c.id)}"><input type="color" value="${safeColor(c.color)}" aria-label="Warna ${esc(c.name)}"><input type="text" value="${esc(c.name)}" aria-label="Nama area"><button type="button" class="x" title="Hapus area" aria-label="Hapus ${esc(c.name)}">×</button></div>`).join('')}</div>
        <div class="row"><button type="button" class="btn" id="catAdd">+ Tambah area</button></div>
      </section>
      <section class="card"><h2>Export ke PDF</h2>
        <p class="mute">Semua catatan harian, to-do, habit, mood, dan halaman jadi satu PDF rapi. File PDF-nya nggak terenkripsi, jadi simpan di tempat aman.</p>
        <div class="row"><button type="button" class="btn go" id="pdfBtn">Export ke PDF</button><span class="mute" id="pdfSt"></span></div>
      </section>
      <section class="card"><h2>Update aplikasi</h2>
        <p class="mute">App ngecek versi baru tiap dibuka dan tiap 6 jam. Catatan lu nggak ikut terkirim.</p>
        <p id="updInfo" style="margin-top:8px">Memeriksa…</p>
        <div class="row"><button type="button" class="btn" id="updCheck">Cek update sekarang</button></div>
      </section>
      <section class="card"><h2>Widget, pengingat, startup</h2>
        <label class="chkrow"><input type="checkbox" class="chk" id="sRemind"> Ingetin 10 menit sebelum agenda berjam</label>
        <label class="chkrow"><input type="checkbox" class="chk" id="sWidget"> Tampilkan widget agenda di desktop</label>
        <label class="chkrow"><input type="checkbox" class="chk" id="sTop"> Widget selalu di atas jendela lain</label>
        <label class="chkrow"><input type="checkbox" class="chk" id="sLogin"> Jalan otomatis saat Windows nyala</label>
        <p class="mute" style="margin-top:10px">Pengingat muncul sebagai notifikasi Windows selama app jalan dan nggak terkunci. Menutup jendela ini nggak mematikan app: ikonnya tetap di tray.</p>
      </section>
      <section class="card"><h2>Ganti password</h2>
        <label for="cpOld">Password lama</label><input type="password" id="cpOld">
        <label for="cpNew">Password baru (minimal 6 karakter)</label><input type="password" id="cpNew">
        <div class="row"><button type="button" class="btn" id="cpBtn">Ganti password</button><span id="cpSt" class="mute"></span></div>
      </section>
    </div></div>`;
  const rows = $('#catRows');
  rows.addEventListener('input', e => {
    const r = e.target.closest('.catrow'); if (!r) return; const c = cat(r.dataset.id); if (!c) return;
    if (e.target.type === 'color') c.color = safeColor(e.target.value);
    if (e.target.type === 'text') c.name = e.target.value.trim() || c.name;
    save(); renderSide();
  });
  rows.addEventListener('click', e => {
    const b = e.target.closest('.x'); if (!b) return; const id = b.closest('.catrow').dataset.id, c = cat(id);
    snapshot('Area "' + c.name + '" dihapus');
    state.cats = state.cats.filter(x => x.id !== id);
    for (const d of Object.values(state.days)) for (const x of d.todos) if (x.cat === id) x.cat = null;
    for (const p of state.pages) if (p.cat === id) p.cat = null;
    for (const h of state.habits) if (h.cat === id) h.cat = null;
    if (todoFilter === id) todoFilter = 'all';
    save(); renderSettings(); renderSide();
  });
  $('#catAdd').onclick = () => {
    const palette = ['#7c3aed', '#0891b2', '#ca8a04', '#dc2626', '#059669', '#4f46e5'];
    state.cats.push({ id: 'c' + uid(), name: 'Area baru', color: palette[state.cats.length % palette.length] });
    save(); renderSettings(); renderSide();
    const inp = $$('#catRows input[type=text]').pop(); inp.focus(); inp.select();
  };
  $('#pdfBtn').onclick = () => exportPdf($('#pdfSt'), $('#pdfBtn'));
  window.store.updateGet().then(showUpdate);
  $('#updCheck').onclick = () => { $('#updInfo').textContent = 'Memeriksa…'; window.store.updateCheck(); };
  window.store.settings().then(s => {
    $('#sRemind').checked = s.reminders !== false; $('#sWidget').checked = !!s.widget; $('#sTop').checked = !!s.widgetOnTop; $('#sLogin').checked = !!s.openAtLogin;
    $('#sRemind').onchange = e => window.store.setSetting('reminders', e.target.checked);
    $('#sWidget').onchange = e => window.store.setSetting('widget', e.target.checked);
    $('#sTop').onchange = e => window.store.setSetting('widgetOnTop', e.target.checked);
    $('#sLogin').onchange = e => window.store.setSetting('openAtLogin', e.target.checked);
  });
  $('#cpBtn').onclick = async () => {
    const r = await window.store.changePassword($('#cpOld').value, $('#cpNew').value);
    $('#cpSt').textContent = r.ok ? 'Password diganti.' : r.msg; $('#cpSt').className = r.ok ? 'ok' : 'err';
    if (r.ok) { $('#cpOld').value = ''; $('#cpNew').value = ''; }
  };
}

function render() {
  if (!state) return;
  renderSide();
  ({ day: renderDay, page: renderPage, area: renderArea, insight: renderInsight, search: renderSearch, settings: renderSettings })[view.type]();
}

/* pintasan keyboard */
document.addEventListener('keydown', e => {
  if (!state) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#search').focus(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); newPage(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); $('#lockNow').click(); }
  if (e.altKey && view.type === 'day' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); go({ type: 'day', date: addDays(view.date, e.key === 'ArrowLeft' ? -1 : 1) }); }
});

/* ganti hari otomatis kalau app dibiarkan terbuka lewat tengah malam; segarkan timeline tiap menit */
let lastToday = todayK();
setInterval(() => {
  if (!state) return;
  const t = todayK();
  if (t !== lastToday) { if (view.type === 'day' && view.date === lastToday) view.date = t; lastToday = t; carryOver(); render(); return; }
  const a = document.activeElement;
  if (view.type === 'day' && view.date === t && !(a && (a.isContentEditable || a.tagName === 'INPUT'))) renderDay();
}, 60000);

/* ---------- kunci & mulai ---------- */
let setupMode = false;
async function showLock() {
  state = null; $('#main').innerHTML = ''; $('#pageList').innerHTML = ''; $('#catList').innerHTML = '';
  const st = await window.store.status();
  setupMode = !st.hasPassword;
  $('#lockTitle').textContent = setupMode ? 'Bikin password dulu' : 'Masukkan password';
  $('#lockSub').textContent = setupMode ? 'Password ini dipakai tiap kali buka app.' : 'Catatan lu terkunci dan terenkripsi.';
  $('#pw2wrap').hidden = !setupMode; $('#pw2').required = setupMode;
  $('#lockWarn').hidden = !setupMode;
  $('#lockBtn').textContent = setupMode ? 'Simpan password & mulai' : 'Buka';
  $('#lockErr').textContent = ''; $('#pw1').value = ''; $('#pw2').value = '';
  $('#lock').hidden = false;
  setTimeout(() => $('#pw1').focus(), 50);
}
$('#lockForm').addEventListener('submit', async e => {
  e.preventDefault();
  const pw = $('#pw1').value, err = $('#lockErr'), btn = $('#lockBtn');
  if (setupMode && pw !== $('#pw2').value) { err.textContent = 'Password nggak sama.'; return; }
  btn.disabled = true; err.textContent = '';
  const r = setupMode ? await window.store.setup(pw) : await window.store.unlock(pw);
  btn.disabled = false;
  if (!r.ok) { err.textContent = r.msg; $('#pw1').select(); return; }
  $('#pw1').value = ''; $('#pw2').value = '';
  await start();
});
$('#lockNow').addEventListener('click', async () => { flush(); await window.store.lock(); });
window.store.onLocked(() => { flush(); menuClose?.(); showLock(); });
window.store.onFlush(flush);
window.store.onExternal(d => {
  if (!state || !d) return;
  state = d; migrate();
  const a = document.activeElement;
  // jangan ganggu kalau lagi ngetik di editor atau form
  const typing = a && (a.isContentEditable || ((a.tagName === 'INPUT' && !['checkbox', 'time', 'date', 'color'].includes(a.type)) || a.tagName === 'TEXTAREA') && a.value);
  if (!typing) { const id = a && a.id; render(); if (id && document.getElementById(id)) document.getElementById(id).focus(); }
});

function migrate() {
  let changed = false;
  if (!Array.isArray(state.cats)) { state.cats = DEFAULT_CATS.map(c => ({ ...c })); changed = true; }
  if (state.email) { delete state.email; changed = true; }
  if ((state.version || 1) < 2) { state.version = 2; changed = true; }
  return changed;
}

async function start() {
  let data = null;
  try { data = await window.store.load(); } catch (e) { data = null; }
  if (data === undefined) return showLock();
  state = data && data.days ? data : blank();
  if (migrate()) save();
  if (!data) {
    state.pages.push({ id: uid(), title: 'Mulai di sini', cat: null, created: Date.now(), updated: Date.now(), blocks: [
      { id: uid(), type: 'p', text: 'Ini halaman bebas, kayak di Notion. Bikin sebanyak yang lu mau lewat tombol + di samping.' },
      { id: uid(), type: 'h2', text: 'Area berwarna' },
      { id: uid(), type: 'ul', text: 'Keuangan hijau, Karir biru, Hobi oranye, Pribadi pink. Nama dan warnanya bisa diganti di Pengaturan.' },
      { id: uid(), type: 'ul', text: 'Klik label area di tugas, habit, atau halaman buat ganti area-nya.' },
      { id: uid(), type: 'h2', text: 'Tambah tugas cepat' },
      { id: uid(), type: 'ul', text: '14.00 Meeting vendor #karir !  → jam 14.00, area Karir, ditandai penting' },
      { id: uid(), type: 'ul', text: 'Bayar cicilan rumah besok #keuangan  → dijadwalkan besok' },
      { id: uid(), type: 'h2', text: 'Cara nulis cepat' },
      { id: uid(), type: 'ul', text: '# spasi buat judul besar, - spasi buat poin, [] spasi buat checklist, > spasi buat kutipan' },
      { id: uid(), type: 'ul', text: 'Ctrl+K cari, Ctrl+N halaman baru, Ctrl+L kunci, Alt+← / Alt+→ pindah hari' },
      { id: uid(), type: 'p', text: 'Semua data terenkripsi dengan password lu dan tersimpan di laptop ini. Halaman ini boleh dihapus.' }
    ] });
    save();
  }
  $('#lock').hidden = true;
  view = { type: 'day', date: todayK() };
  carryOver();
  render();
}
(async () => { const st = await window.store.status(); if (st.unlocked) start(); else showLock(); })();
}
