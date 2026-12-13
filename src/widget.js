{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cv = c => /^#[0-9a-f]{6}$/i.test(c || '') ? ` style="--c:${c}"` : '';
const dot = t => String(t || '').replace(':', '.');
const short = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }); };

function tick() {
  const n = new Date();
  $('#clock').textContent = n.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  $('#date').textContent = n.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
}
tick(); setInterval(tick, 10000);

function render(s) {
  const b = $('#body');
  if (!s || s.locked) {
    b.innerHTML = '<div class="lock"><p><b>Terkunci</b></p><p class="muted">Buka Daily Tracker dan masukkan password buat lihat agenda.</p></div>';
    return;
  }
  const MAX = 7, list = s.todos.slice(0, MAX);
  b.innerHTML = `
    ${s.next ? `<div class="next"><p class="k">Agenda berikutnya${s.next.cat ? ` <span class="cat"${cv(s.next.color)}>${esc(s.next.cat)}</span>` : ''}</p><p class="t">${esc(dot(s.next.time))} · ${esc(s.next.text)}</p></div>`
             : `<div class="next none"><p class="k">Agenda berikutnya</p><p class="t">${s.todos.length ? 'Nggak ada agenda berjam lagi hari ini' : 'Hari ini kosong'}</p></div>`}
    <p class="sec"><span>Hari ini</span><span>${s.total ? s.doneCount + ' dari ' + s.total + ' selesai' : ''}</span></p>
    <ul>${list.length ? list.map(t => `<li class="it"${cv(t.color)}><input type="checkbox" class="chk" data-id="${esc(t.id)}" aria-label="Selesai"><span class="tm">${esc(dot(t.time))}</span><span>${t.pri ? '<span class="pri">! </span>' : ''}${esc(t.text)}</span></li>`).join('') : '<li class="muted">Semua beres. Mantap.</li>'}
    ${s.todos.length > MAX ? `<li class="muted">+${s.todos.length - MAX} tugas lagi</li>` : ''}</ul>
    ${s.habits.length ? `<p class="sec"><span>Habit</span><span>${s.habits.filter(h => h.done).length} dari ${s.habits.length}</span></p><div class="hab">${s.habits.map(h => `<span class="${h.done ? 'on' : ''}"${cv(h.color)}>${esc(h.name)}</span>`).join('')}</div>` : ''}
    ${s.upcoming.length ? `<p class="sec"><span>Berikutnya</span></p><ul>${s.upcoming.map(u => `<li class="it"${cv(u.color)}><span class="tm">${esc(short(u.date).split(',')[0])}</span><span>${u.time ? esc(dot(u.time)) + ' · ' : ''}${esc(u.text)}</span></li>`).join('')}</ul>` : ''}`;
}

$('#body').addEventListener('change', async e => { if (e.target.dataset.id) { e.target.disabled = true; await window.widget.toggle(e.target.dataset.id); } });
$('#open').addEventListener('click', () => window.widget.open());
$('#hide').addEventListener('click', () => window.widget.hide());
$('#pin').addEventListener('click', async () => { const on = await window.widget.pin(); $('#pin').setAttribute('aria-pressed', on); });
window.widget.onUpdate(render);
window.widget.onLocked(() => render({ locked: true }));
window.widget.get().then(render);
}
