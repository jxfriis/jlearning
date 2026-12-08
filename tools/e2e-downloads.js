// The whole download chain with the real extension, against a stand-in of itslearning on this machine: Edge is told that
// *.itslearning.com is a local server, which serves a folder list, the sign-in hop, the file page and slow files.
// Needs openssl (comes with Git). Run from the project folder: node tools/e2e-downloads.js [folder for screenshots]
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), https = require('https'), os = require('os'), path = require('path');
const DEBUG = 48001, PORT = 48443;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jl-dl-'));
const openssl = fs.existsSync('C:/Program Files/Git/usr/bin/openssl.exe') ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=itslearning.com', '-addext', 'subjectAltName=DNS:*.itslearning.com',
  '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem')], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });

const file = (id, title) => ({ elementId: id, title, isFolder: false, iconUrl: 'https://platform.itslearning.com/i?ExtensionId=5009&x', elementUrl: `/ContentArea/ContentArea.aspx?x=${id}`, publishedDate: '01-12-2026' });
const folder = (id, title) => ({ elementId: id, title, isFolder: true, elementUrl: `/Resources?FolderID=${id}`, publishedDate: '01-12-2026' });
const tree = {
  1: { title: 'Ressourcer', items: [folder(2, 'OPGAVE 5'), folder(4, 'Tom'), file(11, 'Stor.pdf')] },
  2: { title: 'OPGAVE 5', items: [folder(3, 'Grupper'), file(12, 'Bilag æøå.pdf')] },
  3: { title: 'Grupper', items: [file(13, 'Hold A.pdf'), file(14, 'Hold B.pdf')] },
  4: { title: 'Tom', items: [] },
};
const aborted = new Set(), served = new Set();
const page = () => `<!doctype html><meta charset="utf-8"><title>Ressourcer</title><body>
<div class="personal"></div><a id="resources-page" href="/Resources?FolderID=1">Ressourcer</a>
<div id="Resources"><h2 class="prom-page-header__header-title-text"></h2>
<div class="bar"><section class="prom-button-dropdown"><button>Sorter efter</button></section></div><div id="list"></div></div>
<script>
const tree = ${JSON.stringify(tree)};
const show = () => {
  const here = tree[new URLSearchParams(location.search).get('FolderID')];
  document.querySelector('h2').textContent = here.title;
  document.querySelector('.bar').hidden = !here.items.length;
  document.querySelector('.bar').innerHTML = here.items.length ? '<section class="prom-button-dropdown"><button>Sorter efter</button></section>' : '';
  document.getElementById('list').innerHTML = here.items.length ? '<table class="prom-table"><thead><tr><th class="prom-table__header-cell">Titel</th><th class="prom-table__header-cell">Handlinger</th></tr></thead><tbody class="prom-table__body">' + here.items.map(i =>
    '<tr id="' + i.elementId + '"><td><div class="prom-table-cell__data"><img class="prom-table-cell__icon" src="/i?' + (i.isFolder ? 'f' : 'ExtensionId=5009&') + '"><a class="prom-link" href="' + i.elementUrl + '">' + i.title + '</a></div></td><td><div><div class="prom-table-cell__button-dropdown">…</div></div></td></tr>').join('') + '</tbody></table>' : 'Mappen er tom';
};
show(); addEventListener('popstate', show);
window.goTo = id => { history.pushState({}, '', '/Resources?FolderID=' + id); show(); };
</script>`;
const server = https.createServer({ key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) }, (request, response) => {
  const url = new URL(request.url, `https://${request.headers.host}`);
  const host = url.hostname.split('.')[0], html = text => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(text); };
  const go = to => { response.writeHead(302, { location: to }); response.end(); };
  let match;
  if (host === 'ek') {
    if (url.pathname === '/Resources') return html(page());
    if ((match = url.pathname.match(/folder\/(\d+)\/elements/))) return response.end(JSON.stringify({ elements: tree[match[1]].items }));
    if ((match = url.pathname.match(/folder\/(\d+)\/v1/))) return response.end(JSON.stringify({ folderElements: { elements: tree[match[1]].items } }));
    if (url.pathname.includes('breadcrumbs')) return response.end(JSON.stringify({ breadcrumbList: [] }));
    if (url.pathname.endsWith('ViewLearningToolElement.aspx')) return html(`<iframe src="https://platform.itslearning.com/LoginSSO.aspx?id=${url.searchParams.get('LearningToolElementId')}"></iframe>`);
  }
  if (host === 'platform') return setTimeout(() => go(`https://resource.itslearning.com/File/View.aspx?LearningObjectId=${url.searchParams.get('id')}&LearningObjectInstanceId=9&itslearningbaseurl=https%3a%2f%2fek.itslearning.com`), 300);
  if (host === 'resource' && url.pathname === '/File/View.aspx') return html('file page');
  if (host === 'resource') return go(`https://filerepository.itslearning.com/${url.searchParams.get('LearningObjectId')}?Download=1`);
  if (host === 'filerepository') {
    const id = url.pathname.slice(1), pieces = id === '11' ? 60 : 12, piece = Buffer.alloc(100000, Number(id));
    response.writeHead(200, { 'content-type': 'application/pdf', 'content-length': pieces * piece.length, 'content-disposition': `attachment; filename*=UTF-8''fil%20${id}.pdf` });
    let sent = 0;
    const timer = setInterval(() => { response.write(piece); if (++sent === pieces) { clearInterval(timer); response.end(); served.add(id); } }, 100);
    request.on('close', () => { clearInterval(timer); if (sent < pieces) aborted.add(id); });
    return;
  }
  response.writeHead(404); response.end();
}).listen(PORT, '127.0.0.1');

