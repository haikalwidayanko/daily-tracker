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
    // 2) quick add: jam, area, penting, besok
    const add = text => js(m, `todoNew.value=${JSON.stringify(text)};qadd.requestSubmit()`);
    await add('23.30 Meeting vendor #karir !');
    await add('23.55 Review laporan NPI #karir');
    await add('Cek harga BTC #keuangan');
    await add('Main futsal besok 19.00 #hobi');
    await js(m, "habitNew.value='Olahraga #hobi';habitNew.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
    await js(m, "habitNew.value='Baca buku';habitNew.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
    await sleep(1500);
    log('todos rendered', await js(m, "[...document.querySelectorAll('.todos li[data-id]')].map(l=>l.querySelector('.tmb').textContent+' '+l.querySelector('.txt').value+' ['+l.querySelector('.chip').textContent+']'+(l.querySelector('.pri[aria-pressed=true]')?' !':'')).join(' | ')"));
    log('sidebar areas', await js(m, "[...document.querySelectorAll('#catList button')].map(b=>b.textContent).join(' | ')"));
    log('timeline', await js(m, "[...document.querySelectorAll('.tl li')].map(l=>l.textContent.trim()).join(' | ')"));
    log('widget next', await js(wd, "document.querySelector('.next')?.textContent.trim()"));
    log('widget list', await js(wd, "[...document.querySelectorAll('main ul li')].map(l=>l.textContent.trim()+(l.getAttribute('style')||'')).join(' | ')"));
    await shot(m, 'main.png'); await shot(wd, 'widget.png');
    // 2b) ganti area lewat menu
    await js(m, "document.querySelectorAll('.todos li[data-id] .chip')[2].click()"); await sleep(300);
    log('menu items', await js(m, "[...document.querySelectorAll('#menu button')].map(b=>b.textContent).join(',')"));
    await shot(m, 'menu.png');
    await js(m, "[...document.querySelectorAll('#menu button')].find(b=>b.textContent==='Pribadi').click()"); await sleep(300);
    log('after menu', await js(m, "document.querySelectorAll('.todos li[data-id] .chip')[2].textContent"));
    // 2c) filter
    await js(m, "document.querySelector('.filters [data-f=karir]').click()"); await sleep(300);
    log('filter karir', await js(m, "[...document.querySelectorAll('.todos li[data-id] .txt')].map(i=>i.value).join(' | ')"));
    await js(m, "document.querySelector('.filters [data-f=all]').click()"); await sleep(300);
    // 2d) area page
    await js(m, "document.querySelector('#catList [data-area=hobi]').click()"); await sleep(500);
    log('area hobi', await js(m, "document.querySelector('.areaHead').textContent.replace(/\\s+/g,' ').trim()"), '|', await js(m, "[...document.querySelectorAll('.todos li[data-id]')].map(l=>l.textContent.replace(/\\s+/g,' ').trim()).join(' | ')"));
    await shot(m, 'area.png');
    await js(m, "areaNewPage.click()"); await sleep(400);
    await js(m, "ptitle.value='Rencana trip futsal';ptitle.dispatchEvent(new Event('input',{bubbles:true}))"); await sleep(400);
    log('page cat', await js(m, "pcat.textContent"), 'side', await js(m, "[...document.querySelectorAll('#pageList button')].map(b=>b.textContent+':'+(b.querySelector('.dot').getAttribute('style')||'')).join(' | ')"));
    await shot(m, 'page.png');
    await js(m, "navToday.click()"); await sleep(500);
    // 3) centang dari widget -> app utama ikut berubah
    await js(wd, "document.querySelector('.chk').click()");
    await sleep(1200);
    log('main ring after widget toggle', await js(m, "document.querySelector('.tile .big').textContent"));
    await js(m, "navInsight.click()"); await sleep(500);
    log('insight title', await js(m, "document.querySelector('h1').textContent"), '| focus', await js(m, "[...document.querySelectorAll('.cbar')].map(c=>c.textContent.replace(/\\s+/g,' ').trim()).join(' | ')"));
    await shot(m, 'insight.png');
    await js(m, "navToday.click()"); await sleep(300);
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
    await js(m, "document.documentElement.style.colorScheme='light';navToday.click()"); await sleep(400); await shot(m, 'light.png');
    log('DONE');
  } catch (e) { log('ERROR', e.stack); }
  app.exit(0);
});
