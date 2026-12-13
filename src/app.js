{
/* ---------- util ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, '0');
const dk = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pk = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = pk(k); d.setDate(d.getDate() + n); return dk(d); };
const todayK = () => dk(new Date());
const fmtLong = k => pk(k).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = k => pk(k).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
const MOOD = ['Buruk', 'Kurang', 'Biasa', 'Baik', 'Mantap'];
const ENERGY = ['Habis', 'Lemah', 'Cukup', 'Segar', 'Penuh'];
const PH = 'Tulis sesuatu…  (# judul, - poin, [] checklist, > kutipan)';

/* ---------- state & simpan ---------- */
let state = null;
let view = { type: 'day', date: todayK() };
const blank = () => ({ version: 1, days: {}, habits: [], pages: [] });
const day = (k, make) => {
  let d = state.days[k];
  if (!d && make) d = state.days[k] = { mood: 0, energy: 0, todos: [], habits: {}, blocks: [] };
  return d || { mood: 0, energy: 0, todos: [], habits: {}, blocks: [] };
};

let saveTimer = null;
function save() {
  if (!state) return;
  $('#saveState').textContent = 'Menyimpan…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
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
function renderSide() {
  $('#navToday').setAttribute('aria-current', view.type === 'day' && view.date === todayK());
  $('#navInsight').setAttribute('aria-current', view.type === 'insight');
  $('#navSettings').setAttribute('aria-current', view.type === 'settings');
  const list = state.pages;
  $('#pageList').innerHTML = list.length
    ? list.map(p => `<button type="button" data-page="${esc(p.id)}" aria-current="${view.type === 'page' && view.id === p.id}">${esc(p.title || 'Tanpa judul')}</button>`).join('')
    : '<p class="tiny">Belum ada halaman. Klik + buat bikin.</p>';
}
$('#pageList').addEventListener('click', e => { const b = e.target.closest('[data-page]'); if (b) go({ type: 'page', id: b.dataset.page }); });
$('#navToday').addEventListener('click', () => go({ type: 'day', date: todayK() }));
$('#navInsight').addEventListener('click', () => go({ type: 'insight' }));
$('#newPage').addEventListener('click', newPage);
$('#openFolder').addEventListener('click', () => window.store.openFolder());
$('#search').addEventListener('input', e => { const q = e.target.value.trim(); if (q) go({ type: 'search', q }, true); else if (view.type === 'search') go({ type: 'day', date: todayK() }); });

function newPage() {
  const p = { id: uid(), title: '', blocks: [], created: Date.now(), updated: Date.now() };
  state.pages.push(p); save(); go({ type: 'page', id: p.id });
  setTimeout(() => $('#ptitle')?.focus(), 0);
}
function go(v, keepSearch) {
  view = v;
  if (!keepSearch) $('#search').value = '';
  if (v.type === 'day' && v.date === todayK()) carryOver();
  render();
  if (!keepSearch) $('#main').scrollTop = 0;
}

/* ---------- tampilan: hari ---------- */
function streak(hid, k) {
  const done = x => !!state.days[x]?.habits?.[hid];
  let d = done(k) ? k : addDays(k, -1), n = 0;
  while (done(d)) { n++; d = addDays(d, -1); }
  return n;
}
function renderDay() {
  const k = view.date, d = day(k), t = todayK();
  const diff = Math.round((pk(t) - pk(k)) / 864e5);
  const rel = diff === 0 ? 'Hari ini' : diff === 1 ? 'Kemarin' : diff === -1 ? 'Besok' : diff > 0 ? diff + ' hari lalu' : Math.abs(diff) + ' hari lagi';
  const todos = d.todos.slice().sort((a, b) => (a.done - b.done) || ((a.time ? 0 : 1) - (b.time ? 0 : 1)) || String(a.time || '').localeCompare(String(b.time || '')) || ((b.pri ? 1 : 0) - (a.pri ? 1 : 0)));
  const doneN = d.todos.filter(x => x.done).length;
  const habDone = state.habits.filter(h => d.habits[h.id]).length;
  const dots = (arr, key) => `<div class="dots" data-scale="${key}">${arr.map((w, i) => `<button type="button" data-v="${i + 1}" aria-pressed="${d[key] === i + 1}">${w}</button>`).join('')}</div>`;
  $('#main').innerHTML = `<div class="wrap">
    <div class="head"><div><h1>${esc(fmtLong(k))}</h1><p class="sub">${rel}</p></div>
      <div class="dnav"><button type="button" class="btn" id="prev" title="Hari sebelumnya (Alt+←)">‹</button><input type="date" id="pick" value="${k}"><button type="button" class="btn" id="next" title="Hari berikutnya (Alt+→)">›</button>${k !== t ? '<button type="button" class="btn go" id="toToday">Hari ini</button>' : ''}</div></div>
    <div class="grid">
      <section class="card full"><div class="scales">
        <div class="scale"><p class="lbl">Mood</p>${dots(MOOD, 'mood')}</div>
        <div class="scale"><p class="lbl">Energi</p>${dots(ENERGY, 'energy')}</div>
      </div></section>
      <section class="card"><div class="cardHead"><h2>To-do</h2><span class="count">${d.todos.length ? doneN + ' dari ' + d.todos.length + ' selesai' : ''}</span></div>
        <div class="add"><input type="time" id="todoTime" title="Jam (opsional), jadi agenda di widget" aria-label="Jam"><input id="todoNew" placeholder="Tambah tugas atau agenda, tekan Enter" autocomplete="off"></div>
        <ul class="todos">${todos.length ? todos.map(x => `<li class="${x.done ? 'done' : ''}" data-id="${esc(x.id)}"><input type="checkbox" class="chk"${x.done ? ' checked' : ''} aria-label="Selesai"><input type="time" class="tm" value="${esc(x.time || '')}" aria-label="Jam"><input class="txt" value="${esc(x.text)}" aria-label="Tugas">${x.from ? `<span class="from">dari ${esc(fmtShort(x.from))}</span>` : ''}<button type="button" class="pri" aria-pressed="${!!x.pri}" title="Tandai penting">!</button><button type="button" class="x" title="Hapus" aria-label="Hapus">×</button></li>`).join('') : '<li class="empty">Belum ada tugas. Yang belum selesai otomatis pindah ke besok.</li>'}</ul>
      </section>
      <section class="card"><div class="cardHead"><h2>Habit</h2><span class="count">${state.habits.length ? habDone + ' dari ' + state.habits.length : ''}</span></div>
        <ul class="habits">${state.habits.length ? state.habits.map(h => { const s = streak(h.id, k); return `<li data-id="${esc(h.id)}"><input type="checkbox" class="chk"${d.habits[h.id] ? ' checked' : ''} aria-label="${esc(h.name)}"><span class="name">${esc(h.name)}</span><span class="streak">${s ? 'streak ' + s + ' hari' : ''}</span></li>`; }).join('') : '<li class="empty">Belum ada habit. Tambah di bawah, misalnya Olahraga atau Baca 10 halaman.</li>'}</ul>
        <div class="add" style="margin-top:10px"><input id="habitNew" placeholder="Habit baru, tekan Enter" autocomplete="off"></div>
      </section>
    </div>
    <section><h2>Catatan</h2><div class="editor" id="ed"></div></section>
  </div>`;

  $('#prev').onclick = () => go({ type: 'day', date: addDays(k, -1) });
  $('#next').onclick = () => go({ type: 'day', date: addDays(k, 1) });
  $('#pick').onchange = e => { if (e.target.value) go({ type: 'day', date: e.target.value }); };
  if ($('#toToday')) $('#toToday').onclick = () => go({ type: 'day', date: t });
  document.querySelectorAll('.dots').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const dd = day(k, true), key = g.dataset.scale, v = +b.dataset.v;
    dd[key] = dd[key] === v ? 0 : v; save();
    g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', dd[key] === +x.dataset.v));
  }));
  $('#todoNew').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    day(k, true).todos.push({ id: uid(), text: e.target.value.trim(), time: $('#todoTime').value || '', done: false, pri: false, created: Date.now() });
    save(); renderDay(); $('#todoNew').focus();
  });
  $('#todoTime').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#todoNew').focus(); } });
  const tl = $('.todos');
  tl.addEventListener('change', e => {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    if (e.target.classList.contains('tm')) { day(k, true).todos.find(y => y.id === li.dataset.id).time = e.target.value || ''; save(); return; }
    if (!e.target.classList.contains('chk')) return;
    const x = day(k, true).todos.find(y => y.id === li.dataset.id); x.done = e.target.checked; x.doneAt = x.done ? Date.now() : null; save(); renderDay();
  });
  tl.addEventListener('input', e => {
    const li = e.target.closest('li[data-id]'); if (!li || !e.target.classList.contains('txt')) return;
    day(k, true).todos.find(y => y.id === li.dataset.id).text = e.target.value; save();
  });
  tl.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('txt')) e.target.blur(); });
  tl.addEventListener('click', e => {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    const dd = day(k, true), x = dd.todos.find(y => y.id === li.dataset.id);
    if (e.target.classList.contains('pri')) { x.pri = !x.pri; save(); renderDay(); }
    if (e.target.classList.contains('x')) { snapshot('Tugas dihapus'); dd.todos = dd.todos.filter(y => y !== x); save(); renderDay(); }
  });
  $('.habits').addEventListener('change', e => {
    const li = e.target.closest('li[data-id]'); if (!li) return;
    const dd = day(k, true); if (e.target.checked) dd.habits[li.dataset.id] = true; else delete dd.habits[li.dataset.id];
    save(); renderDay();
  });
  $('#habitNew').addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    state.habits.push({ id: uid(), name: e.target.value.trim(), created: Date.now() }); save(); renderDay(); $('#habitNew').focus();
  });
  mountEditor($('#ed'), day(k, true).blocks);
}

