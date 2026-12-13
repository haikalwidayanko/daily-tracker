const { app, BrowserWindow, ipcMain, shell, Menu, Tray, nativeImage, screen, powerMonitor, dialog, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (e) { /* tanpa updater */ }

if (process.env.DT_DATA_DIR) app.setPath('userData', process.env.DT_DATA_DIR); // untuk tes
const DATA_DIR = app.getPath('userData');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const ICON = path.join(__dirname, 'icon.png');

/* ---------- pengaturan (tidak rahasia) ---------- */
let settings = { widget: true, widgetOnTop: false, widgetPos: null, openAtLogin: true, reminders: true };
try { Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))); } catch (e) { /* default */ }
const saveSettings = () => { try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings)); } catch (e) { /* abaikan */ } };

/* ---------- enkripsi ---------- */
// Data dienkripsi AES-256-GCM dengan kunci dari password (scrypt). Password tidak pernah disimpan.
const KDF = { N: 2 ** 15, r: 8, p: 1 };
const derive = (pw, salt, k = KDF) => new Promise((res, rej) =>
  crypto.scrypt(pw, salt, 32, { N: k.N, r: k.r, p: k.p, maxmem: 128 * k.N * k.r * 2 }, (e, key) => e ? rej(e) : res(key)));
function encrypt(obj, key, salt) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 2, kdf: { ...KDF, salt: salt.toString('base64') }, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') });
}
function decrypt(file, key) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'));
  d.setAuthTag(Buffer.from(file.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(file.ct, 'base64')), d.final()]).toString('utf8'));
}

function readFileRaw() {
  for (const f of [DATA_FILE, DATA_FILE + '.bak']) {
    try { if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* coba berikutnya */ }
  }
  return null;
}
function writeFileRaw(str) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, str, 'utf8');
  if (fs.existsSync(DATA_FILE)) fs.copyFileSync(DATA_FILE, DATA_FILE + '.bak');
  fs.renameSync(tmp, DATA_FILE);
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const name = `data-${localKey(new Date())}.json`, file = path.join(BACKUP_DIR, name);
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, str, 'utf8');
      const all = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith('data-')).sort();
      for (const old of all.slice(0, Math.max(0, all.length - 30))) fs.unlinkSync(path.join(BACKUP_DIR, old));
    }
  } catch (e) { /* cadangan gagal tidak menghentikan simpan */ }
}
const pad = n => String(n).padStart(2, '0');
const localKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* ---------- sesi ---------- */
let session = null; // { key, salt, data } saat terbuka
let fails = 0, lockUntil = 0;

function persist() { if (session) writeFileRaw(encrypt(session.data, session.key, session.salt)); }
function lock() {
  session = null;
  for (const w of [mainWin, widgetWin]) if (w && !w.isDestroyed()) w.webContents.send('auth:locked');
  refreshTray();
}

ipcMain.handle('auth:status', () => {
  const f = readFileRaw();
  return { hasPassword: !!(f && f.v === 2), unlocked: !!session };
});
ipcMain.handle('auth:setup', async (_e, pw) => {
  const f = readFileRaw();
  if (f && f.v === 2) return { ok: false, msg: 'Password sudah dibuat.' };
  if (typeof pw !== 'string' || pw.length < 6) return { ok: false, msg: 'Password minimal 6 karakter.' };
  const salt = crypto.randomBytes(16), key = await derive(pw, salt);
  session = { key, salt, data: f && f.days ? f : null }; // data lama tanpa enkripsi ikut dienkripsi
  if (session.data) persist();
  afterUnlock();
  return { ok: true };
});
ipcMain.handle('auth:unlock', async (_e, pw) => {
  if (Date.now() < lockUntil) return { ok: false, msg: `Terlalu banyak percobaan. Tunggu ${Math.ceil((lockUntil - Date.now()) / 1000)} detik.` };
  const f = readFileRaw();
  if (!f || f.v !== 2) return { ok: false, msg: 'Belum ada password.' };
  try {
    const salt = Buffer.from(f.kdf.salt, 'base64'), key = await derive(String(pw), salt, f.kdf);
    const data = decrypt(f, key);
    session = { key, salt, data }; fails = 0;
    afterUnlock();
    return { ok: true };
  } catch (e) {
    fails++;
    if (fails >= 5) { lockUntil = Date.now() + 30000 * (fails - 4); }
    return { ok: false, msg: 'Password salah.' };
  }
});
ipcMain.handle('auth:change', async (_e, oldPw, newPw) => {
  if (!session) return { ok: false, msg: 'App terkunci.' };
  const f = readFileRaw();
  try { decrypt(f, await derive(String(oldPw), Buffer.from(f.kdf.salt, 'base64'), f.kdf)); } catch (e) { return { ok: false, msg: 'Password lama salah.' }; }
  if (typeof newPw !== 'string' || newPw.length < 6) return { ok: false, msg: 'Password baru minimal 6 karakter.' };
  const salt = crypto.randomBytes(16);
  session.key = await derive(newPw, salt); session.salt = salt; persist();
  return { ok: true };
});
ipcMain.handle('auth:lock', () => { lock(); return true; });

