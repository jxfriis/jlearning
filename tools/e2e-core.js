// Smoke test with the real extension in headless Edge (signed out): content.js runs to the end on ordinary pages, so
// what it builds is there, and nothing throws. Run from the project folder: node tools/e2e-core.js
const { spawn } = require('child_process');
const os = require('os'), path = require('path');
const PORT = 47997;
const profile = path.join(os.tmpdir(), 'jlearning-e2e-' + Date.now());
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`,
  '--disable-features=DisableLoadExtensionCommandLineSwitch', `--load-extension=${path.resolve(__dirname, '..')}`, '--window-size=1300,700', 'about:blank']);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => { console.log('timeout'); edge.kill(); process.exit(1); }, 40000);

(async () => {
  await sleep(2500);
  const page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(target => target.type === 'page');
  const socket = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(), errors = [];
  let id = 0;
  socket.onmessage = message => {
    const data = JSON.parse(message.data);
    if (waiting.has(data.id)) { waiting.get(data.id)(data); waiting.delete(data.id); }
    if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description?.slice(0, 200));
    if (data.method === 'Log.entryAdded' && data.params.entry.level === 'error' && /chrome-extension/.test(data.params.entry.url || '')) errors.push(data.params.entry.text);
  };
  await new Promise(resolve => { socket.onopen = resolve; });
  const send = (method, params = {}) => new Promise(resolve => { const i = ++id; waiting.set(i, resolve); socket.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Page.navigate', { url: 'https://ek.itslearning.com/index.aspx' });
  await sleep(1000);
  // stand-ins for the signed-in page's top bar and room bar
  await evaluate(`(() => {
    const personal = document.createElement('div'); personal.className = 'personal'; document.body.prepend(personal);
    const bar = document.createElement('div'); bar.className = 'prom-secondary-menu';
    bar.innerHTML = '<div class="prom-secondary-menu__title"><h1><a href="/x">Rum</a></h1></div><nav class="prom-secondary-navigation-container"><a id="resources-page" href="/Resources?FolderID=1">Ressourcer</a><a id="resources" href="/Resources?FolderID=1">Ressourcer</a></nav>';
    document.body.prepend(bar);
  })()`);
  await sleep(1500);
  const state = JSON.parse(await evaluate(`JSON.stringify({
    skin: document.documentElement.dataset.jl,
    roomView: document.documentElement.dataset.jlRoom !== undefined,
    roomSwitch: !!document.querySelector('.prom-secondary-menu__title .jl-reader-switch'),
    lightDarkSwitch: !!document.querySelector('.jl-switch'),
  })`));
  // Our extension's id, from the logo the page loads from it (Edge runs extensions of its own too).
  const extension = await evaluate(`(() => { const logo = document.createElement('img'); logo.className = 'prom-navigation__logo'; document.body.append(logo);
    const id = getComputedStyle(logo).content.match(/chrome-extension:\\/\\/([a-z]+)/)?.[1]; logo.remove(); return id; })()`);
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  state.background = targets.some(target => target.url === `chrome-extension://${extension}/background.js`);
  // the popup, opened in a tab of its own: its choices and the TimeEdit field are there
  if (extension) {
    const opened = await (await fetch(`http://127.0.0.1:${PORT}/json/new?chrome-extension://${extension}/popup.html`, { method: 'PUT' })).json();
    const tab = new WebSocket(opened.webSocketDebuggerUrl);
    await new Promise(resolve => { tab.onopen = resolve; });
    await sleep(1500);
    const evaluate = expression => new Promise(resolve => {
      tab.onmessage = message => resolve(JSON.parse(message.data).result?.result?.value);
      tab.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });
    state.popup = JSON.parse(await evaluate(`JSON.stringify({
      choices: [...document.querySelectorAll('.seg button')].map(b => b.textContent + (b.scrollWidth > b.clientWidth ? '(cut)' : '')).join(','),
      field: !!document.getElementById('schedule-url'),
      scheduleOff: document.querySelector('[data-key=scheduleOn]')?.getAttribute('aria-checked'),
    })`));
  }
  console.log('state', JSON.stringify(state));
  console.log('errors', JSON.stringify(errors));
  const ok = !errors.length && state.skin && state.roomView && state.roomSwitch && state.lightDarkSwitch && state.background && state.popup?.field && state.popup.scheduleOff === 'false';
  console.log(ok ? 'PASS' : 'FAIL');
  edge.kill();
  process.exit(ok ? 0 : 1);
})();