const profile = path.join(dir, 'profile');
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${DEBUG}`, '--ignore-certificate-errors',
  `--host-resolver-rules=MAP *.itslearning.com 127.0.0.1:${PORT}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', `--load-extension=${path.resolve(__dirname, '..')}`, '--window-size=1300,900', 'about:blank']);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures++; console.log(ok ? 'ok  ' : 'FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); };
const finish = code => { edge.kill(); server.close(); process.exit(code); };
setTimeout(() => { console.log('timeout'); finish(1); }, 90000);
process.on('unhandledRejection', error => { console.log(error); finish(1); });

(async () => {
  await sleep(2500);
  const target = (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find(item => item.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(), errors = [], saved = [];
  let id = 0, asked = 0;
  socket.onmessage = message => {
    const data = JSON.parse(message.data);
    if (waiting.has(data.id)) { waiting.get(data.id)(data); waiting.delete(data.id); }
    if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description?.slice(0, 300));
    if (data.method === 'Page.downloadWillBegin') saved.push(data.params.suggestedFilename);
    if (data.method === 'Page.javascriptDialogOpening') { asked++; send('Page.handleJavaScriptDialog', { accept: false }); }
  };
  await new Promise(resolve => { socket.onopen = resolve; });
  const send = (method, params = {}) => new Promise(resolve => { const i = ++id; waiting.set(i, resolve); socket.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expression => { const answer = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result; return answer?.exceptionDetails ? `ERR ${answer.exceptionDetails.exception?.description}` : answer?.result?.value; };
  const until = async (expression, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expression) === true) return true; await sleep(100); } return false; };
  const shot = async name => { if (!process.argv[2]) return; const image = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.argv[2], name), Buffer.from(image.result.data, 'base64')); };
  const click = async selector => {
    const at = await ev(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
  };
  await send('Page.enable'); await send('Runtime.enable');
  // headless Edge may ignore --window-size (some versions open at 500x320), which leaves rows out of reach
  await send('Emulation.setDeviceMetricsOverride', { width: 1300, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  await send('Page.navigate', { url: 'https://ek.itslearning.com/Resources?FolderID=1' });
  check('buttons on files and folders', await until(`document.querySelectorAll('.jl-download').length === 3`));
  const button = key => `.jl-download[data-key="${key}"]`;
  const has = (key, name) => `document.querySelector('${button(key)}').classList.contains('${name}')`;

  await click(button('file:11'));
  check('ring fills while it arrives', await until(has('file:11', 'jl-progress')));
  check('downloads button beside Sorter efter', await ev(`document.querySelector('.jl-downloads')?.nextElementSibling?.textContent.includes('Sorter efter')`), await ev(`document.querySelector('.jl-downloads')?.textContent`));
  await click(button('file:11'));
  check('second click stops it', await until(`!${has('file:11', 'jl-progress')} && !${has('file:11', 'jl-busy')}`, 2000));
  await sleep(800);
  check('the server saw it stop', aborted.has('11'));
  check('nothing saved, no page left', saved.length === 0 && await ev(`location.search`) === '?FolderID=1', saved);

  await click(button('file:11'));
  await until(has('file:11', 'jl-progress'));
  await click(button('folder:2'));
  await sleep(1300);
  await ev(`goTo(4)`);
  await sleep(500);
  check('still shown in an empty folder', await ev(`document.querySelector('.jl-downloads')?.parentElement === document.body && /Henter \\d+ %/.test(document.querySelector('.jl-downloads').textContent)`));
  await ev(`history.back()`);
  check('row shows its progress again after coming back', await until(has('file:11', 'jl-progress'), 3000));
  await click('.jl-downloads');
  check('list opens', await until(`document.querySelector('.jl-downloads-sheet').matches(':popover-open')`, 2000));
  await sleep(700);
  console.log(await ev(`document.querySelector('.jl-downloads-sheet').innerText.replace(/\\n+/g, ' | ')`));
  check('files with their folders', await ev(`[...document.querySelectorAll('.jl-job li small')].map(s => s.textContent).sort().join()`) === 'OPGAVE 5 › Grupper,OPGAVE 5 › Grupper,OPGAVE 5,Ressourcer'.split(',').sort().join(), await ev(`[...document.querySelectorAll('.jl-job li')].map(l => l.innerText.replace(/\\n/g, ' / '))`));
  await shot('downloads-dark.png');
  await ev(`document.documentElement.dataset.jl = 'light'`);
  await sleep(500);
  await shot('downloads-light.png');
  await send('Page.navigate', { url: 'https://ek.itslearning.com/Resources?FolderID=3' });
  await sleep(500);
  check('leaving the page asks first', asked === 1 && await ev(`location.search`) === '?FolderID=1', asked);
  check('folder zip done', await until(`[...document.querySelectorAll('.jl-job')].some(j => j.dataset.state === 'done' && /OPGAVE 5.zip/.test(j.innerText))`));
  await click('.jl-job:not([data-state="done"]) .jl-job-stop');
  check('stopped from the list', await until(`[...document.querySelectorAll('.jl-job')].filter(j => j.dataset.state === 'cancelled').length === 1`, 3000), await ev(`[...document.querySelectorAll('.jl-job')].map(j => j.dataset.state)`));
  await sleep(800);
  check('zip saved', saved.includes('OPGAVE 5.zip'), saved);
  const zip = path.join(dir, 'OPGAVE 5.zip');
  const inside = fs.existsSync(zip) ? execFileSync('C:/Windows/System32/tar.exe', ['-tf', zip]).toString().split(/\r?\n/).filter(Boolean) : [];
  check('zip has folders and files', inside.length === 5 && inside.some(name => /Grupper\/Hold A\.pdf$/.test(name)), inside);
  await ev(`document.querySelector('.jl-downloads-clear').click()`);
  check('cleared away', await until(`!document.querySelector('.jl-downloads')`, 2000));
  await ev(`goTo(3)`);
  await until(`!!document.querySelector('${button('file:13')}')`);
  await click(button('file:13'));
  check('a single file is saved under its own name', await (async () => { const end = Date.now() + 8000; while (Date.now() < end && !saved.includes('fil 13.pdf')) await sleep(100); return saved.includes('fil 13.pdf'); })(), saved);
  check('tick', await until(has('file:13', 'jl-done'), 2000));
  check('no script errors', !errors.length, errors);
  console.log(failures ? 'FAIL' : 'PASS');
  finish(failures ? 1 : 0);
})();