function afterUnlock() { refreshTray(); pushWidget(); checkReminders(); }

/* ---------- data ---------- */
ipcMain.handle('data:load', () => session ? session.data : undefined);
ipcMain.handle('data:save', (_e, data) => { if (!session) return false; session.data = data; persist(); pushWidget(); return true; });
ipcMain.on('data:saveSync', (e, data) => { try { if (session) { session.data = data; persist(); } e.returnValue = !!session; } catch (err) { e.returnValue = false; } });
ipcMain.handle('data:openFolder', () => shell.openPath(DATA_DIR));
ipcMain.handle('app:settings', () => ({ ...settings }));
ipcMain.handle('app:setSetting', (_e, k, v) => { applySetting(k, v); return { ...settings }; });

/* ---------- ringkasan agenda untuk widget ---------- */
function summary() {
  if (!session || !session.data) return { locked: true };
  const d = session.data, now = new Date(), today = localKey(now);
  const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const cats = Array.isArray(d.cats) ? d.cats : [];
  const col = id => { const c = cats.find(x => x.id === id); return c && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : null; };
  const catName = id => cats.find(x => x.id === id)?.name || null;
  const td = d.days?.[today] || { todos: [], habits: {} };
  const todos = (td.todos || []).filter(t => !t.done).sort((a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || String(a.time || '').localeCompare(String(b.time || '')) || (b.pri ? 1 : 0) - (a.pri ? 1 : 0));
  const next = todos.find(t => t.time && t.time >= hm) || null;
  const upcoming = [];
  for (let i = 1; i <= 7 && upcoming.length < 4; i++) {
    const dd = new Date(now); dd.setDate(dd.getDate() + i); const k = localKey(dd);
    for (const t of (d.days?.[k]?.todos || []).filter(t => !t.done).sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99'))))
      if (upcoming.length < 4) upcoming.push({ date: k, time: t.time || '', text: t.text, color: col(t.cat) });
  }
  const habits = (d.habits || []).map(h => ({ name: h.name, done: !!td.habits?.[h.id], color: col(h.cat) }));
  return { locked: false, today, now: hm, todos: todos.map(t => ({ id: t.id, text: t.text, time: t.time || '', pri: !!t.pri, color: col(t.cat) })), doneCount: (td.todos || []).filter(t => t.done).length, total: (td.todos || []).length, next: next && { text: next.text, time: next.time, color: col(next.cat), cat: catName(next.cat) }, upcoming, habits };
}
/* ---------- pengingat agenda (notifikasi Windows) ---------- */
const notified = new Set();
function checkReminders() {
  if (!session || !session.data || settings.reminders === false || !Notification.isSupported()) return;
  const now = new Date(), today = localKey(now), mins = now.getHours() * 60 + now.getMinutes();
  const cats = Array.isArray(session.data.cats) ? session.data.cats : [];
  for (const t of session.data.days?.[today]?.todos || []) {
    if (t.done || !/^\d\d:\d\d$/.test(t.time || '')) continue;
    const [h, m] = t.time.split(':').map(Number), diff = h * 60 + m - mins;
    const kind = diff >= 0 && diff <= 10 ? (diff === 0 ? 'now' : 'soon') : null;
    if (!kind) continue;
    const id = `${today}|${t.id}|${t.time}|${kind === 'now' ? 'now' : 'soon'}`;
    if (notified.has(id) || (kind === 'soon' && notified.has(`${today}|${t.id}|${t.time}|now`))) continue;
    notified.add(id);
    const c = cats.find(x => x.id === t.cat);
    const n = new Notification({ title: kind === 'now' ? `Sekarang: ${t.text}` : `${diff} menit lagi: ${t.text}`, body: `Jam ${t.time.replace(':', '.')}${c ? ' · ' + c.name : ''}`, icon: ICON, silent: false });
    n.on('click', showMain);
    n.show();
  }
}
function pushWidget() { if (widgetWin && !widgetWin.isDestroyed()) widgetWin.webContents.send('widget:update', summary()); }
ipcMain.handle('widget:get', () => summary());
ipcMain.handle('widget:toggle', (_e, id) => {
  if (!session) return false;
  const td = session.data.days?.[localKey(new Date())]; const t = td?.todos?.find(x => x.id === id);
  if (!t) return false;
  t.done = !t.done; t.doneAt = t.done ? Date.now() : null; persist(); pushWidget();
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('data:external', session.data);
  return true;
});
ipcMain.handle('widget:open', () => { showMain(); return true; });
ipcMain.handle('widget:hide', () => { applySetting('widget', false); return true; });
ipcMain.handle('widget:pin', () => { applySetting('widgetOnTop', !settings.widgetOnTop); return settings.widgetOnTop; });

/* ---------- export PDF ---------- */
const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function blocksHtml(blocks) {
  let out = '', inList = false;
  for (const b of blocks || []) {
    if (!b.text && b.type !== 'todo') continue;
    const isList = b.type === 'ul' || b.type === 'todo';
    if (isList && !inList) { out += '<ul>'; inList = true; }
    if (!isList && inList) { out += '</ul>'; inList = false; }
    const t = escH(b.text);
    out += b.type === 'h1' ? `<h3>${t}</h3>` : b.type === 'h2' ? `<h4>${t}</h4>` : b.type === 'quote' ? `<blockquote>${t}</blockquote>` : b.type === 'ul' ? `<li>${t}</li>` : b.type === 'todo' ? `<li>${b.done ? '☑' : '☐'} ${t}</li>` : `<p>${t}</p>`;
  }
  return out + (inList ? '</ul>' : '');
}
const MOOD = ['', 'Buruk', 'Kurang', 'Biasa', 'Baik', 'Mantap'], ENERGY = ['', 'Habis', 'Lemah', 'Cukup', 'Segar', 'Penuh'];
function exportHtml(data) {
  const fmt = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); };
  const habitName = Object.fromEntries((data.habits || []).map(h => [h.id, h.name]));
  const cats = Array.isArray(data.cats) ? data.cats : [];
  const tag = id => { const c = cats.find(x => x.id === id); if (!c) return ''; const co = /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#888'; return ` <span style="font-size:11px;border:1px solid ${co};color:${co};border-radius:9px;padding:0 7px">${escH(c.name)}</span>`; };
  const days = Object.entries(data.days || {}).sort((a, b) => b[0].localeCompare(a[0])).filter(([, d]) => d.mood || d.energy || d.todos?.length || Object.keys(d.habits || {}).length || d.blocks?.some(b => b.text));
  let h = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:720px;color:#111;line-height:1.5">
  <h1 style="margin:0 0 4px">Daily Tracker</h1><p style="color:#555;margin:0 0 24px">Diekspor ${escH(new Date().toLocaleString('id-ID'))}. ${days.length} hari, ${(data.pages || []).length} halaman.</p>`;
  if ((data.pages || []).length) {
    h += '<h2 style="border-bottom:2px solid #111">Halaman</h2>';
    for (const p of data.pages) h += `<h3 style="margin-bottom:4px">${escH(p.title || 'Tanpa judul')}${tag(p.cat)}</h3>${blocksHtml(p.blocks)}`;
  }
  h += '<h2 style="border-bottom:2px solid #111;margin-top:32px">Catatan harian</h2>';
  for (const [k, d] of days) {
    const meta = [d.mood ? 'Mood: ' + MOOD[d.mood] : '', d.energy ? 'Energi: ' + ENERGY[d.energy] : ''].filter(Boolean).join(' · ');
    const hb = Object.keys(d.habits || {}).map(id => habitName[id]).filter(Boolean);
    h += `<h3 style="margin:24px 0 2px">${escH(fmt(k))}</h3>${meta ? `<p style="color:#555;margin:0">${escH(meta)}</p>` : ''}`;
    if (d.todos?.length) h += '<ul>' + d.todos.map(t => `<li>${t.done ? '☑' : '☐'} ${t.time ? escH(t.time) + ' · ' : ''}${escH(t.text)}${tag(t.cat)}</li>`).join('') + '</ul>';
    if (hb.length) h += `<p style="margin:4px 0">Habit selesai: ${escH(hb.join(', '))}</p>`;
    h += blocksHtml(d.blocks);
  }
  return h + '</div>';
}
async function exportPdf() {
  if (!session) return { ok: false, msg: 'App terkunci.' };
  const { email, ...clean } = session.data || {};
  const stamp = localKey(new Date());
  const r = process.env.DT_PDF_OUT ? { filePath: process.env.DT_PDF_OUT } : await dialog.showSaveDialog(mainWin, {
    title: 'Simpan catatan sebagai PDF',
    defaultPath: path.join(app.getPath('documents'), `Daily-Tracker-${stamp}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  // HTML sementara (isi catatan) dihapus lagi setelah PDF jadi
  const tmp = path.join(app.getPath('temp'), `dt-export-${crypto.randomBytes(6).toString('hex')}.html`);
  const doc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{margin:18mm 16mm}body{margin:0}h2,h3{page-break-after:avoid}li,p{page-break-inside:avoid}</style></head><body>${exportHtml(clean)}</body></html>`;
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
  try {
    fs.writeFileSync(tmp, doc, 'utf8');
    await w.loadFile(tmp);
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#777">Daily Tracker · halaman <span class="pageNumber"></span> dari <span class="totalPages"></span></div>' });
    fs.writeFileSync(r.filePath, pdf);
    if (!process.env.DT_PDF_OUT) shell.showItemInFolder(r.filePath);
    return { ok: true, file: r.filePath };
  } catch (e) {
    return { ok: false, msg: 'Gagal bikin PDF: ' + e.message };
  } finally {
    w.destroy();
    try { fs.unlinkSync(tmp); } catch (e) { /* abaikan */ }
  }
}
ipcMain.handle('export:pdf', () => exportPdf());

/* ---------- update otomatis (GitHub Releases) ---------- */
let updateState = { status: 'idle', version: null, error: null };
function sendUpdate() { for (const w of [mainWin]) if (w && !w.isDestroyed()) w.webContents.send('update:state', { ...updateState, current: app.getVersion() }); refreshTray(); }
function setupUpdater() {
  if (!autoUpdater || !app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => { updateState = { ...updateState, status: 'checking', error: null }; sendUpdate(); });
  autoUpdater.on('update-available', i => { updateState = { status: 'downloading', version: i.version, error: null }; sendUpdate(); });
  autoUpdater.on('update-not-available', () => { updateState = { status: 'latest', version: null, error: null }; sendUpdate(); });
  autoUpdater.on('download-progress', p => { updateState = { ...updateState, status: 'downloading', percent: Math.round(p.percent) }; sendUpdate(); });
  autoUpdater.on('update-downloaded', i => { updateState = { status: 'ready', version: i.version, error: null }; sendUpdate(); });
  autoUpdater.on('error', e => { updateState = { ...updateState, status: 'error', error: /net::|ENOTFOUND|ETIMEDOUT|ECONN/i.test(String(e)) ? 'Nggak ada internet' : String(e.message || e).slice(0, 160) }; sendUpdate(); });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 6 * 3600 * 1000);
}
ipcMain.handle('update:get', () => ({ ...updateState, current: app.getVersion(), enabled: !!(autoUpdater && app.isPackaged) }));
ipcMain.handle('update:check', () => { if (autoUpdater && app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); return true; });
ipcMain.handle('update:install', () => {
  if (updateState.status !== 'ready') return false;
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('app:flush');
  setTimeout(() => { quitting = true; autoUpdater.quitAndInstall(false, true); }, 400);
  return true;
});

/* ---------- jendela ---------- */
let mainWin = null, widgetWin = null, tray = null, quitting = false;
function showMain() {
  if (!mainWin || mainWin.isDestroyed()) createMain();
  else { if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); }
}
function createMain() {
  mainWin = new BrowserWindow({
    width: 1280, height: 820, minWidth: 760, minHeight: 560, title: 'Daily Tracker', icon: ICON, autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  mainWin.loadFile(path.join(__dirname, 'index.html'));
  mainWin.once('ready-to-show', () => mainWin.show());
  mainWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  mainWin.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  // Tutup = sembunyi ke tray, supaya widget tetap jalan
  mainWin.on('close', e => { if (!quitting) { e.preventDefault(); mainWin.webContents.send('app:flush'); setTimeout(() => mainWin && !mainWin.isDestroyed() && mainWin.hide(), 150); } });
}
function createWidget() {
  if (widgetWin && !widgetWin.isDestroyed()) { widgetWin.show(); return; }
  const wa = screen.getPrimaryDisplay().workArea, W = 320, H = 470;
  const pos = settings.widgetPos && screen.getDisplayMatching({ ...settings.widgetPos, width: W, height: H }) ? settings.widgetPos : { x: wa.x + wa.width - W - 24, y: wa.y + 24 };
  widgetWin = new BrowserWindow({
    width: W, height: H, x: pos.x, y: pos.y, frame: false, resizable: false, skipTaskbar: true, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: !!settings.widgetOnTop, show: false, title: 'Daily Tracker widget', icon: ICON, backgroundColor: '#111111',
    webPreferences: { preload: path.join(__dirname, 'widget-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  widgetWin.loadFile(path.join(__dirname, 'widget.html'));
  widgetWin.once('ready-to-show', () => widgetWin.showInactive());
  widgetWin.on('moved', () => { const [x, y] = widgetWin.getPosition(); settings.widgetPos = { x, y }; saveSettings(); });
  widgetWin.on('closed', () => { widgetWin = null; });
}
function applySetting(k, v) {
  settings[k] = v; saveSettings();
  if (k === 'widget') { if (v) createWidget(); else if (widgetWin) widgetWin.close(); }
  if (k === 'widgetOnTop' && widgetWin) widgetWin.setAlwaysOnTop(!!v);
  if (k === 'openAtLogin' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!v, args: ['--startup'] });
  refreshTray();
}
function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Buka Daily Tracker', click: showMain },
    { label: updateState.status === 'ready' ? `Pasang update ${updateState.version} & restart` : `Versi ${app.getVersion()} · cek update`, click: () => updateState.status === 'ready' ? (quitting = true, autoUpdater.quitAndInstall(false, true)) : (autoUpdater && app.isPackaged && autoUpdater.checkForUpdates().catch(() => {})) },
    { label: 'Tampilkan widget', type: 'checkbox', checked: !!settings.widget, click: i => applySetting('widget', i.checked) },
    { label: 'Widget selalu di atas', type: 'checkbox', checked: !!settings.widgetOnTop, click: i => applySetting('widgetOnTop', i.checked) },
    { label: 'Jalan saat Windows nyala', type: 'checkbox', checked: !!settings.openAtLogin, click: i => applySetting('openAtLogin', i.checked) },
    { type: 'separator' },
    { label: session ? 'Kunci sekarang' : 'Terkunci', enabled: !!session, click: lock },
    { label: 'Keluar', click: () => { quitting = true; app.quit(); } }
  ]));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('local.dailytracker.app');
  app.on('second-instance', () => showMain());
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    if (app.isPackaged && !settings._loginSet) { app.setLoginItemSettings({ openAtLogin: !!settings.openAtLogin, args: ['--startup'] }); settings._loginSet = true; saveSettings(); }
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
    tray.setToolTip('Daily Tracker');
    tray.on('click', showMain);
    refreshTray();
    // Saat Windows nyala, cukup munculkan widget; jendela utama dibuka dari widget/tray
    if (!process.argv.includes('--startup')) createMain();
    if (settings.widget) createWidget();
    powerMonitor.on('lock-screen', lock);
    powerMonitor.on('suspend', lock);
    setInterval(pushWidget, 60000);
    setInterval(checkReminders, 20000);
    setupUpdater();
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { /* tetap jalan di tray */ });
}
