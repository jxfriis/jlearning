// Search in a PowerPoint with the real extension, against a stand-in of itslearning's file page and of Microsoft's
// viewer on this machine. The .pptx is made here, compressed, with twelve slides (the viewer's slide menu shows ten at
// a time) and notes on one. Needs openssl (comes with Git). Run from the project folder: node tools/e2e-slides.js [folder for screenshots]
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), https = require('https'), os = require('os'), path = require('path'), zlib = require('zlib');
const DEBUG = 48002, PORT = 48444;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jl-slides-'));
// Edge is told to ignore certificate errors, so any certificate does: openssl's, or else one from Windows itself,
// made in the user's own store and taken out again at once.
const openssl = fs.existsSync('C:/Program Files/Git/usr/bin/openssl.exe') ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
let tls;
try {
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=itslearning.com', '-addext', 'subjectAltName=DNS:*.itslearning.com,DNS:powerpoint.officeapps.live.com',
    '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  tls = { key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) };
} catch {
  const pfx = path.join(dir, 'c.pfx');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `$c = New-SelfSignedCertificate -DnsName '*.itslearning.com','powerpoint.officeapps.live.com' -CertStoreLocation Cert:\\CurrentUser\\My -NotAfter (Get-Date).AddDays(2); `
    + `Export-PfxCertificate -Cert $c -FilePath '${pfx}' -Password (ConvertTo-SecureString 'jl' -AsPlainText -Force) | Out-Null; Remove-Item $c.PSPath`], { stdio: 'ignore' });
  tls = { pfx: fs.readFileSync(pfx), passphrase: 'jl' };
}

/* ---------- a .pptx: a zip with deflated XML ---------- */
const TITLES = ['Kraft og vektorer', 'Teori – Symbol og enhed for kraft', 'Tyngdekraft', 'Normalkraft', 'Friktion', 'Vektorer',
  'Opgaver', 'Lodrette kræfter', 'Vandrette kræfter', 'Resultant', 'Moment', 'Opsamling'];