/* ---------- tampilan: halaman ---------- */
function renderPage() {
  const p = state.pages.find(x => x.id === view.id);
  if (!p) return go({ type: 'day', date: todayK() });
  $('#main').innerHTML = `<div class="wrap">
    <div class="head"><div style="flex:1"><input class="ptitle" id="ptitle" placeholder="Tanpa judul" value="${esc(p.title)}" aria-label="Judul halaman"><p class="sub">Diubah ${esc(new Date(p.updated).toLocaleString('id-ID', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))}</p></div>
    <button type="button" class="btn danger" id="delPage">Hapus halaman</button></div>
    <div class="editor" id="ed"></div>
    <p class="hint">Tips: ketik # spasi buat judul, - spasi buat poin, [] spasi buat checklist, > spasi buat kutipan.</p>
  </div>`;
  $('#ptitle').addEventListener('input', e => { p.title = e.target.value; p.updated = Date.now(); save(); renderSide(); });
  $('#ptitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ed.focusEnd(); } });
  $('#delPage').onclick = () => { snapshot('Halaman "' + (p.title || 'Tanpa judul') + '" dihapus'); state.pages = state.pages.filter(x => x !== p); save(); go({ type: 'day', date: todayK() }); };
  const ed = mountEditor($('#ed'), p.blocks);
  $('#ed').addEventListener('input', () => { p.updated = Date.now(); });
}

/* ---------- tampilan: insight ---------- */
function renderInsight() {
  const t = todayK();
  const last = n => Array.from({ length: n }, (_, i) => addDays(t, i - n + 1));
  const d30 = last(30), d7 = last(7);
  const logged = d30.filter(k => { const d = state.days[k]; return d && (d.mood || d.energy || d.todos.length || Object.keys(d.habits).length || d.blocks.some(b => b.text)); }).length;
  const moods = d30.map(k => state.days[k]?.mood || 0).filter(Boolean);
  const avg = moods.length ? (moods.reduce((a, b) => a + b, 0) / moods.length) : 0;
  const done7 = d7.reduce((n, k) => n + (state.days[k]?.todos.filter(x => x.done).length || 0), 0);
  const best = state.habits.map(h => ({ h, s: streak(h.id, t) })).sort((a, b) => b.s - a.s)[0];
  const now = new Date(), y = now.getFullYear(), m = now.getMonth(), dim = new Date(y, m + 1, 0).getDate();
  const mk = i => `${y}-${pad(m + 1)}-${pad(i)}`;
  const monthName = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  $('#main').innerHTML = `<div class="wrap">
    <div class="head"><div><h1>${avg ? 'Mood rata-rata lu ' + avg.toFixed(1) + ' dari 5' : 'Insight 30 hari'}</h1><p class="sub">30 hari terakhir, sampai ${esc(fmtLong(t))}</p></div></div>
    <div class="stats">
      <div class="card stat"><p class="v">${logged}</p><p class="k">hari tercatat dari 30</p></div>
      <div class="card stat"><p class="v">${avg ? avg.toFixed(1) : '–'}</p><p class="k">mood rata-rata${avg ? ' (' + MOOD[Math.round(avg) - 1] + ')' : ''}</p></div>
      <div class="card stat"><p class="v">${done7}</p><p class="k">tugas selesai 7 hari terakhir</p></div>
      <div class="card stat hl"><p class="v">${best && best.s ? best.s + ' hari' : '–'}</p><p class="k">${best && best.s ? 'streak terpanjang: ' + esc(best.h.name) : 'streak habit terpanjang'}</p></div>
    </div>
    <section class="card" style="margin-bottom:18px"><div class="cardHead"><h2>Mood dan energi</h2><div class="legend"><span>Mood</span><span class="e">Energi</span></div></div>
      <div class="bars">${d30.map(k => { const d = state.days[k] || {}; return `<div class="bar" title="${esc(fmtShort(k))}: mood ${d.mood || '–'}, energi ${d.energy || '–'}"><i style="height:${(d.mood || 0) * 20}%"></i><i class="e" style="height:${(d.energy || 0) * 20}%"></i></div>`; }).join('')}</div>
      <div class="axis"><span>${esc(fmtShort(d30[0]))}</span><span>${esc(fmtShort(d30[14]))}</span><span>Hari ini</span></div>
      ${moods.length ? '' : '<p class="empty">Isi mood dan energi di halaman Hari ini, nanti grafiknya muncul di sini.</p>'}
    </section>
    <section class="card"><h2>Habit bulan ${esc(monthName)}</h2>
      ${state.habits.length ? `<div class="heat"><table><thead><tr><th></th>${Array.from({ length: dim }, (_, i) => `<th>${i + 1}</th>`).join('')}</tr></thead><tbody>${state.habits.map(h => `<tr><th>${esc(h.name)}</th>${Array.from({ length: dim }, (_, i) => { const k = mk(i + 1); return `<td class="${state.days[k]?.habits?.[h.id] ? 'on' : ''}${k > t ? ' fut' : ''}" title="${esc(fmtShort(k))}"></td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="empty">Belum ada habit.</p>'}
      <div class="hmgr">${state.habits.map(h => `<span class="tag">${esc(h.name)}<button type="button" data-hdel="${esc(h.id)}" title="Hapus habit" aria-label="Hapus ${esc(h.name)}">×</button></span>`).join('')}</div>
    </section>
  </div>`;
  document.querySelectorAll('[data-hdel]').forEach(b => b.onclick = () => {
    const h = state.habits.find(x => x.id === b.dataset.hdel);
    snapshot('Habit "' + h.name + '" dihapus'); state.habits = state.habits.filter(x => x !== h); save(); renderInsight();
  });
}

/* ---------- tampilan: cari ---------- */
function renderSearch() {
  const q = view.q.toLowerCase();
  const snip = txt => { const i = txt.toLowerCase().indexOf(q); if (i < 0) return esc(txt.slice(0, 120)); const s = Math.max(0, i - 50); return (s ? '…' : '') + esc(txt.slice(s, i)) + '<mark>' + esc(txt.slice(i, i + q.length)) + '</mark>' + esc(txt.slice(i + q.length, i + q.length + 80)); };
  const res = [];
  for (const p of state.pages) {
    const body = p.blocks.map(b => b.text).join(' ');
    if ((p.title || '').toLowerCase().includes(q) || body.toLowerCase().includes(q)) res.push({ label: p.title || 'Tanpa judul', go: { type: 'page', id: p.id }, txt: body, sort: p.updated });
  }
  for (const [k, d] of Object.entries(state.days)) {
    const body = [...d.blocks.map(b => b.text), ...d.todos.map(x => x.text)].join(' ');
    if (body.toLowerCase().includes(q)) res.push({ label: fmtLong(k), go: { type: 'day', date: k }, txt: body, sort: pk(k).getTime() });
  }
  res.sort((a, b) => b.sort - a.sort);
  $('#main').innerHTML = `<div class="wrap"><div class="head"><div><h1>${res.length} hasil</h1><p class="sub">untuk "${esc(view.q)}"</p></div></div>
    <ul class="results">${res.map((r, i) => `<li><button type="button" data-r="${i}">${esc(r.label)}</button><p>${snip(r.txt)}</p></li>`).join('') || '<li class="empty">Nggak ketemu.</li>'}</ul></div>`;
  $('.results').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) go(res[+b.dataset.r].go); });
}

/* status update */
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
window.store.updateGet().then(u => { $('#appVer').textContent = 'Versi ' + (u.enabled === false ? 'dev' : u.current); showUpdate(u); });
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

function renderSettings() {
  $('#main').innerHTML = `<div class="wrap">
    <div class="head"><div><h1>Pengaturan</h1><p class="sub">Export, widget, dan keamanan</p></div></div>
    <div class="set">
      <section class="card full"><h2>Export ke PDF</h2>
        <p class="mute">Simpan semua catatan harian, to-do, habit, mood, dan halaman jadi satu file PDF yang rapi. Bagus buat arsip atau dicetak. File PDF-nya nggak terenkripsi, jadi simpan di tempat aman.</p>
        <div class="row"><button type="button" class="btn go" id="pdfBtn">Export semua catatan ke PDF</button><span class="mute" id="pdfSt"></span></div>
      </section>
      <section class="card"><h2>Update aplikasi</h2>
        <p class="mute">App ngecek versi baru otomatis tiap dibuka dan tiap 6 jam. Update didownload di background, catatan lu nggak ikut terkirim.</p>
        <p id="updInfo" style="margin-top:8px">Memeriksa…</p>
        <div class="row"><button type="button" class="btn" id="updCheck">Cek update sekarang</button></div>
      </section>
      <section class="card"><h2>Widget dan startup</h2>
        <label class="chkrow"><input type="checkbox" class="chk" id="sWidget"> Tampilkan widget agenda di desktop</label>
        <label class="chkrow"><input type="checkbox" class="chk" id="sTop"> Widget selalu di atas jendela lain</label>
        <label class="chkrow"><input type="checkbox" class="chk" id="sLogin"> Jalan otomatis saat Windows nyala</label>
        <p class="mute" style="margin-top:10px">Widget bisa digeser dengan menarik bagian jamnya. Menutup jendela ini nggak mematikan app: ikonnya tetap di tray (pojok kanan bawah).</p>
      </section>
      <section class="card"><h2>Ganti password</h2>
        <label for="cpOld">Password lama</label><input type="password" id="cpOld" style="width:100%;min-height:44px;padding:8px 12px;border:1px solid var(--line);background:var(--bg)">
        <label for="cpNew">Password baru (minimal 6 karakter)</label><input type="password" id="cpNew" style="width:100%;min-height:44px;padding:8px 12px;border:1px solid var(--line);background:var(--bg)">
        <div class="row"><button type="button" class="btn" id="cpBtn">Ganti password</button><span id="cpSt" class="mute"></span></div>
      </section>
    </div></div>`;
  $('#pdfBtn').onclick = () => exportPdf($('#pdfSt'), $('#pdfBtn'));
  window.store.updateGet().then(showUpdate);
  $('#updCheck').onclick = () => { $('#updInfo').textContent = 'Memeriksa…'; window.store.updateCheck(); };
  window.store.settings().then(s => {
    $('#sWidget').checked = !!s.widget; $('#sTop').checked = !!s.widgetOnTop; $('#sLogin').checked = !!s.openAtLogin;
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
  ({ day: renderDay, page: renderPage, insight: renderInsight, search: renderSearch, settings: renderSettings })[view.type]();
}

/* pintasan keyboard */
document.addEventListener('keydown', e => {
  if (!state) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#search').focus(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); newPage(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); $('#lockNow').click(); }
  if (e.altKey && view.type === 'day' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); go({ type: 'day', date: addDays(view.date, e.key === 'ArrowLeft' ? -1 : 1) }); }
});

/* ganti hari otomatis kalau app dibiarkan terbuka lewat tengah malam */
let lastToday = todayK();
setInterval(() => { if (!state) return; const t = todayK(); if (t !== lastToday) { if (view.type === 'day' && view.date === lastToday) view.date = t; lastToday = t; carryOver(); render(); } }, 60000);

/* ---------- kunci & mulai ---------- */
let setupMode = false;
async function showLock() {
  state = null; $('#main').innerHTML = ''; $('#pageList').innerHTML = '';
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
$('#navSettings').addEventListener('click', () => go({ type: 'settings' }));
window.store.onLocked(() => { flush(); showLock(); });
window.store.onFlush(flush);
window.store.onExternal(d => {
  if (!state || !d) return;
  state = d;
  const a = document.activeElement;
  // jangan ganggu kalau lagi ngetik di editor atau form
  const typing = a && (a.isContentEditable || ((a.tagName === 'INPUT' && !['checkbox', 'time', 'date'].includes(a.type)) || a.tagName === 'TEXTAREA') && a.value);
  if (!typing) { const id = a && a.id; render(); if (id && document.getElementById(id)) document.getElementById(id).focus(); }
});

async function start() {
  let data = null;
  try { data = await window.store.load(); } catch (e) { data = null; }
  if (data === undefined) return showLock();
  state = data && data.days ? data : blank();
  if (state.email) { delete state.email; save(); }
  if (!data) {
    state.pages.push({ id: uid(), title: 'Mulai di sini', created: Date.now(), updated: Date.now(), blocks: [
      { id: uid(), type: 'p', text: 'Ini halaman bebas, kayak di Notion. Bikin sebanyak yang lu mau lewat tombol + di samping.' },
      { id: uid(), type: 'h2', text: 'Cara nulis cepat' },
      { id: uid(), type: 'ul', text: '# spasi buat judul besar, ## spasi buat judul kecil' },
      { id: uid(), type: 'ul', text: '- spasi buat poin, > spasi buat kutipan' },
      { id: uid(), type: 'ul', text: '[] spasi buat checklist' },
      { id: uid(), type: 'ul', text: 'Isi jam di to-do biar jadi agenda dan muncul di widget desktop' },
      { id: uid(), type: 'ul', text: 'Ctrl+K cari, Ctrl+N halaman baru, Ctrl+L kunci, Alt+← / Alt+→ pindah hari' },
      { id: uid(), type: 'todo', text: 'Coba centang ini', done: false },
      { id: uid(), type: 'p', text: 'Semua data terenkripsi dengan password lu dan tersimpan di laptop ini, plus cadangan harian 30 hari terakhir. Halaman ini boleh dihapus.' }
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
