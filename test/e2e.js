// Tes otomatis: jalankan dengan  DT_DATA_DIR=<folder kosong> electron test/e2e.js <folder-output>
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = process.argv[process.argv.length - 1];
require('../src/main.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log('[e2e]', ...a);
const wins = () => BrowserWindow.getAllWindows();
const mainW = () => wins().find(w => w.getTitle() === 'Daily Tracker' || w.webContents.getURL().endsWith('index.html'));
const widgetW = () => wins().find(w => w.webContents.getURL().endsWith('widget.html'));
const js = (w, code) => w.webContents.executeJavaScript(code);
const shot = async (w, name) => { const img = await w.webContents.capturePage(); fs.writeFileSync(path.join(OUT, name), img.toPNG()); };

app.whenReady().then(async () => {
  try {
    await sleep(2500);
    const m = mainW(), wd = widgetW();
    log('windows', wins().length, 'main', !!m, 'widget', !!wd);
    log('lock title', await js(m, "document.querySelector('#lockTitle').textContent"));
    // 1) bikin password
    await js(m, "pw1.value='rahasia123';pw2.value='rahasia123';lockForm.requestSubmit()");
    await sleep(2000);
    log('lock hidden after setup', await js(m, "document.querySelector('#lock').hidden"));
    // 2) tambah agenda berjam + tugas biasa + habit
    const add = (time, text) => js(m, `todoTime.value='${time}';todoNew.value='${text}';todoNew.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
    await add('23:30', 'Meeting vendor');
    await add('23:55', 'Review laporan NPI');
    await add('', 'Cek harga BTC');
    await js(m, "habitNew.value='Olahraga';habitNew.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
    await sleep(1500);
    log('todos rendered', await js(m, "[...document.querySelectorAll('.todos li .txt')].map(i=>i.value).join(' | ')"));
    log('widget next', await js(wd, "document.querySelector('.next .t')?.textContent"));
    log('widget list', await js(wd, "[...document.querySelectorAll('main ul li')].map(l=>l.textContent.trim()).join(' | ')"));
    await shot(m, 'main.png'); await shot(wd, 'widget.png');
    // 3) centang dari widget -> app utama ikut berubah
    await js(wd, "document.querySelector('.chk').click()");
    await sleep(1200);
    log('main done count after widget toggle', await js(m, "document.querySelector('.count').textContent"));
    // 4) file data terenkripsi?
    const raw = fs.readFileSync(path.join(process.env.DT_DATA_DIR, 'data.json'), 'utf8');
    log('data encrypted (v2)', JSON.parse(raw).v === 2, 'plaintext leak', raw.includes('Meeting vendor'));
    // 5) kunci, password salah, password benar
    await js(m, "lockNow.click()"); await sleep(800);
    log('locked: lock visible', await js(m, "!document.querySelector('#lock').hidden"), 'widget', await js(wd, "document.querySelector('.lock b')?.textContent"));
    await shot(wd, 'widget-locked.png');
    await js(m, "pw1.value='salah';lockForm.requestSubmit()"); await sleep(1500);
    log('wrong pw msg', await js(m, "lockErr.textContent"));
    await js(m, "pw1.value='rahasia123';lockForm.requestSubmit()"); await sleep(1500);
    log('after unlock todos', await js(m, "[...document.querySelectorAll('.todos li .txt')].map(i=>i.value).join(' | ')"));
    // 6) pengaturan & email tanpa konfigurasi
    await js(m, "navSettings.click()"); await sleep(500);
    await js(m, "pdfBtn.click()"); await sleep(4000);
    log('pdf msg', await js(m, "pdfSt.textContent"));
    const pdf = fs.readFileSync(process.env.DT_PDF_OUT); log('pdf bytes', pdf.length, 'header', pdf.slice(0,5).toString());
    await shot(m, 'settings.png');
    log('DONE');
  } catch (e) { log('ERROR', e.stack); }
  app.exit(0);
});