const BODY = { 2: ['Symbolet for kraft er F', 'SI-enheden er N, newton', 'Tit i byggebranchen anvendes kN & MN'], 11: ['Moment = kraft · arm, målt i kNm'] };
const NOTES = { 6: 'Husk at tegne newtonpilen på tavlen' };
const P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const esc = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const shape = (type, lines) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="x"/><p:cNvSpPr/><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${lines.map(line => `<a:p><a:r><a:rPr lang="da-DK"/><a:t>${esc(line)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
const parts = { 'ppt/presentation.xml': `<p:presentation ${P}><p:sldIdLst>${TITLES.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst></p:presentation>`,
  'ppt/_rels/presentation.xml.rels': `<Relationships>${TITLES.map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>` };
TITLES.forEach((title, i) => {
  const n = i + 1;
  parts[`ppt/slides/slide${n}.xml`] = `<p:sld ${P}><p:cSld><p:spTree>${shape('title', [title])}${BODY[n] ? shape('body', BODY[n]) : ''}<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${n}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  if (NOTES[n]) {
    parts[`ppt/slides/_rels/slide${n}.xml.rels`] = `<Relationships><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`;
    parts['ppt/notesSlides/notesSlide1.xml'] = `<p:notes ${P}><p:cSld><p:spTree>${shape('sldImg', [])}${shape('body', [NOTES[n]])}</p:spTree></p:cSld></p:notes>`;
  }
});
function zip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = zlib.deflateRawSync(raw), nameBytes = Buffer.from(name);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(zlib.crc32 ? zlib.crc32(raw) : 0, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(zlib.crc32 ? zlib.crc32(raw) : 0, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(head, nameBytes, data); centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const deck = zip(parts);

/* ---------- Microsoft's viewer, as far as content.js uses it: its buttons answer mousedown, not .click() ---------- */
const viewer = `<!doctype html><meta charset="utf-8"><title>viewer</title><body style="background:#333;color:#eee;font:14px sans-serif">
<div id="slide" style="position:fixed;inset:80px 200px 90px;background:#fff;color:#000;font:32px sans-serif;padding:40px"></div>
<div id="PptReadingStatusBar" style="position:fixed;bottom:0;left:0;right:0;height:60px"><span id="PptReadingStatusBar.CenterDock">
<a id="ButtonFastBack-Small14" role="button">‹</a><a id="ButtonSlideMenu-Medium14" role="button"><span>Slide 1 ud af ${TITLES.length}</span></a><a id="ButtonFastFwd-Small14" role="button">›</a>
<div id="slideMenu_Element" style="display:none;position:fixed;bottom:60px;left:40%;background:#222"></div></span></div>
<script>
const titles = ${JSON.stringify(TITLES)};
let at = 1, page = 0, busy = false;
const label = document.querySelector('#ButtonSlideMenu-Medium14 span'), menu = document.getElementById('slideMenu_Element');
const show = n => { at = n; label.textContent = 'Slide ' + n + ' ud af ' + titles.length; document.getElementById('slide').textContent = titles[n - 1];
  busy = true; setTimeout(() => { busy = false; }, 120); };   // a press during the change is lost, as in the real one
const fill = () => {
  const from = page * 10, cells = titles.slice(from, from + 10).map((t, i) => (from + i + 1) + ': ' + t);
  cells.push(page ? 'Slides 1 - 10' : 'Slides 11 - ' + titles.length);
  menu.innerHTML = cells.map((t, i) => '<div id="cell_' + i + '" style="padding:4px 10px">' + t + '</div>').join('');
};
document.addEventListener('mousedown', e => {
  const el = e.target.closest('a, #slideMenu_Element > div'); if (!el) return;
  if (el.id.startsWith('ButtonFastFwd')) { if (!busy && at < titles.length) show(at + 1); }
  else if (el.id.startsWith('ButtonFastBack')) { if (!busy && at > 1) show(at - 1); }
  else if (el.id.startsWith('ButtonSlideMenu')) { if (menu.style.display === 'none') { page = 0; fill(); menu.style.display = 'block'; } else menu.style.display = 'none'; }
  else if (/^Slides/.test(el.textContent)) { page = 1 - page; fill(); }
  else { menu.style.display = 'none'; show(parseInt(el.textContent)); }
});
show(1);
</script>`;
const filePage = `<!doctype html><meta charset="utf-8"><title>M12_Kraft_vektor.pptx</title><body style="margin:0">
<form class="ccl-formcontainer" style="position:fixed;inset:0"><div class="file-link-actions"><ul><li><a class="ccl-iconlink" href="#">Åbn i PowerPoint til internettet</a></li></ul></div>
<div class="iframe-container" style="position:absolute;left:0;right:0;top:60px;bottom:0"><iframe src="https://powerpoint.officeapps.live.com/p/PowerPointFrame.aspx?PowerPointView=ReadingView" style="border:0;width:100%;height:100%"></iframe></div></form>`;

let fetched = 0;
const server = https.createServer(tls, (request, response) => {
  const url = new URL(request.url, `https://${request.headers.host}`);
  const html = text => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(text); };
  if (url.hostname === 'powerpoint.officeapps.live.com') return html(viewer);
  if (url.hostname === 'resource.itslearning.com' && url.pathname === '/File/View.aspx') return html(filePage);
  if (url.hostname === 'resource.itslearning.com' && url.pathname === '/Proxy/DownloadRedirect.ashx') {
    fetched++;
    response.writeHead(200, { 'content-type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'content-length': deck.length });
    return response.end(deck);
  }
  response.writeHead(404); response.end();
}).listen(PORT, '127.0.0.1');

const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', `--user-data-dir=${path.join(dir, 'profile')}`, `--remote-debugging-port=${DEBUG}`, '--ignore-certificate-errors',
  `--host-resolver-rules=MAP *.itslearning.com 127.0.0.1:${PORT}, MAP powerpoint.officeapps.live.com 127.0.0.1:${PORT}`,
  '--disable-features=DisableLoadExtensionCommandLineSwitch', `--load-extension=${path.resolve(__dirname, '..')}`, '--window-size=1400,900', 'about:blank']);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures++; console.log(ok ? 'ok  ' : 'FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); };
const finish = code => { edge.kill(); server.close(); process.exit(code); };
setTimeout(() => { console.log('timeout'); finish(1); }, 60000);
process.on('unhandledRejection', error => { console.log(error); finish(1); });

(async () => {
  await sleep(2500);
  const target = (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find(item => item.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(), errors = [];
  let id = 0;
  socket.onmessage = message => {
    const data = JSON.parse(message.data);
    if (waiting.has(data.id)) { waiting.get(data.id)(data); waiting.delete(data.id); }
    if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description?.slice(0, 300));
  };
  await new Promise(resolve => { socket.onopen = resolve; });
  const send = (method, params = {}) => new Promise(resolve => { const i = ++id; waiting.set(i, resolve); socket.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expression => { const answer = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result; return answer?.exceptionDetails ? `ERR ${answer.exceptionDetails.exception?.description}` : answer?.result?.value; };
  const until = async (expression, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expression) === true) return true; await sleep(100); } return false; };
  const shot = async name => { if (!process.argv[2]) return; const image = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.argv[2], name), Buffer.from(image.result.data, 'base64')); };
  const click = async selector => {
    const at = await ev(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
  };
  const type = async text => { for (const char of text) await send('Input.dispatchKeyEvent', { type: 'char', text: char }); };
  const key = async (name, code, modifiers = 0) => {
    for (const kind of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: kind, key: name, code: name, windowsVirtualKeyCode: code, modifiers });
  };
  // the viewer's frame is another site, so it's read through the page's own message: our script reports the slide
  const slide = `document.querySelector('.jl-slide-hit[data-current]')?.dataset.number`;
  await send('Page.enable'); await send('Runtime.enable');
  // headless Edge may ignore --window-size (some versions open at 500x320)
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'https://resource.itslearning.com/File/View.aspx?LearningObjectId=7&LearningObjectInstanceId=9' });
  check('search button beside the switch', await until(`document.querySelector('.jl-reader-switch')?.nextElementSibling?.classList.contains('jl-slide-search')`));
  check('nothing fetched before a search', fetched === 0, fetched);
  await click('.jl-slide-search-open');
  check('sheet opens with focus in the field', await until(`document.querySelector('.jl-slide-find').matches(':popover-open') && document.activeElement?.type === 'search'`, 3000));
  await type('newton');
  check('slides and notes found', await until(`document.querySelectorAll('.jl-slide-hit').length === 2`), await ev(`document.querySelector('.jl-slide-find').innerText`));
  check('fetched once', fetched === 1, fetched);
  check('the hits', await ev(`[...document.querySelectorAll('.jl-slide-hit')].map(h => h.innerText.replace(/\\n/g, ' / ')).join(' | ')`) ===
    'Slide 2 / Teori – Symbol og enhed for kraft / … for kraft er F · SI-enheden er N, newton · Tit i byggebranchen anvendes kN & MN | Slide 6 / Vektorer / i noterne / Husk at tegne newtonpilen på tavlen',
    await ev(`[...document.querySelectorAll('.jl-slide-hit')].map(h => h.innerText.replace(/\\n/g, ' / ')).join(' | ')`));
  check('count', await ev(`document.querySelector('.jl-slide-count').textContent`) === '2 slides');
  await key('Enter', 13);
  check('Enter goes to the first hit', await until(`${slide} === '2'`, 5000), await ev(`[${slide}, document.querySelector('.jl-slide-note').textContent, document.querySelector('[aria-selected=true]')?.dataset.number].join()`));
  await key('Enter', 13);
  check('Enter again goes to the next', await until(`${slide} === '6'`, 5000), await ev(slide));
  await shot('slides-search-dark.png');

  await ev(`(() => { const i = document.querySelector('.jl-slide-field input'); i.value = 'moment'; i.dispatchEvent(new Event('input')); })()`);
  await until(`document.querySelectorAll('.jl-slide-hit').length === 1`);
  await click('.jl-slide-hit');
  check('a click goes past the first ten in the slide menu', await until(`${slide} === '11'`, 5000), await ev(slide));
  await ev(`(() => { const i = document.querySelector('.jl-slide-field input'); i.value = 'tyngde'; i.dispatchEvent(new Event('input')); })()`);
  await until(`document.querySelectorAll('.jl-slide-hit').length === 1`);
  await click('.jl-slide-hit');
  check('and back', await until(`${slide} === '3'`, 5000), await ev(slide));
  await ev(`(() => { const i = document.querySelector('.jl-slide-field input'); i.value = 'zzz'; i.dispatchEvent(new Event('input')); })()`);
  check('none found', await ev(`document.querySelector('.jl-slide-count').textContent`) === 'Ingen');
  await key('Escape', 27);
  check('Escape closes it', await until(`!document.querySelector('.jl-slide-find').matches(':popover-open')`, 2000));
  await key('f', 70, 2);
  check('Ctrl+F opens it', await until(`document.querySelector('.jl-slide-find').matches(':popover-open')`, 2000));
  await ev(`document.documentElement.dataset.jl = 'light'`);
  await ev(`(() => { const i = document.querySelector('.jl-slide-field input'); i.value = 'kraft'; i.dispatchEvent(new Event('input')); })()`);
  await sleep(500);
  await shot('slides-search-light.png');
  check('no script errors', !errors.length, errors);
  console.log(failures ? 'FAIL' : 'PASS');
  finish(failures ? 1 : 0);
})();
