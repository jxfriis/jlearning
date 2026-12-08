// All styling is plain CSS gated on html[data-jl]; this only sets that attribute.
// localStorage is read first because it is synchronous, so the page never paints unskinned.
(() => {
  const root = document.documentElement;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  let theme = 'dark';

  // The PDF, PowerPoint and Panopto video viewers are ours unless switched off, in which case they're left alone.
  const reader = location.pathname.startsWith('/PdfViewer/') ? 'pdf'
    : location.hostname === 'powerpoint.officeapps.live.com' ? 'ppt'
    : /\.panopto\.(eu|com)$/.test(location.hostname) ? 'video' : null;
  let readerOn = true;

  // Where the sun is reckoned from: the capital of your time zone, which is close enough for sunrise to the minute or
  // so, and needs no permission. Anywhere else, the time zone's own longitude at a middling latitude.
  const PLACES = {
    'Europe/Copenhagen': [55.68, 12.57], 'Atlantic/Faroe': [62.01, -6.77], 'America/Nuuk': [64.18, -51.72],
    'Europe/Oslo': [59.91, 10.75], 'Europe/Stockholm': [59.33, 18.07], 'Europe/Helsinki': [60.17, 24.94],
    'Europe/Berlin': [52.52, 13.40], 'Europe/Amsterdam': [52.37, 4.90], 'Europe/London': [51.51, -0.13],
    'Europe/Paris': [48.86, 2.35], 'Europe/Madrid': [40.42, -3.70], 'Europe/Rome': [41.90, 12.50],
  };
  const place = () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return PLACES[zone] || [50, -new Date().getTimezoneOffset() / 4];
  };
  // NOAA's sunrise equation, good to a few minutes
  function sunIsUp(now = new Date()) {
    const [lat, lon] = place();
    const rad = Math.PI / 180;
    const day = Math.floor((now - Date.UTC(now.getUTCFullYear(), 0, 0)) / 864e5);
    const year = 2 * Math.PI / 365 * (day - 1);
    const equation = 229.18 * (0.000075 + 0.001868 * Math.cos(year) - 0.032077 * Math.sin(year) - 0.014615 * Math.cos(2 * year) - 0.040849 * Math.sin(2 * year));
    const tilt = 0.006918 - 0.399912 * Math.cos(year) + 0.070257 * Math.sin(year) - 0.006758 * Math.cos(2 * year)
      + 0.000907 * Math.sin(2 * year) - 0.002697 * Math.cos(3 * year) + 0.00148 * Math.sin(3 * year);
    const cos = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(tilt)) - Math.tan(lat * rad) * Math.tan(tilt);
    if (cos > 1) return false;    // the sun doesn't rise today
    if (cos < -1) return true;    // nor set
    const hours = Math.acos(cos) / rad;
    const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
    const rise = 720 - 4 * (lon + hours) - equation, set = 720 - 4 * (lon - hours) - equation;
    const within = (m, a, b) => (a <= b ? m >= a && m < b : m >= a || m < b);   // a day can wrap past midnight UTC
    return within(minutes, (rise + 1440) % 1440, (set + 1440) % 1440);
  }

  const apply = () => {
    if (theme === 'off' || (reader && !readerOn)) {
      delete root.dataset.jl;
      delete root.dataset.jlReader;
      return;
    }
    const shown = theme === 'auto' ? (dark.matches ? 'dark' : 'light') : theme === 'sun' ? (sunIsUp() ? 'light' : 'dark') : theme;
    if (root.dataset.jl !== shown) root.dataset.jl = shown;
    if (reader) root.dataset.jlReader = reader;
  };
  const remember = (key, value) => {
    try { localStorage.setItem(`jl-${key}`, value); } catch {}   // sandboxed frames have no storage
  };
  const setTheme = value => {
    theme = value;
    remember('theme', value);
    apply();
  };
  const setReader = on => {
    readerOn = on;
    remember('reader', on);
    apply();
    dispatchEvent(new Event('resize'));   // both viewers lay themselves out from the window
  };

  try {
    theme = localStorage.getItem('jl-theme') || theme;
    readerOn = localStorage.getItem('jl-reader') !== 'false';
  } catch {}
  apply();

  const readerKey = kind => ({ pdf: 'readerPdf', ppt: 'readerPpt', video: 'readerVideo' })[kind];
  chrome.storage.sync.get(reader ? ['theme', readerKey(reader)] : ['theme'], saved => {
    if (saved.theme && saved.theme !== theme) setTheme(saved.theme);
    if (reader && (saved[readerKey(reader)] ?? true) !== readerOn) setReader(!readerOn);
  });
  chrome.storage.onChanged.addListener(changes => {
    if (changes.theme) setTheme(changes.theme.newValue);
    if (reader && changes[readerKey(reader)]) setReader(changes[readerKey(reader)].newValue);
  });
  dark.addEventListener('change', apply);
  setInterval(() => { if (theme === 'sun') apply(); }, 60000);   // follows the sun while the page is open
  if (reader) addEventListener('load', () => dispatchEvent(new Event('resize')));

  function readerSwitch(key, onShow, text = 'jlearning reader', fallback = true) {
    const button = document.createElement('button');
    const label = document.createElement('span');
    const track = document.createElement('b');
    label.textContent = text;
    track.append(document.createElement('i'));
    button.type = 'button';
    button.className = 'jl-reader-switch';
    button.title = text;
    button.setAttribute('role', 'switch');
    button.append(label, track);
    const show = on => {
      button.setAttribute('aria-checked', on);
      onShow?.(on);
    };
    chrome.storage.sync.get(key, saved => show(saved[key] ?? fallback));
    chrome.storage.onChanged.addListener(changes => { if (changes[key]) show(changes[key].newValue); });
    button.addEventListener('click', () => {
      const on = button.getAttribute('aria-checked') !== 'true';
      show(on);
      chrome.storage.sync.set({ [key]: on });
    });
    return button;
  }

  // The page around a viewer holds its "open" link; the switch between our reader and theirs goes beside it.
  // With our reader on, that row joins the viewer's toolbar (see the end of readers.css).
  // A file opened in a hidden frame by the download button (see downloadFile) only passes on where to fetch it, and stops.
  if (location.hostname === 'resource.itslearning.com' && location.pathname === '/File/View.aspx' && window.name.startsWith('jl-download:')) {
    const params = new URLSearchParams(location.search);
    const object = params.get('LearningObjectId'), instance = params.get('LearningObjectInstanceId');
    if (object && instance) {
      top.postMessage({ jlDownload: {
        id: window.name.slice('jl-download:'.length),
        url: `https://resource.itslearning.com/Proxy/DownloadRedirect.ashx?LearningObjectId=${object}&LearningObjectInstanceId=${instance}`,
      } }, params.get('itslearningbaseurl') || 'https://ek.itslearning.com');   // the school's own itslearning address
      window.stop();
    }
  }

  if (location.pathname === '/File/View.aspx') {
    document.addEventListener('DOMContentLoaded', () => {
      const kind = /.pptx?$/i.test(document.title) ? 'ppt' : /.pdf$/i.test(document.title) ? 'pdf' : null;
      const link = document.querySelector('a.ccl-iconlink');
      if (!kind || !link) return;
      link.before(readerSwitch(readerKey(kind), on => {
        if (on) root.dataset.jlMerge = kind;
        else delete root.dataset.jlMerge;
      }));
      if (kind === 'ppt' && /\.pptx$/i.test(document.title)) {
        const search = slideSearch();
        if (search) link.before(search);
      }
    });
  }

  // Search in a PowerPoint. Microsoft's viewer draws the slides but can't search them, so the text comes from the file
  // itself (pptx.js), fetched once on the first search. A result moves the viewer to its slide through our script in
  // the viewer's frame (see reader === 'ppt'), which also says which slide is showing.
  function slideSearch() {
    const params = new URLSearchParams(location.search);
    const object = params.get('LearningObjectId'), instance = params.get('LearningObjectInstanceId');
    if (!object || !instance || typeof jlPptxText !== 'function') return null;
    const url = `https://resource.itslearning.com/Proxy/DownloadRedirect.ashx?LearningObjectId=${object}&LearningObjectInstanceId=${instance}`;

    const box = make('span', 'jl-slide-search');
    const opener = make('button', 'jl-slide-search-open', 'Søg');
    opener.title = 'Søg i slides (Ctrl+F)';
    opener.prepend(make('i'));
    const panel = make('div', 'jl-slide-find');
    panel.popover = 'auto';   // closes on Escape and on a click elsewhere on the page
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Søg i slides');
    const field = make('label', 'jl-slide-field');
    const input = make('input');
    input.type = 'search';
    input.placeholder = 'Søg i slides og noter';
    input.autocomplete = 'off';
    const count = make('output', 'jl-slide-count');
    field.append(make('i'), input, count);
    const list = make('div', 'jl-slide-hits');
    list.setAttribute('role', 'listbox');
    const note = make('p', 'jl-slide-note');
    panel.append(field, note, list);
    opener.popoverTargetElement = panel;
    box.append(opener, panel);

    let slides = null, loading = null, viewer = null, viewerOrigin = '', position = null;
    let hits = [], active = -1, waiting = null;

    addEventListener('message', event => {
      if (!/^https:\/\/[\w-]+\.officeapps\.live\.com$/.test(event.origin)) return;
      if (event.data?.jlPpt) {
        viewer = event.source;
        viewerOrigin = event.origin;
        position = event.data.jlPpt;
        markCurrent();
        if (waiting) { goTo(waiting); waiting = null; }
      }
      if (event.data?.jlPptFind) open();
    });
    addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && root.dataset.jlMerge === 'ppt') {
        event.preventDefault();
        open();
      }
    });

    function open() {
      if (!panel.matches(':popover-open')) panel.showPopover();
      input.focus();
      input.select();
    }
    const place = () => {
      const at = opener.getBoundingClientRect();
      const width = Math.min(420, innerWidth - 24);
      Object.assign(panel.style, {
        width: `${width}px`,
        left: `${Math.max(12, Math.min(at.left, innerWidth - width - 12))}px`,
        top: `${at.bottom + 8}px`,
        maxHeight: `${Math.max(200, innerHeight - at.bottom - 90)}px`,
      });
    };
    // asks the viewer where it is, in case its own word came before this page listened
    const ask = (frames = window.frames) => {
      for (let i = 0; i < frames.length; i++) {
        frames[i].postMessage({ jlPptWhere: true }, '*');
        ask(frames[i].frames);
      }
    };
    panel.addEventListener('toggle', event => {
      if (event.newState !== 'open') return;
      place();
      input.focus();
      if (!viewer) ask();
      load();
    });
    addEventListener('resize', () => { if (panel.matches(':popover-open')) place(); });

    function load() {
      loading ||= (async () => {
        note.textContent = 'Henter slides …';
        const parts = await contentsOf(url, () => {}, new AbortController().signal);
        slides = await jlPptxText(new Uint8Array(await new Blob(parts).arrayBuffer()));
        note.textContent = '';
        show();
      })().catch(() => {
        loading = null;   // a later search tries again
        note.textContent = 'Slides kunne ikke læses. Prøv igen om lidt.';
      });
    }

    // The viewer skips hidden slides in its count, when it does; then so do we.
    const numbered = () => {
      const all = slides.map((slide, i) => ({ ...slide, number: i + 1 }));
      const shown = slides.filter(slide => !slide.hidden);
      if (position && shown.length === position.of && slides.length !== position.of) {
        return all.filter(slide => !slide.hidden).map((slide, i) => ({ ...slide, number: i + 1 }));
      }
      return all;
    };

    // the words around the first hit, with the hit marked
    function excerpt(text, query) {
      const flat = text.replace(/\n/g, ' · ');
      const at = flat.toLocaleLowerCase('da').indexOf(query);
      const span = make('span', 'jl-slide-excerpt');
      let start = Math.max(0, at - 36);
      if (start > 0) start = flat.indexOf(' ', start) + 1 || start;
      let end = Math.min(flat.length, at + query.length + 70);
      if (end < flat.length) end = flat.lastIndexOf(' ', end) > at + query.length ? flat.lastIndexOf(' ', end) : end;
      span.append(
        (start > 0 ? '… ' : '') + flat.slice(start, at),
        make('mark', '', flat.slice(at, at + query.length)),
        flat.slice(at + query.length, end) + (end < flat.length ? ' …' : ''),
      );
      return span;
    }

    function show() {
      const query = input.value.trim().toLocaleLowerCase('da');
      list.replaceChildren();
      hits = [];
      active = -1;
      count.textContent = '';
      if (!slides || !query) return;
      for (const slide of numbered()) {
        const inText = slide.text.toLocaleLowerCase('da').includes(query);   // the title is part of the text
        const inNotes = !inText && slide.notes.toLocaleLowerCase('da').includes(query);
        if (!inText && !inNotes) continue;
        const row = make('button', 'jl-slide-hit');
        row.setAttribute('role', 'option');
        row.dataset.number = slide.number;
        const head = make('span', 'jl-slide-hit-head');
        head.append(make('b', '', `Slide ${slide.number}`), make('span', '', slide.title || slide.text.split('\n')[0] || ''));
        if (inNotes) head.append(make('small', '', 'i noterne'));
        row.append(head, excerpt(inNotes ? slide.notes : slide.text, query));
        row.addEventListener('click', () => choose(hits.indexOf(row)));
        hits.push(row);
      }
      list.append(...hits);
      count.textContent = hits.length ? `${hits.length} slide${hits.length > 1 ? 's' : ''}` : 'Ingen';
      markCurrent();
    }
    input.addEventListener('input', show);

    function choose(index) {
      if (!hits.length) return;
      active = (index + hits.length) % hits.length;
      hits.forEach((row, i) => row.setAttribute('aria-selected', i === active));
      hits[active].scrollIntoView({ block: 'nearest' });
      goTo(Number(hits[active].dataset.number));
    }
    function goTo(number) {
      if (!viewer) {   // goes when the viewer answers
        waiting = number;
        note.textContent = 'Venter på visningen …';
        ask();
        return;
      }
      note.textContent = '';
      viewer.postMessage({ jlGoToSlide: number }, viewerOrigin);
    }
    function markCurrent() {
      for (const row of hits) row.toggleAttribute('data-current', Number(row.dataset.number) === position?.at);
    }
    // Enter goes to the next hit, Shift+Enter back; the arrows too
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const back = event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey);
        choose(active < 0 ? (back ? -1 : 0) : active + (back ? -1 : 1));
      }
    });

    return box;
  }

  // In Microsoft's PowerPoint viewer: go to a slide when the page around it asks, and tell it which slide is showing.
  // Its buttons answer the mouse, not .click(). The slide menu jumps straight to a slide; it lists ten at a time,
  // with a row for each other ten, so it may take a step. Without it, one slide at a time.
  if (reader === 'ppt') {
    const menuButton = () => document.querySelector('[id^="ButtonSlideMenu"]');
    const where = () => {
      const found = menuButton()?.textContent.match(/(\d+)\D+(\d+)/);
      return found ? { at: Number(found[1]), of: Number(found[2]) } : null;
    };
    const tell = message => {
      for (let frame = window; frame !== top;) {
        frame = frame.parent;
        frame.postMessage(message, '*');   // nothing private: a slide number
      }
    };
    const press = el => {
      const box = el.getBoundingClientRect();
      const at = { bubbles: true, cancelable: true, view: window, button: 0, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, at));
      }
    };
    const until = (ready, ms) => new Promise(resolve => {
      const start = performance.now();
      (function check() {
        if (ready()) resolve(true);
        else if (performance.now() - start > ms) resolve(false);
        else setTimeout(check, 15);
      })();
    });
    const label = () => menuButton()?.textContent;

    let going = null;
    async function goTo(target) {
      const here = where();
      if (!here || target < 1 || target > here.of || here.at === target) return;
      const menu = () => document.getElementById('slideMenu_Element');
      const menuOpen = () => menu() && getComputedStyle(menu()).display !== 'none';
      const rows = () => [...(menu()?.children || [])];
      if (!menuOpen()) { press(menuButton()); await until(menuOpen, 800); }
      for (let step = 0; step < 6 && menuOpen(); step++) {
        const row = rows().find(cell => cell.textContent.trim().startsWith(`${target}:`));
        if (row) {
          const was = label();
          press(row);
          if (await until(() => label() !== was, 2500) && where()?.at === target) return;
          break;
        }
        const ten = rows().find(cell => {
          const range = cell.textContent.trim().match(/^\D*(\d+)\s*[-–]\s*(\d+)$/);
          return range && target >= Number(range[1]) && target <= Number(range[2]);
        });
        if (!ten) break;
        const before = rows().map(cell => cell.textContent).join();
        press(ten);
        await until(() => rows().map(cell => cell.textContent).join() !== before, 800);
      }
      if (menuOpen()) press(menuButton());
      const until15 = performance.now() + 15000;
      while (performance.now() < until15) {
        const now = where();
        if (!now || now.at === target) return;
        const was = label();
        press(document.querySelector(now.at < target ? '[id^="ButtonFastFwd"]' : '[id^="ButtonFastBack"]'));
        await until(() => label() !== was, 400);   // a press during a slide's change is lost, so it presses again
      }
    }
    const report = () => { const now = where(); if (now) tell({ jlPpt: now }); };
    addEventListener('message', event => {
      if (!/^https:\/\/[\w-]+\.itslearning\.com$/.test(event.origin)) return;
      if (event.data?.jlPptWhere) report();
      if (!Number.isInteger(event.data?.jlGoToSlide)) return;
      const target = event.data.jlGoToSlide;
      going = (going || Promise.resolve()).then(() => goTo(target)).catch(() => {});
    });
    addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && root.dataset.jlReader && menuButton()) {
        event.preventDefault();
        event.stopPropagation();
        tell({ jlPptFind: true });
      }
    }, true);

    // the viewer builds its bar some time after the page loads
    let tries = 0;
    const wait = setInterval(() => {
      const button = menuButton();
      if (!button && ++tries < 120) return;
      clearInterval(wait);
      if (!button) return;
      new MutationObserver(report).observe(button, { childList: true, subtree: true, characterData: true });
      report();
    }, 500);
  }

  // A Panopto video sits in a frame from another site, which tells this page it's there. The switch goes in the title row.
  if (location.pathname === '/LearningToolElement/ViewLearningToolElement.aspx') {
    addEventListener('message', function panopto(event) {
      if (!event.data?.jlPanopto || !/^https:\/\/[^/]+\.panopto\.(eu|com)$/.test(event.origin)) return;
      removeEventListener('message', panopto);
      whenReady(() => document.querySelector('.prom-page-header-editable__header-container'), row => {
        row.append(readerSwitch('readerVideo', null, 'jlearning player'));
      });
    });
  }

  // PDF.js fills its toolbar, so the switch and the new tab button live inside it.
  if (reader === 'pdf') {
    document.addEventListener('DOMContentLoaded', () => {
      const print = document.getElementById('printButton');
      if (!print) return;
      print.before(readerSwitch(readerKey('pdf')));

      customizeSearch();

      if (window === top) return;   // already in its own tab
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'toolbarButton jl-open-tab';
      open.title = 'Åbn i ny fane';
      open.setAttribute('aria-label', 'Åbn i ny fane');
      open.addEventListener('click', () => window.open(location.href, '_blank', 'noopener'));
      print.before(open);
    });
  }

  // Our search field on PDF.js's search engine: its input and buttons stay and keep working, and get our labels,
  // a result count inside the field, a close button, and closing on a click elsewhere.
  function customizeSearch() {
    const find = document.getElementById('findbar');
    const findButton = document.getElementById('viewFindButton');
    const input = document.getElementById('findInput');
    const results = document.getElementById('findResultsCount');
    if (!find || !findButton || !input || !results) return;

    const relabel = (el, text, attr) => {
      el?.removeAttribute('data-l10n-id');   // or PDF.js translates it back
      if (attr) el?.setAttribute(attr, text);
      else if (el) el.textContent = text;
    };
    relabel(input, 'Søg i dokumentet', 'placeholder');
    relabel(document.getElementById('findPreviousButton'), 'Forrige', 'title');
    relabel(document.getElementById('findNextButton'), 'Næste', 'title');
    for (const [id, text] of [['findHighlightAll', 'Fremhæv alle'], ['findMatchCase', 'Store/små'],
      ['findMatchDiacritics', 'Accenter'], ['findEntireWord', 'Hele ord']]) {
      relabel(document.querySelector(`label[for="${id}"]`), text);
    }

    const count = document.createElement('output');
    count.className = 'jl-find-count';
    const showCount = () => {
      if (!input.value) count.textContent = '';
      else if (input.getAttribute('data-status') === 'notFound') count.textContent = 'Ingen';
      else {
        const { current, total } = JSON.parse(results.getAttribute('data-l10n-args') || '{}');
        count.textContent = total ? `${current} af ${total}` : '';
      }
    };
    const watch = new MutationObserver(showCount);
    watch.observe(results, { attributes: true, attributeFilter: ['data-l10n-args'] });
    watch.observe(input, { attributes: true, attributeFilter: ['data-status'] });
    input.addEventListener('input', showCount);

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'jl-find-close';
    close.title = 'Luk søgning';
    close.setAttribute('aria-label', 'Luk søgning');
    close.addEventListener('click', () => findButton.click());   // through its button, to keep PDF.js's state right

    document.getElementById('findInputContainer').append(close);
    input.after(count);

    document.addEventListener('pointerdown', event => {
      if (!root.dataset.jlReader || find.classList.contains('hidden')) return;
      if (!find.contains(event.target) && !findButton.contains(event.target)) findButton.click();
    });
  }

  // The site's scripts render the room's bar after the page loads, so wait for what's needed.
  function whenReady(find, then, patience = 8000) {
    const found = find();
    if (found) return then(found);
    const watch = new MutationObserver(() => {
      const el = find();
      if (el) { watch.disconnect(); then(el); }
    });
    watch.observe(root, { childList: true, subtree: true });
    setTimeout(() => watch.disconnect(), patience);
  }

  const makeButton = (label, cls, go) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = cls;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', go);
    return button;
  };

  // Back and forward: always first in the room's title row, on every page in a room, so they never move. A PDF or
  // PowerPoint opens in a frame whose history this page's navigation can't see, so only a folder list, which is
  // all this page's own history, greys out forward.
  function makeHistoryButtons() {
    // Back goes back, or, on a page with nothing behind it (opened in a new tab, say), to the room's front page.
    const back = makeButton('Tilbage', 'jl-back', () => {
      const home = document.querySelector('.jl-room-home[href]');
      if (history.length > 1 || !home) history.back();
      else location.assign(home.href);
    });
    const forward = makeButton('Frem', 'jl-forward', () => history.forward());
    const arrows = document.createElement('div');
    arrows.className = 'jl-history';
    arrows.append(back, forward);
    const refresh = () => {
      forward.disabled = window.navigation?.canGoForward === false;   // nothing ahead (browsers without this API keep it on)
    };
    window.navigation?.addEventListener('currententrychange', refresh);
    // A page prepared ahead of time (see the speculation rules) is made before you go to it, when it has no history yet;
    // the buttons look again once it's shown.
    document.addEventListener('prerenderingchange', refresh);
    addEventListener('pageshow', refresh);
    refresh();
    return arrows;
  }

  // Folders always open from the top, with the newest first, through the site's own sort menu. Once per folder, so
  // choosing another sort still works until the next folder. Going back keeps your place instead.
  function sortNewestFirst() {
    // The site scrolls down to the list after a sort, which makes sense when you chose it yourself but not when a
    // folder opens. So the page stays put for a moment, unless you start scrolling yourself.
    let release = () => {};
    function holdScroll(y) {
      release();
      const inputs = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
      const stay = () => { if (scrollY !== y) scrollTo({ top: y, behavior: 'instant' }); };
      // a list being redrawn makes the page shorter for a moment, which moves it without a scroll event when it grows back
      const growth = new ResizeObserver(stay);
      growth.observe(document.documentElement);
      const stop = () => {
        growth.disconnect();
        removeEventListener('scroll', stay);
        for (const type of inputs) removeEventListener(type, stop, true);
      };
      release = stop;
      addEventListener('scroll', stay);
      for (const type of inputs) addEventListener(type, stop, true);
      setTimeout(stop, 2500);
      stay();
    }
    window.navigation?.addEventListener('currententrychange', event => {
      if (event.navigationType !== 'traverse' && location.pathname.startsWith('/Resources')) holdScroll(0);
    });

    // a folder became or stopped being a favorite: ask for the list again, if it's in our order
    document.addEventListener('jl-resort', () => {
      const current = [...document.querySelectorAll('.prom-table__header-cell')].find(cell => /Udgivet/.test(cell.textContent));
      const newest = [...document.querySelectorAll('.prom-dropdown__listitem')].find(item => /nyeste først/i.test(item.textContent));
      if (current?.getAttribute('aria-sort') !== 'descending' || !newest) return;
      holdScroll(scrollY);
      newest.click();
    });

    let clicked = false;   // once per visit to a folder, so choosing another sort yourself sticks
    let visiting = location.search;
    const check = () => {
      if (visiting !== location.search) { visiting = location.search; clicked = false; }
      if (clicked || !root.dataset.jl) return;
      const current = [...document.querySelectorAll('.prom-table__header-cell')].find(cell => /Udgivet/.test(cell.textContent));
      const newest = [...document.querySelectorAll('.prom-dropdown__listitem')].find(item => /nyeste først/i.test(item.textContent));
      if (!current || !newest || current.getAttribute('aria-sort') === 'descending') return;
      clicked = true;
      holdScroll(scrollY);
      newest.click();
    };
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; check(); });
    }).observe(root, { childList: true, subtree: true });
    check();
  }

  // A folder tree in Ressourcer's side panel: the path to where you are stays open, the rest folds. Branches load when
  // opened. It moves between folders the way the site's own links do, through its router, so nothing reloads.
  function addFolderTree() {
    const folderIn = url => url?.match(/FolderID=(\d+)/)?.[1];
    const tree = document.createElement('nav');
    tree.className = 'jl-tree';
    tree.setAttribute('aria-label', 'Mapper');
    const heading = document.createElement('div');
    heading.className = 'jl-tree-heading';
    heading.textContent = 'Mapper';
    const top = document.createElement('ul');
    const favHeading = document.createElement('div');
    favHeading.className = 'jl-tree-heading';
    favHeading.textContent = 'Favoritter';
    const favList = document.createElement('ul');
    favList.className = 'jl-tree-favs';
    tree.append(favHeading, favList, heading, top);

    // moves between folders through the site's router, like its own links
    const goTo = (event, id, url) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      if (folderIn(location.search) === id) return;
      const state = { __historySync: { FolderID: Number(id) } };
      history.pushState(state, '', url);
      dispatchEvent(new PopStateEvent('popstate', { state }));
    };

    // Favorites live in the browser's synced storage. The page's own script reads the ids from localStorage to order lists.
    let favs = [];
    const isFav = id => favs.some(item => item.id === String(id));
    const homeFolder = () => folderIn(document.getElementById('resources-page')?.href);
    const setFavs = next => {
      favs = next;
      try { localStorage.setItem('jl-fav-folders', JSON.stringify(favs.map(item => item.id))); } catch {}
    };
    function toggleFav(item) {
      setFavs(isFav(item.id) ? favs.filter(other => other.id !== item.id) : [...favs, item]);
      chrome.storage.sync.set({ favFolders: favs });
      showFavs();
      document.dispatchEvent(new Event('jl-resort'));
    }
    const makeStar = getItem => {
      const star = document.createElement('button');
      star.type = 'button';
      star.className = 'jl-fav-star';
      star.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        toggleFav(getItem());
      });
      return star;
    };
    const paintStar = (star, on) => {
      star.setAttribute('aria-pressed', on);
      const label = on ? 'Fjern fra favoritter' : 'Føj til favoritter';
      star.title = label;
      star.setAttribute('aria-label', label);
    };
    function showFavs() {
      const here = favs.filter(item => item.home === homeFolder());
      favHeading.hidden = favList.hidden = !here.length;
      favList.replaceChildren(...here.map(item => {
        const row = document.createElement('div');
        row.className = 'jl-tree-row';
        row.classList.toggle('jl-tree-current', folderIn(location.search) === item.id);
        const link = document.createElement('a');
        link.href = item.url;
        link.textContent = item.title;
        link.title = item.title;
        link.addEventListener('click', event => goTo(event, item.id, item.url));
        const star = makeStar(() => item);
        paintStar(star, true);
        row.append(link, star);
        const node = document.createElement('li');
        node.append(row);
        return node;
      }));
      for (const [id, { row }] of nodes) row.classList.toggle('jl-tree-fav', isFav(id));
      starRows();
    }
    // a star on every folder in the list; the site redraws rows, so this runs after each change
    function starRows() {
      for (const row of document.querySelectorAll('#Resources .prom-table__body tr')) {
        const link = row.querySelector('a[href*="FolderID"]');
        let star = row.querySelector('.jl-fav-star');
        if (!link) { star?.remove(); continue; }
        if (!star) {
          star = makeStar(() => {
            const current = row.querySelector('a[href*="FolderID"]');
            return { id: folderIn(current.getAttribute('href')), title: current.textContent.trim(), url: current.getAttribute('href'), home: homeFolder() };
          });
          row.querySelector('.prom-table-cell__data')?.append(star);
        }
        paintStar(star, isFav(folderIn(link.getAttribute('href'))));
      }
    }
    chrome.storage.onChanged.addListener(changes => {
      if (!changes.favFolders) return;
      setFavs(changes.favFolders.newValue || []);
      showFavs();
    });

    const asked = new Map();
    const foldersIn = id => {
      if (!asked.has(id)) {
        asked.set(id, fetch(`/restapi/resources/folder/${id}/v1`)
          .then(response => (response.ok ? response.json() : Promise.reject(response)))
          .then(folder => folder.folderElements.elements.filter(item => item.isFolder))
          .catch(() => { asked.delete(id); return []; }));
      }
      return asked.get(id);
    };

    const nodes = new Map();
    function makeNode(item) {
      const id = String(item.elementId);
      const node = document.createElement('li');
      const row = document.createElement('div');
      row.className = 'jl-tree-row';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'jl-tree-toggle';
      toggle.setAttribute('aria-label', item.title);
      toggle.setAttribute('aria-expanded', 'false');
      const link = document.createElement('a');
      link.href = item.elementUrl;
      link.textContent = item.title;
      link.title = item.title;
      const branch = document.createElement('ul');
      branch.hidden = true;
      row.append(toggle, link);
      node.append(row, branch);

      let filled = false;
      const open = async show => {
        toggle.setAttribute('aria-expanded', show);
        branch.hidden = !show;
        if (!show || filled) return;
        filled = true;
        const children = await foldersIn(id);
        branch.replaceChildren(...children.map(makeNode));
        if (!children.length) {
          row.classList.add('jl-tree-leaf');
          branch.hidden = true;
        }
      };
      toggle.addEventListener('click', () => open(toggle.getAttribute('aria-expanded') !== 'true'));
      link.addEventListener('click', event => goTo(event, id, item.elementUrl));
      row.classList.toggle('jl-tree-fav', isFav(id));
      nodes.set(id, { row, link, open });
      return node;
    }

    // keep the path to the current folder open and marked
    async function follow() {
      const current = folderIn(location.search);
      if (!current) return;
      for (const { row, link } of nodes.values()) {
        row.classList.remove('jl-tree-current');
        link.removeAttribute('aria-current');
      }
      const response = await fetch(`/restapi/resources/breadcrumbs/${current}/v1?useContentArea=false`).catch(() => null);
      if (!response?.ok || folderIn(location.search) !== current) return;
      const { breadcrumbList } = await response.json();
      for (const crumb of breadcrumbList.slice(1)) await nodes.get(folderIn(crumb.url))?.open(true);
      const here = nodes.get(current);
      here?.row.classList.add('jl-tree-current');
      here?.link.setAttribute('aria-current', 'page');
      showFavs();
    }

    const place = () => {
      const primary = document.querySelector('.prom-navigation-panel__primary-items');
      if (primary && tree.previousElementSibling !== primary) primary.after(tree);
      starRows();
    };
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; place(); });
    }).observe(root, { childList: true, subtree: true });
    window.navigation?.addEventListener('currententrychange', follow);

    whenReady(() => document.getElementById('resources-page'), async homeLink => {
      const home = folderIn(homeLink.href);
      if (!home) return;
      const { favFolders } = await chrome.storage.sync.get('favFolders');
      setFavs(favFolders || []);
      top.replaceChildren(...(await foldersIn(home)).map(makeNode));
      place();
      showFavs();
      follow();
    });
  }

  // Downloading a file from a list. itslearning's download address needs two ids that only its own file page has, behind
  // a sign-in hop to another of its sites. So the file opens in a hidden frame, which passes the address back (see the
  // top of this file), and the background fetches it from there. A file opens as usual if that doesn't work out within
  // 15 seconds. Each address is remembered while the page is open.
  const addresses = new Map();
  addEventListener('message', event => {
    const found = event.data?.jlDownload;
    if (event.origin !== 'https://resource.itslearning.com' || !found) return;
    addresses.get(found.id)?.resolve(found.url);
  });
  // where file `id` can be fetched from, or null
  function addressOf(id) {
    let entry = addresses.get(id);
    if (entry) return entry.ready;
    entry = {};
    entry.ready = new Promise(resolve => {
      entry.resolve = resolve;
      setTimeout(() => resolve(null), 15000);
    }).then(url => {
      if (!url) addresses.delete(id);   // try again next time
      return url;
    });
    addresses.set(id, entry);
    fetch(`/LearningToolElement/ViewLearningToolElement.aspx?LearningToolElementId=${id}`)
      .then(response => response.text())
      .then(html => {
        const src = new DOMParser().parseFromString(html, 'text/html').querySelector('iframe[src*="LoginSSO"]')?.getAttribute('src');
        if (!src) throw new Error('no frame');
        const frame = document.createElement('iframe');
        frame.name = `jl-download:${id}`;
        frame.className = 'jl-download-frame';
        frame.setAttribute('aria-hidden', 'true');
        frame.tabIndex = -1;
        frame.src = src;
        document.body.append(frame);
        entry.ready.finally(() => frame.remove());
      })
      .catch(() => entry.resolve(null));
    return entry.ready;
  }
  const save = (blob, name) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  };
  const safeName = name => name.replace(/[\\/:*?"<>|]+/g, '_').replace(/[. ]+$/, '').trim() || 'uden navn';
  const folderIdIn = url => url?.match(/FolderID=(\d+)/)?.[1];
  const isFileItem = item => !item.isFolder && /ExtensionId=5009\b/.test(item.iconUrl || '');
  const folderTitle = () => document.querySelector('#Resources .prom-page-header__header-title-text')?.textContent.trim() || 'Ressourcer';
  async function elementsIn(folder, signal) {
    const all = [];
    for (let page = 0; page < 20; page++) {
      const response = await fetch(`/restapi/resources/folder/${folder}/elements/v1?pageIndex=${page}&pageSize=100&searchString=&sortBy=ModifiedDT:Descending`, { signal });
      if (!response.ok) break;
      const { elements = [] } = await response.json();
      all.push(...elements);
      if (elements.length < 100) break;
    }
    return all;
  }

  // a file's contents, through the extension's background (background.js), as the page itself may not read them
  const fromBase64 = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));
  const contentsOf = (url, progress, signal) => new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: 'jl-file' });
    const parts = [];
    let total = 0, got = 0;
    const end = (settle, value) => { signal.removeEventListener('abort', stop); settle(value); };
    const stop = () => { port.disconnect(); end(reject, new Error('cancelled')); };   // which also stops the background's fetch
    signal.addEventListener('abort', stop);
    port.onMessage.addListener(message => {
      if ('total' in message) { total = message.total; parts.name = message.name; progress(0, total); }
      else if (message.piece) {
        const part = fromBase64(message.piece);
        parts.push(part);
        got += part.length;
        progress(got, total);
      } else {
        port.disconnect();
        if (message.done) end(resolve, parts); else end(reject, new Error(message.error));
      }
    });
    port.onDisconnect.addListener(() => end(reject, new Error('disconnected')));
    port.postMessage({ url });
  });

  /* ---------- downloads: each is a job that lives apart from the button that started it ---------- */
  // job: { key, title, state: finding | loading | packing | done | failed | cancelled, files, controller, started, note }
  // file: { id, name, folder, path, state: waiting | finding | loading | done | failed, got, total }
  const jobs = [];
  const active = job => ['finding', 'loading', 'packing'].includes(job.state);
  const jobOf = key => jobs.findLast(job => job.key === key);
  const shareOf = job => {
    if (job.state === 'done' || job.state === 'packing') return 1;
    if (!job.files.length) return 0;
    return job.files.reduce((sum, file) => sum + (file.state === 'done' || file.state === 'failed' ? 1
      : file.state === 'loading' ? (file.total ? Math.min(1, file.got / file.total) : 0.5) : 0), 0) / job.files.length;
  };
  // six files at a time over all downloads: most of the wait is itslearning's sign-in hop per file
  const line = [];
  let running = 0;
  async function slot(signal, work) {
    if (running >= 6) await new Promise(resolve => line.push(resolve));
    running++;
    try {
      signal.throwIfAborted();
      return await work();
    } finally {
      running--;
      line.shift()?.();
    }
  }
  const unlessStopped = (promise, signal) => new Promise((resolve, reject) => {
    const stop = () => reject(new Error('cancelled'));
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
  async function fetchFile(file, signal) {
    return slot(signal, async () => {
      file.state = 'finding';
      repaint();
      const url = await unlessStopped(addressOf(file.id), signal);
      if (!url) throw new Error('no address');
      file.state = 'loading';
      const parts = await contentsOf(url, (got, total) => { file.got = got; file.total = total; repaint(); }, signal);
      file.state = 'done';
      repaint();
      return parts;
    });
  }

  // leaving the page would stop what's being fetched, so the browser asks first
  const askBeforeLeaving = event => event.preventDefault();
  function dropJob(job) {
    job.view?.root.remove();
    jobs.splice(jobs.indexOf(job), 1);
  }
  function startJob(key, title, work) {
    const before = jobOf(key);
    if (before && active(before)) return;
    if (before) dropJob(before);   // a new try takes the old one's place
    const job = { key, title, state: 'finding', files: [], controller: new AbortController(), started: Date.now(), note: '' };
    jobs.push(job);
    addEventListener('beforeunload', askBeforeLeaving);
    repaint();
    work(job, job.controller.signal).then(() => { job.state = 'done'; }, error => {
      job.state = job.controller.signal.aborted ? 'cancelled' : 'failed';
      if (job.state === 'failed') job.note = error.forUser || 'Kunne ikke hentes.';
    }).finally(() => {
      job.ended = Date.now();
      if (!jobs.some(active)) removeEventListener('beforeunload', askBeforeLeaving);
      repaint();
      setTimeout(repaint, 1700);   // the button's tick goes away again
      job.after?.();
    });
  }
  const cancelJob = job => { if (active(job) && job.state !== 'packing') job.controller.abort(); };
  const forUser = text => Object.assign(new Error(text), { forUser: text });

  function downloadFile(id, fallback, title, folder) {
    startJob(`file:${id}`, title, async (job, signal) => {
      const file = { id, name: title, folder, state: 'waiting', got: 0, total: 0 };
      job.files.push(file);
      job.state = 'loading';
      try {
        const parts = await fetchFile(file, signal);
        save(new Blob(parts), safeName(parts.name || title));
      } catch (error) {
        file.state = 'failed';
        // the browser can open it as usual, unless that would stop other downloads
        if (!signal.aborted) job.after = () => { if (!jobs.some(active)) location.assign(fallback); };
        throw error;
      }
    });
  }

  // picks: [{ type: 'file' | 'folder', id, title }] → one zip called `name`.zip, with folders as folders
  function downloadZip(picks, name, key) {
    startJob(key, `${safeName(name)}.zip`, async (job, signal) => {
      const left = [], folders = [], seen = new Set();
      const unique = path => {
        let candidate = path, n = 2;
        while (seen.has(candidate.toLowerCase())) candidate = path.replace(/(\.[^./]+)?$/, ` (${n++})$1`);
        seen.add(candidate.toLowerCase());
        return candidate;
      };
      const add = (id, title, folder) => job.files.push({ id, name: title, folder: folder.replace(/\/$/, '').replaceAll('/', ' › '), path: unique(folder + safeName(title)), state: 'waiting', got: 0, total: 0 });
      const walk = async (folder, path, depth) => {
        if (depth > 12) return;
        folders.push(path);
        for (const item of await elementsIn(folder, signal)) {
          if (item.isFolder) await walk(String(item.elementId), `${path}${safeName(item.title)}/`, depth + 1);
          else if (isFileItem(item)) add(String(item.elementId), item.title, path);
          else left.push(`${path}${item.title}  ${new URL(item.elementUrl, location.href).href}`);
          repaint();
        }
      };
      for (const pick of picks) {
        if (pick.type === 'folder') await walk(pick.id, `${unique(safeName(pick.title))}/`, 0);
        else add(pick.id, pick.title, '');
      }
      if (!job.files.length) throw forUser('Der er ingen filer at hente her.');
      job.state = 'loading';
      job.loading = Date.now();
      const entries = [];
      await Promise.all(job.files.map(async file => {
        try {
          entries.push({ path: file.path, parts: await fetchFile(file, signal) });
        } catch {
          file.state = 'failed';
          repaint();
        }
      }));
      signal.throwIfAborted();
      const failed = job.files.filter(file => file.state === 'failed');
      if (!entries.length) throw forUser('Filerne kunne ikke hentes.');
      job.state = 'packing';
      repaint();
      await new Promise(resolve => setTimeout(resolve, 50));   // so "Pakker" gets to show
      const notes = [];
      if (failed.length) notes.push('Kunne ikke hentes:', ...failed.map(file => file.path), '');
      if (left.length) notes.push('Ikke filer, så ikke med (åbn dem på itslearning):', ...left, '');
      if (notes.length) entries.push({ path: 'Ikke med.txt', parts: [new TextEncoder().encode(notes.join('\r\n'))] });
      for (const path of folders) entries.push({ path, parts: [] });   // so empty folders are there too
      entries.sort((a, b) => a.path.localeCompare(b.path, 'da'));
      save(jlZip(entries), job.title);
      if (failed.length) job.note = `${failed.length} fil${failed.length > 1 ? 'er' : ''} kom ikke med, se Ikke med.txt`;
    });
  }

  /* ---------- the downloads button by "Sorter efter", and the list it opens ---------- */
  const make = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    if (tag === 'button') el.type = 'button';
    return el;
  };
  const sheet = make('div', 'jl-downloads-sheet');
  sheet.popover = 'auto';   // closes on a click elsewhere and on Escape
  sheet.setAttribute('aria-label', 'Downloads');
  const sheetClear = make('button', 'jl-downloads-clear', 'Ryd færdige');
  const sheetHead = make('div', 'jl-downloads-head');
  sheetHead.append(make('strong', '', 'Downloads'), sheetClear);
  const sheetList = make('div', 'jl-downloads-list');
  sheet.append(sheetHead, sheetList);
  const opener = make('button', 'jl-downloads');
  const openerText = make('span');
  opener.append(make('i'), openerText);
  opener.popoverTargetElement = sheet;
  sheetClear.addEventListener('click', () => {
    for (const job of jobs.filter(item => !active(item))) dropJob(job);
    if (!jobs.length) sheet.hidePopover();
    repaint();
  });
  const placeSheet = () => {
    const at = opener.getBoundingClientRect();
    const width = Math.min(420, innerWidth - 24);
    const below = at.top < innerHeight / 2;
    Object.assign(sheet.style, {
      width: `${width}px`,
      left: `${Math.max(12, Math.min(at.right - width, innerWidth - width - 12))}px`,
      top: below ? `${Math.max(12, at.bottom + 8)}px` : 'auto',
      bottom: below ? 'auto' : `${Math.max(12, innerHeight - at.top + 8)}px`,
      maxHeight: `${Math.max(200, (below ? innerHeight - at.bottom : at.top) - 24)}px`,
    });
  };
  sheet.addEventListener('toggle', event => { if (event.newState === 'open') { paint(); placeSheet(); } });
  addEventListener('resize', () => { if (sheet.matches(':popover-open')) placeSheet(); });
  addEventListener('scroll', () => { if (sheet.matches(':popover-open')) placeSheet(); }, { passive: true, capture: true });

  const size = bytes => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1e3))} kB`);
  const duration = ms => {
    const seconds = Math.max(1, Math.round(ms / 1000));
    return seconds < 60 ? `${seconds} sek.` : `${Math.floor(seconds / 60)} min. ${seconds % 60} sek.`;
  };
  function statusOf(job) {
    const done = job.files.filter(file => file.state === 'done').length;
    const got = job.files.reduce((sum, file) => sum + file.got, 0);
    if (job.state === 'finding') return `Finder filerne … ${job.files.length || ''}`.trim();
    if (job.state === 'packing') return 'Pakker zip-filen …';
    if (job.state === 'cancelled') return 'Annulleret';
    if (job.state === 'failed') return job.note;
    if (job.state === 'done') return [`Hentet, ${size(got)} på ${duration(job.ended - job.started)}`, job.note].filter(Boolean).join('. ');
    const share = shareOf(job);
    const spent = Date.now() - (job.loading || job.started);
    return [job.files.length > 1 && `${done} af ${job.files.length} filer`, got && size(got), `${Math.round(share * 100)} %`,
      share > 0.05 && spent > 1500 && `ca. ${duration(spent * (1 - share) / share)} tilbage`].filter(Boolean).join(' · ');
  }
  const fileStatus = file => ({ waiting: 'Venter', finding: 'Finder …', done: 'Hentet', failed: 'Fejlede' })[file.state]
    || (file.total ? `${Math.round(file.got / file.total * 100)} % af ${size(file.total)}` : size(file.got));
  // each job and file keeps its own row, which is only updated, so a click or a scroll isn't lost to a redraw
  function viewOf(job) {
    if (job.view) return job.view;
    const root = make('section', 'jl-job');
    const top = make('div', 'jl-job-top');
    const stop = make('button', 'jl-job-stop');
    stop.title = 'Annuller';
    stop.setAttribute('aria-label', `Annuller ${job.title}`);
    stop.addEventListener('click', () => cancelJob(job));
    top.append(make('b', '', job.title), stop);
    const bar = make('div', 'jl-job-bar');
    const status = make('p');
    const files = make('ol');
    root.append(top, bar, status, files);
    sheetList.prepend(root);
    return (job.view = { root, bar, status, files, stop, rows: new Map() });
  }
  function paintJob(job) {
    const view = viewOf(job);
    view.root.dataset.state = job.state;
    view.bar.style.setProperty('--jl-share', shareOf(job));
    view.status.textContent = statusOf(job);
    view.stop.hidden = !active(job) || job.state === 'packing';
    for (const file of job.files) {
      let row = view.rows.get(file);
      if (!row) {
        row = { root: make('li'), note: make('span') };
        const text = make('div');
        text.append(make('b', '', file.name), make('small', '', file.folder || ''));
        row.root.append(text, row.note);
        view.files.append(row.root);
        view.rows.set(file, row);
      }
      row.root.dataset.state = file.state;
      row.note.textContent = job.state === 'cancelled' && file.state !== 'done' ? 'Annulleret' : fileStatus(file);
    }
  }
  function paintButton(button) {
    const job = jobOf(button.dataset.key);
    const recent = job?.ended && Date.now() - job.ended < 1600;
    const going = !!job && active(job);
    const measured = going && job.state !== 'finding' && shareOf(job) > 0;
    button.classList.toggle('jl-busy', going && !measured);
    button.classList.toggle('jl-progress', measured);
    button.classList.toggle('jl-done', !!recent && job.state === 'done');
    button.classList.toggle('jl-failed', !!recent && job.state === 'failed');
    button.style.setProperty('--jl-share', going ? shareOf(job) : 0);
    const label = going ? 'Annuller download' : button.dataset.label;
    if (button.title !== label) { button.title = label; button.setAttribute('aria-label', label); }
  }
  function paint() {
    for (const button of document.querySelectorAll('.jl-download')) paintButton(button);
    const going = jobs.filter(active);
    const share = going.length ? going.reduce((sum, job) => sum + shareOf(job), 0) / going.length : 1;
    opener.style.setProperty('--jl-share', share);
    opener.dataset.state = going.length ? 'busy' : jobs.at(-1)?.state === 'done' ? 'done' : 'ended';
    const text = going.length ? `Henter ${Math.round(share * 100)} %` : 'Downloads';
    if (openerText.textContent !== text) openerText.textContent = text;
    placeDownloads();
    if (sheet.matches(':popover-open')) for (const job of jobs) paintJob(job);
    sheetClear.hidden = !jobs.some(job => !active(job));
  }
  let painting = false;
  function repaint() {
    if (painting) return;
    painting = true;
    setTimeout(() => { painting = false; paint(); }, 100);   // a timer, as frames stop in a tab you've left
  }
  // beside "Sorter efter" where there's a list; in an empty folder, at the bottom of the window
  function placeDownloads() {
    if (!jobs.length) { opener.remove(); return; }
    if (!sheet.isConnected) document.body.append(sheet);
    const sort = [...document.querySelectorAll('#Resources button')].find(button => !opener.contains(button) && /^\s*Sorter efter/.test(button.textContent));
    const spot = sort?.closest('section') || sort;
    if (spot) {
      if (opener.nextElementSibling !== spot) spot.before(opener);
      opener.parentElement.classList.add('jl-downloads-row');
    } else if (opener.parentElement !== document.body) document.body.append(opener);
  }

  function makeDownloadButton(id, fallback, title, folder, where) {
    const button = make('button', 'jl-download');
    button.dataset.key = folder ? `folder:${folder}` : `file:${id}`;
    button.dataset.label = folder ? `Hent ${title} som zip` : `Hent ${title}`;
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const job = jobOf(button.dataset.key);
      if (job && active(job)) cancelJob(job);   // a second click stops it
      else if (folder) downloadZip([{ type: 'folder', id: folder, title }], title, button.dataset.key);
      else downloadFile(id, fallback, title, where || folderTitle());
    });
    paintButton(button);
    return button;
  }

  // Picking several: "Vælg" by the list's "Handlinger" puts a box on each file and folder, and "Hent" beside it fetches
  // them: one file as it is, anything more as one zip. A click anywhere on a row ticks it while picking. What you've
  // ticked survives the site redrawing, and a new folder starts with nothing ticked.
  const picking = { on: false, ids: new Set(), folder: location.search };
  const pickBar = document.createElement('div');
  pickBar.className = 'jl-pick-bar';
  const pickToggle = document.createElement('button');
  pickToggle.type = 'button';
  pickToggle.className = 'jl-pick-toggle';
  const pickAll = document.createElement('button');
  pickAll.type = 'button';
  pickAll.className = 'jl-pick-all';
  const pickGet = document.createElement('button');
  pickGet.type = 'button';
  pickGet.className = 'jl-pick-get';
  pickBar.append(pickAll, pickToggle, pickGet);
  const pickRows = () => [...document.querySelectorAll('#Resources .prom-table__body tr[id]')].filter(row => row.querySelector('.jl-download'));
  function paintPicking() {
    pickBar.classList.toggle('jl-picking', picking.on);
    pickToggle.textContent = picking.on ? 'Annuller' : 'Vælg';
    pickToggle.setAttribute('aria-pressed', picking.on);
    const rows = pickRows();
    const all = rows.length > 0 && rows.every(row => picking.ids.has(row.id));
    pickAll.textContent = all ? 'Fravælg alle' : 'Vælg alle';
    pickAll.hidden = !picking.on;
    pickGet.hidden = !picking.on;
    pickGet.disabled = !picking.ids.size;
    pickGet.textContent = picking.ids.size ? `Hent ${picking.ids.size}` : 'Hent';
    for (const row of rows) {
      row.classList.toggle('jl-pickable', picking.on);
      row.classList.toggle('jl-picked', picking.on && picking.ids.has(row.id));
      let box = row.querySelector('.jl-pick');
      if (!picking.on) { box?.remove(); continue; }
      if (!box) {
        box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'jl-pick';
        box.setAttribute('aria-label', `Vælg ${row.querySelector('a.prom-link')?.textContent.trim()}`);
        box.addEventListener('change', () => {
          if (box.checked) picking.ids.add(row.id); else picking.ids.delete(row.id);
          paintPicking();
        });
        row.querySelector('.prom-table-cell__data')?.prepend(box);
      }
      box.checked = picking.ids.has(row.id);
    }
  }
  const stopPicking = () => {
    picking.on = false;
    picking.ids.clear();
    paintPicking();
  };
  pickToggle.addEventListener('click', () => {
    if (picking.on) stopPicking();
    else { picking.on = true; paintPicking(); }
  });
  pickAll.addEventListener('click', () => {
    const rows = pickRows();
    const all = rows.every(row => picking.ids.has(row.id));
    for (const row of rows) if (all) picking.ids.delete(row.id); else picking.ids.add(row.id);
    paintPicking();
  });
  let picked = 0;
  pickGet.addEventListener('click', () => {
    const picks = pickRows().filter(row => picking.ids.has(row.id)).map(row => {
      const link = row.querySelector('a.prom-link');
      const folder = folderIdIn(link?.getAttribute('href'));
      return { type: folder ? 'folder' : 'file', id: folder || row.id, title: link?.textContent.trim() || 'fil', button: row.querySelector('.jl-download') };
    });
    if (!picks.length) return;
    if (picks.length === 1) {
      const job = jobOf(picks[0].button.dataset.key);
      if (!job || !active(job)) picks[0].button.click();   // a click on one under way would stop it
    } else downloadZip(picks, folderTitle(), `picks:${++picked}`);
    stopPicking();
  });
  // a click on a row ticks it, instead of opening it
  document.addEventListener('click', event => {
    if (!picking.on) return;
    const row = event.target.closest?.('#Resources .prom-table__body tr.jl-pickable');
    if (!row || event.target.closest('.jl-pick, .jl-download, .jl-fav-star, .prom-table-cell__button-dropdown')) return;
    event.preventDefault();
    event.stopPropagation();
    if (picking.ids.has(row.id)) picking.ids.delete(row.id); else picking.ids.add(row.id);
    paintPicking();
  }, true);

  // A download button on every file and folder in the list, furthest to the right. Files are rows whose icon is
  // itslearning's file tool; folders are rows with a folder link.
  function downloadRows() {
    if (picking.folder !== location.search) {
      picking.folder = location.search;
      if (picking.on || picking.ids.size) stopPicking();
    }
    for (const row of document.querySelectorAll('#Resources .prom-table__body tr[id]')) {
      if (row.querySelector('.jl-download')) continue;
      const link = row.querySelector('a.prom-link');
      const actions = row.querySelector('.prom-table-cell__button-dropdown');
      if (!link || !actions) continue;
      const folder = folderIdIn(link.getAttribute('href'));
      if (!folder && !/ExtensionId=5009\b/.test(row.querySelector('.prom-table-cell__icon')?.src || '')) continue;
      actions.after(makeDownloadButton(row.id, link.href, link.textContent.trim(), folder));
      actions.parentElement.classList.add('jl-actions');
    }
    // "Vælg" sits in the header beside "Handlinger", when there's something to pick
    const header = [...document.querySelectorAll('#Resources .prom-table__header-cell')].at(-1);
    const any = pickRows().length > 0;
    if (header && any && pickBar.parentElement !== header) {
      header.append(pickBar);
      header.classList.add('jl-pick-cell');
    } else if (!any && pickBar.isConnected) {
      pickBar.remove();
    }
    if (pickToggle.textContent === '' || pickRows().some(row => row.classList.contains('jl-pickable') !== picking.on)) paintPicking();
  }

  // "Nyligt tilføjet": the newest files in the whole room, from every folder, newest first. Finding them takes one request
  // per folder, so it only happens once you open it, a few at a time, and the answer is kept for ten minutes.
  function addRecent() {
    const folderIn = url => url?.match(/FolderID=(\d+)/)?.[1];
    const KEEP_MS = 10 * 60000, SHOWN = 25, MAX_FOLDERS = 300;
    const panel = document.createElement('details');
    panel.className = 'jl-recent';
    const summary = document.createElement('summary');
    summary.innerHTML = '<span class="jl-recent-title">Nyligt tilføjet</span><span class="jl-recent-note"></span>';
    const body = document.createElement('div');
    body.className = 'jl-recent-body';
    const list = document.createElement('ol');
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'jl-recent-more';
    more.textContent = 'Vis flere';
    more.hidden = true;
    const status = document.createElement('p');
    status.className = 'jl-recent-status';
    body.append(status, list, more);
    panel.append(summary, body);
    const note = summary.querySelector('.jl-recent-note');

    let home = null, files = null, shown = SHOWN, loading = null;
    const cacheKey = () => `jl-recent2:${home}`;
    // itslearning writes dates as 05-10-2026
    const iso = text => text?.replace(/^(\d{2})-(\d{2})-(\d{4})$/, '$3-$2-$1') ?? '';
    const day = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short' });
    const dayYear = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short', year: 'numeric' });
    const when = stamp => {
      const date = new Date(`${stamp}T00:00`);
      if (Number.isNaN(date.getTime())) return '';
      const days = Math.round((new Date().setHours(0, 0, 0, 0) - date.getTime()) / 864e5);
      if (days === 0) return 'I dag';
      if (days === 1) return 'I går';
      return (date.getFullYear() === new Date().getFullYear() ? day : dayYear).format(date);
    };
    const kind = title => (title.match(/\.([a-z0-9]{2,5})$/i)?.[1] || '').toLowerCase();

    function show() {
      note.textContent = files ? `${files.length} filer` : '';
      list.replaceChildren(...(files || []).slice(0, shown).map(file => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = file.url;
        link.title = file.title;
        const badge = document.createElement('span');
        badge.className = 'jl-recent-kind';
        badge.dataset.kind = kind(file.title) || 'fil';
        badge.textContent = (kind(file.title) || 'fil').slice(0, 4);
        const text = document.createElement('span');
        text.className = 'jl-recent-text';
        const name = document.createElement('b');
        name.textContent = file.title;
        const where = document.createElement('small');
        where.textContent = file.folder;
        text.append(name, where);
        const date = document.createElement('time');
        date.dateTime = file.date;
        date.textContent = when(file.date);
        link.append(badge, text, date);
        item.append(link);
        if (file.isFile) item.append(makeDownloadButton(file.id, file.url, file.title, undefined, file.folder));
        return item;
      }));
      more.hidden = !files || files.length <= shown;
    }

    async function crawl() {
      const queue = [{ id: home, name: 'Ressourcer' }];
      const seen = new Set([home]);
      const found = [];
      let active = 0, done = 0;
      const worker = async () => {
        while (queue.length || active) {
          if (!queue.length) { await new Promise(resolve => setTimeout(resolve, 40)); continue; }
          const folder = queue.shift();
          active++;
          try {
            for (let page = 0; page < 20; page++) {
              const response = await fetch(`/restapi/resources/folder/${folder.id}/elements/v1?pageIndex=${page}&pageSize=100&searchString=&sortBy=ModifiedDT:Descending`);
              if (!response.ok) break;
              const { elements = [] } = await response.json();
              for (const item of elements) {
                const id = String(item.elementId);
                if (item.isFolder) {
                  if (!seen.has(id) && seen.size < MAX_FOLDERS) { seen.add(id); queue.push({ id, name: item.title }); }
                } else {
                  found.push({ id: id, title: item.title, url: item.elementUrl, date: iso(item.publishedDate), folder: folder.name, isFile: /ExtensionId=5009\b/.test(item.iconUrl || '') });
                }
              }
              if (elements.length < 100) break;
            }
          } catch {}
          active--;
          done++;
          status.textContent = `Kigger i mapperne … ${done} af ${seen.size}`;
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      return found.sort((a, b) => b.date.localeCompare(a.date));   // ISO dates sort as text; ties keep the newest-changed order
    }

    async function load(fresh) {
      if (loading) return loading;
      if (!fresh) {
        try {
          const kept = JSON.parse(sessionStorage.getItem(cacheKey()));
          if (kept && Date.now() - kept.at < KEEP_MS) { files = kept.files; show(); return; }
        } catch {}
      }
      panel.classList.add('jl-recent-loading');
      status.textContent = 'Kigger i mapperne …';
      loading = crawl().then(found => {
        files = found;
        try { sessionStorage.setItem(cacheKey(), JSON.stringify({ at: Date.now(), files })); } catch {}
        status.textContent = files.length ? '' : 'Der er ingen filer i rummet endnu.';
        show();
      }).finally(() => {
        panel.classList.remove('jl-recent-loading');
        loading = null;
      });
      return loading;
    }

    more.addEventListener('click', () => { shown += SHOWN; show(); });
    panel.addEventListener('toggle', () => {
      try { localStorage.setItem('jl-recent-open', panel.open); } catch {}
      if (panel.open && home) load(false);
    });

    // above the folder's list; the site redraws its page, so this checks after each change
    const place = () => {
      placeDownloads();
      const table = document.querySelector('#Resources .prom-table');
      if (!table || !home) return;
      const spot = table.closest('.prom-table__container, .prom-table-wrapper') || table;
      if (panel.nextElementSibling !== spot) spot.before(panel);
      downloadRows();
    };
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; place(); });
    }).observe(root, { childList: true, subtree: true });

    whenReady(() => document.getElementById('resources-page'), link => {
      home = folderIn(link.href);
      if (!home) return;
      place();
      let open = false;
      try { open = localStorage.getItem('jl-recent-open') === 'true'; } catch {}
      if (open) panel.open = true;   // the toggle event loads it
    });
  }

  // The clearer view of a room: nothing under the title, Ressourcer and Planer as the front page's main cards, and the
  // rest under "Mere" in the title row. The layout is in theme.css. The site's scripts can redraw its bar after we've
  // added to it, so this checks on every change and puts back what went missing.
  function addRoomView() {
    const arrows = makeHistoryButtons();
    const toggle = readerSwitch('roomView', on => {
      if (on) root.dataset.jlRoom = '';
      else delete root.dataset.jlRoom;
    }, 'Overskuelig visning');

    const more = document.createElement('details');
    more.className = 'jl-room-more';
    const summary = document.createElement('summary');
    summary.textContent = 'Mere';
    const list = document.createElement('div');
    more.append(summary, list);
    document.addEventListener('pointerdown', event => { if (!more.contains(event.target)) more.open = false; });

    const shortcuts = document.createElement('nav');
    shortcuts.className = 'jl-room-shortcuts';

    const home = document.createElement('a');
    home.className = 'jl-room-home';
    home.title = 'Til rummets forside';
    home.setAttribute('aria-label', 'Til rummets forside');

    const place = () => {
      const resources = document.getElementById('resources');
      const title = document.querySelector('.prom-secondary-menu__title');
      if (!resources || !title) return;
      if (arrows.parentElement !== title) title.prepend(arrows);
      if (toggle.parentElement !== title) title.append(toggle);

      if (more.parentElement !== title) {
        const sources = document.querySelectorAll('.prom-secondary-navigation :is(#dashboard, #planner, #resources, #status, #participants, .prom-navigation_submenu a, #settings)');
        const links = [...new Map([...sources].map(source => [source.href, source])).values()];
        list.replaceChildren(...links.map(source => {
          const link = document.createElement('a');
          link.href = source.href;
          link.textContent = source.textContent.trim();
          return link;
        }));
        toggle.before(more);
      }

      // the room's name is its home button, now the tabs are gone: a real link, so Ctrl+click and the like work
      const name = title.querySelector('.prom-secondary-menu__text');
      const dashboard = document.getElementById('dashboard');
      if (name && dashboard && home.parentElement !== name) {
        home.href = dashboard.href;
        name.append(home);
      }

      const layout = document.querySelector('.il-widgetslayout');
      if (layout && dashboard?.classList.contains('prom-navigation__item--selected') && shortcuts.nextElementSibling !== layout) {
        shortcuts.replaceChildren(...[[resources, 'Ressourcer', 'Filer fra dine undervisere', 'jl-go-files'], [document.getElementById('planner'), 'Planer', 'Forløb og undervisning', 'jl-go-plans']].filter(([source]) => source).map(([source, text, note, cls]) => {
          const link = document.createElement('a');
          link.href = source.href;
          link.className = cls;
          const strong = document.createElement('strong');
          strong.textContent = text;
          const small = document.createElement('small');
          small.textContent = note;
          link.append(strong, small);
          return link;
        }));
        layout.before(shortcuts);
      }
    };
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; place(); });
    }).observe(root, { childList: true, subtree: true });
    place();
  }

  // The top search closes on a click elsewhere, including in a frame like the PowerPoint or PDF reader. A click there
  // never reaches this page, so that shows up as this window losing focus to the frame.
  function closeSearchOnLeave() {
    const close = () => {
      const search = document.querySelector('.prom-global-search:has(.prom-global-search__popup-container)');
      const input = search?.querySelector('input');
      if (!input) return;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      input.blur();
    };
    document.addEventListener('pointerdown', event => {
      if (!event.target.closest?.('.prom-global-search')) close();
    }, true);
    addEventListener('blur', () => setTimeout(() => {
      if (document.activeElement?.tagName === 'IFRAME') close();
    }));
  }

  if (window === top && !reader && location.hostname.endsWith('.itslearning.com')) {
    document.addEventListener('DOMContentLoaded', () => {
      closeSearchOnLeave();
      whenReady(() => document.getElementById('resources'), addRoomView);
      if (location.pathname.startsWith('/Resources')) {
        sortNewestFirst();
        addFolderTree();
        addRecent();
      }
    });
  }

  // The light/dark switch in the top bar. The menu is rendered by the site's own script, so wait for it.
  function addSwitch(menu) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'jl-switch';
    button.setAttribute('role', 'switch');
    button.setAttribute('aria-label', 'Light mode');
    button.title = 'Light / dark';
    button.append(document.createElement('i'));
    const sync = () => button.setAttribute('aria-checked', root.dataset.jl === 'light');
    sync();
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-jl'] });
    button.addEventListener('click', () => chrome.storage.sync.set({ theme: root.dataset.jl === 'light' ? 'dark' : 'light' }));
    menu.before(button);
  }
  if (window === top) {
    const place = () => {
      const menu = document.querySelector('.personal');
      if (menu) { waiting.disconnect(); addSwitch(menu); }
    };
    const waiting = new MutationObserver(place);
    waiting.observe(root, { childList: true, subtree: true });
    addEventListener('load', () => setTimeout(() => waiting.disconnect(), 5000));
  }

  // Most of a page's wait is the server building it, about a second. So a link is fetched as soon as the pointer
  // touches it, and rendered unseen once it rests there, which makes the click instant when the browser allows it.
  // Listed pages only: nothing that marks an element as read or signs out.
  if (window === top) {
    document.addEventListener('DOMContentLoaded', () => {
      if (!HTMLScriptElement.supports?.('speculationrules')) return;
      const where = {
        and: [
          { or: ['/CourseCards', '/AllCourses', '/Dashboard/*', '/Course/Course.aspx*', '/main.aspx\\?CourseID=*',
            '/main.aspx\\?TextURL=Calendar*', '/main.aspx\\?TextURL=Project*', '/ContentArea/ContentArea.aspx*', '/Resources*',
            '/CourseParticipantsV2*', '/StatusAndFollowUpMenu*', '/Courses/*/about', '/plans/courses/*'].map(href_matches => ({ href_matches })) },
          { not: { href_matches: '/plans/courses/*/element/*' } },
        ],
      };
      const rules = document.createElement('script');
      rules.type = 'speculationrules';
      rules.textContent = JSON.stringify({
        prefetch: [{ eagerness: 'eager', where }],
        prerender: [{ eagerness: 'moderate', where }],
      });
      document.head.append(rules);
    });
    document.addEventListener('prerenderingchange', () => { root.dataset.jlArrived = ''; });
  }

  // A click answers at once: the link breathes, the nav pill hops to it, and a bar runs along the top.
  let clicked = null;
  const settle = () => {
    delete root.dataset.jlLoading;
    clicked?.classList.remove('jl-pending');
    clicked = null;
  };
  document.addEventListener('click', event => { clicked = event.target.closest?.('a[href]') ?? null; }, true);
  window.navigation?.addEventListener('navigate', event => {
    if (event.destination.sameDocument || event.downloadRequest !== null) return;
    if (root.dataset.jl) root.dataset.jlLoading = '';
    clicked?.classList.add('jl-pending');
    setTimeout(settle, 15000);   // a link that didn't lead anywhere
  });
  addEventListener('pageshow', settle);   // back to a page kept in memory

  // A stylesheet the build hadn't seen (a new itslearning app, say) gets converted once, here, and cached.
  // transform.mjs only loads when that happens, so ordinary pages pay for one list lookup.
  const sheetName = href => {
    const url = new URL(href);
    if (!url.hostname.endsWith('.itslearning.com')) return null;
    const path = url.pathname.replace(/^\/v[\d.]+\//, '').replace(/^\//, '');
    return url.hostname === 'cdn.itslearning.com' ? path : url.hostname + url.pathname;
  };
  async function adoptNewSheets() {
    if (root.dataset.jl !== 'dark') return;
    const fresh = [...document.querySelectorAll('link[rel="stylesheet"]')]
      .map(link => [link.href, sheetName(link.href)])
      .filter(([, name]) => name && !JL_KNOWN.has(name));
    if (!fresh.length) return;
    const cached = await chrome.storage.local.get(fresh.map(([, name]) => `sheet:${name}`));
    let css = '';
    for (const [href, name] of fresh) {
      let rules = cached[`sheet:${name}`];
      if (rules === undefined) {
        try {
          const { transform } = await import(chrome.runtime.getURL('transform.mjs'));
          const res = await fetch(href);
          if (!res.ok) continue;
          rules = transform(await res.text()).join('\n');
          chrome.storage.local.set({ [`sheet:${name}`]: rules });
        } catch { continue; }   // a host that won't share its sheet; the check below covers it
      }
      css += rules;
    }
    if (!css) return;
    const style = document.createElement('style');
    style.textContent = `html[data-jl="dark"]{${css}}`;
    root.appendChild(style);
  }

  // Some tools (the quiz player, say) paint a white page from styles this can't reach, and our light text then
  // vanishes on it. A frame that's still white in the middle goes back to the site's own colours: plain, but readable.
  function keepFrameReadable() {
    if (window === top || reader || root.dataset.jl !== 'dark') return;
    for (const el of document.elementsFromPoint(innerWidth / 2, innerHeight / 2)) {
      const [r, g, b, a = 1] = getComputedStyle(el).backgroundColor.match(/[\d.]+/g).map(Number);
      if (a < 0.9) continue;
      if (Math.min(r, g, b) > 200 && el.offsetWidth * el.offsetHeight > innerWidth * innerHeight * 0.25) {
        theme = 'off';   // for this frame only: not remembered
        apply();
      }
      return;
    }
  }

  document.addEventListener('DOMContentLoaded', () => adoptNewSheets().catch(() => {}));
  addEventListener('load', () => {
    setTimeout(keepFrameReadable, 300);
    setTimeout(keepFrameReadable, 2000);   // for tools that render after loading
  });
})();
