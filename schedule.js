// Today's timetable from TimeEdit, in place of a room's "Seneste ændringer" if you choose so. TimeEdit gives each student
// a private calendar address (.ics); you paste it once, in the popup or on the block itself. It's kept in your browser's
// synced settings and only ever fetched from here. TimeEdit allows pages to read it, so no extra permission is needed.
(() => {
  if (window !== top || !location.hostname.endsWith('.itslearning.com')) return;
  const root = document.documentElement;
  const KEEP_MS = 20 * 60000;   // TimeEdit itself says its calendar changes at most every 20 minutes
  const HOUR = 64;               // pixels per hour on the timeline
  const GUTTER = 44;             // the hours' column
  let settings = { scheduleOn: false, scheduleUrl: '' };
  let events = null, shownDay = startOfDay(new Date()), widget = null, panel = null, ticker = null;

  function startOfDay(date) { const day = new Date(date); day.setHours(0, 0, 0, 0); return day; }
  const sameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();
  const clock = date => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const length = (from, to) => {
    const minutes = Math.round((to - from) / 60000), hours = Math.floor(minutes / 60), rest = minutes % 60;
    return [hours && `${hours} t`, rest && `${rest} min`].filter(Boolean).join(' ');
  };
  const validUrl = url => /^https:\/\/[^/]+\/.+\.ics(\?.*)?$/i.test(url.trim());

  /* ---------- reading the calendar ---------- */
  function parse(text) {
    const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);   // folded lines join up
    const found = [];
    let event = null;
    const unescape = value => value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
    const when = (key, value) => {
      const date = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/);
      if (!date) return null;
      const [, y, mo, d, h = '00', mi = '00', s = '00', utc] = date;
      return utc ? new Date(Date.UTC(+y, mo - 1, +d, +h, +mi, +s)) : new Date(+y, mo - 1, +d, +h, +mi, +s);
    };
    for (const line of lines) {
      if (line === 'BEGIN:VEVENT') { event = {}; continue; }
      if (line === 'END:VEVENT') { if (event?.start) found.push(event); event = null; continue; }
      if (!event) continue;
      const colon = line.indexOf(':');
      if (colon < 0) continue;
      const head = line.slice(0, colon), value = line.slice(colon + 1);
      const key = head.split(';')[0];
      if (key === 'DTSTART') { event.start = when(head, value); event.allDay = /VALUE=DATE/.test(head); }
      else if (key === 'DTEND') event.end = when(head, value);
      else if (key === 'SUMMARY') event.summary = unescape(value);
      else if (key === 'LOCATION') event.location = unescape(value);
      else if (key === 'UID') event.id = value;
    }
    // TimeEdit writes "Fag: X, Underviser: Y. Initialer: Z, Hold: ..., Undervisningstype: ..."
    for (const item of found) {
      const fields = {};
      for (const part of (item.summary || '').split(/,\s(?=[A-ZÆØÅa-zæøå ]+:)/)) {
        const at = part.indexOf(':');
        if (at > 0) fields[part.slice(0, at).trim()] = part.slice(at + 1).trim();
      }
      item.title = fields.Fag || fields.Aktivitet || fields.Note || (item.summary || 'Uden titel').split(',')[0];
      item.kind = fields.Undervisningstype || '';
      item.teacher = (fields.Underviser || '').split('. Initialer')[0];
      item.room = (item.location || '').replace(/^Lokale:\s*/i, '');
      item.end ||= new Date(item.start.getTime() + (item.allDay ? 864e5 : 36e5));
    }
    return found.sort((a, b) => a.start - b.start);
  }

  async function load(fresh) {
    const url = settings.scheduleUrl.trim();
    if (!validUrl(url)) return null;
    if (!fresh) {
      const { scheduleCache } = await chrome.storage.local.get('scheduleCache');
      if (scheduleCache?.url === url && Date.now() - scheduleCache.at < KEEP_MS) return parse(scheduleCache.text);
    }
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const text = await response.text();
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');
    chrome.storage.local.set({ scheduleCache: { url, at: Date.now(), text } });
    return parse(text);
  }

  /* ---------- drawing it ---------- */
  const element = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const button = (className, text, label, onClick) => {
    const el = element('button', className, text);
    el.type = 'button';
    if (label) { el.title = label; el.setAttribute('aria-label', label); }
    el.addEventListener('click', onClick);
    return el;
  };

  function header() {
    const head = element('div', 'jl-today-head');
    const title = element('div', 'jl-today-title');
    const today = sameDay(shownDay, new Date());
    const tomorrow = sameDay(shownDay, new Date(Date.now() + 864e5));
    const yesterday = sameDay(shownDay, new Date(Date.now() - 864e5));
    title.append(
      element('strong', '', today ? 'I dag' : tomorrow ? 'I morgen' : yesterday ? 'I går' : shownDay.toLocaleDateString('da-DK', { weekday: 'long' }).replace(/^./, c => c.toUpperCase())),
      element('small', '', shownDay.toLocaleDateString('da-DK', { weekday: today || tomorrow || yesterday ? 'long' : undefined, day: 'numeric', month: 'long' })),
    );
    const move = by => () => { shownDay = startOfDay(new Date(shownDay.getTime() + by * 864e5 + 3 * 36e5)); draw(); };
    const nav = element('div', 'jl-today-nav');
    nav.append(button('jl-today-step jl-today-back', '', 'Dagen før', move(-1)));
    if (!today) nav.append(button('jl-today-now', 'I dag', 'Tilbage til i dag', () => { shownDay = startOfDay(new Date()); draw(); }));
    nav.append(button('jl-today-step jl-today-next', '', 'Dagen efter', move(1)));
    head.append(title, nav);
    return head;
  }

  function setup(message) {
    const box = element('form', 'jl-today-setup');
    const text = element('p', '', message || 'Sæt dit skema fra TimeEdit ind her. I TimeEdit: find dit skema, vælg "Abonner", og kopier linket, der slutter på .ics.');
    const field = element('input');
    field.type = 'url';
    field.placeholder = 'https://cloud.timeedit.net/…/….ics';
    field.value = settings.scheduleUrl;
    field.required = true;
    const save = element('button', 'jl-today-save', 'Vis skema');
    save.type = 'submit';
    box.append(text, field, save);
    box.addEventListener('submit', event => {
      event.preventDefault();
      if (!validUrl(field.value)) { field.setCustomValidity('Linket skal starte med https:// og slutte på .ics'); field.reportValidity(); return; }
      field.setCustomValidity('');
      chrome.storage.sync.set({ scheduleUrl: field.value.trim(), scheduleOn: true });
    });
    field.addEventListener('input', () => field.setCustomValidity(''));
    return box;
  }

  function timeline(list) {
    const now = new Date();
    const timed = list.filter(item => !item.allDay);
    const first = Math.min(8, ...timed.map(item => item.start.getHours()));
    const last = Math.max(16, ...timed.map(item => item.end.getHours() + (item.end.getMinutes() ? 1 : 0)));
    const grid = element('div', 'jl-today-grid');
    grid.style.height = `${(last - first) * HOUR}px`;
    for (let hour = first; hour <= last; hour++) {
      const mark = element('div', 'jl-today-hour');
      mark.append(element('span', '', `${String(hour).padStart(2, '0')}:00`));
      mark.style.top = `${(hour - first) * HOUR}px`;
      grid.append(mark);
    }
    const minutes = date => (date.getHours() - first) * 60 + date.getMinutes();
    // lessons at the same time share the width
    const lanes = [];
    for (const item of timed) {
      let lane = lanes.findIndex(end => end <= item.start);
      if (lane < 0) { lane = lanes.length; lanes.push(item.end); } else lanes[lane] = item.end;
      item.lane = lane;
    }
    for (const item of timed) {
      const together = timed.filter(other => other.start < item.end && item.start < other.end);
      const width = Math.max(...together.map(other => other.lane)) + 1;
      const card = element('div', 'jl-today-event');
      card.style.top = `${minutes(item.start) / 60 * HOUR + 2}px`;
      card.style.height = `${Math.max(30, (item.end - item.start) / 36e5 * HOUR - 5)}px`;
      card.style.left = `calc(${GUTTER}px + (100% - ${GUTTER}px) * ${item.lane / width})`;
      card.style.width = `calc((100% - ${GUTTER}px) / ${width} - 4px)`;
      if (item.end <= now) card.classList.add('jl-past');
      else if (item.start <= now) card.classList.add('jl-now');
      card.title = [item.title, item.teacher, `${clock(item.start)} – ${clock(item.end)}`, item.room, item.kind].filter(Boolean).join('\n');
      const when = element('span', 'jl-today-when');
      when.append(element('time', '', `${clock(item.start)} – ${clock(item.end)}`), element('small', '', length(item.start, item.end)));
      const top = element('div', 'jl-today-top-row');
      top.append(element('b', '', item.title));
      if (item.kind && item.kind !== 'Undervisning') top.append(element('span', 'jl-today-kind', item.kind));
      card.append(top);
      if (item.teacher) card.append(element('span', 'jl-today-teacher', item.teacher));
      const foot = element('div', 'jl-today-meta');
      foot.append(when);
      if (item.room) foot.append(element('span', 'jl-today-room', item.room));
      card.append(foot);
      grid.append(card);
    }
    if (sameDay(shownDay, now)) {
      const line = element('div', 'jl-today-line');
      line.append(element('span', '', clock(now)));
      const place = () => {
        const at = new Date();
        line.style.top = `${Math.min(Math.max(minutes(at), 0), (last - first) * 60) / 60 * HOUR}px`;
        line.firstChild.textContent = clock(at);
        line.hidden = minutes(at) < 0 || minutes(at) > (last - first) * 60;
      };
      place();
      grid.append(line);
      clearInterval(ticker);
      ticker = setInterval(() => {
        if (!line.isConnected) { clearInterval(ticker); return; }
        place();
        const at = new Date();
        timed.forEach((item, i) => {
          const card = grid.querySelectorAll('.jl-today-event')[i];
          card?.classList.toggle('jl-past', item.end <= at);
          card?.classList.toggle('jl-now', item.start <= at && at < item.end);
        });
      }, 30000);
    }
    return grid;
  }

  function draw(message) {
    if (!panel) return;
    const body = [];
    if (!validUrl(settings.scheduleUrl)) body.push(setup());
    else if (message) body.push(element('p', 'jl-today-note', message));
    else if (!events) body.push(element('p', 'jl-today-note jl-today-loading', 'Henter dit skema …'));
    else {
      const day = events.filter(item => item.start < new Date(shownDay.getTime() + 864e5) && item.end > shownDay);
      const allDay = day.filter(item => item.allDay);
      if (allDay.length) {
        const chips = element('div', 'jl-today-chips');
        for (const item of allDay) chips.append(element('span', '', item.title));
        body.push(chips);
      }
      if (day.some(item => !item.allDay)) body.push(timeline(day));
      else {
        const next = events.find(item => !item.allDay && item.start > new Date(shownDay.getTime() + 864e5));
        const empty = element('div', 'jl-today-empty');
        empty.append(element('strong', '', 'Ingen undervisning'));
        if (next) {
          const go = button('jl-today-jump', `Næste: ${next.start.toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'short' })} kl. ${clock(next.start)}`, 'Gå til den dag', () => { shownDay = startOfDay(next.start); draw(); });
          empty.append(go);
        }
        body.push(empty);
      }
    }
    const foot = element('div', 'jl-today-foot');
    foot.append(button('jl-today-switch', 'Vis seneste ændringer', 'Vis rummets seneste ændringer i stedet', () => chrome.storage.sync.set({ scheduleOn: false })));
    panel.replaceChildren(header(), ...body, foot);
  }

  /* ---------- where it goes ---------- */
  // the room's own block gets a button to show the timetable instead
  function offerSwitch(block) {
    if (block.querySelector('.jl-today-offer')) return;
    const heading = block.querySelector('.il-widget-top h2, h2');
    if (!heading) return;
    heading.parentElement.classList.add('jl-today-offer-row');
    heading.after(button('jl-today-offer', 'Vis skema', 'Vis dagens skema fra TimeEdit i stedet', () => chrome.storage.sync.set({ scheduleOn: true })));
  }
  function place() {
    const block = document.querySelector('li.il-widget.itsl-cb-notifications');
    if (!block) return;
    widget = block;
    offerSwitch(block);
    const on = settings.scheduleOn && root.dataset.jl !== undefined;
    block.classList.toggle('jl-today-on', on);
    if (!on) { panel?.heading.remove(); panel?.remove(); panel = null; return; }
    if (!panel) {
      panel = element('section', 'jl-today');
      panel.setAttribute('aria-label', 'Dagens skema');
      panel.heading = element('div', 'jl-today-heading');
      panel.heading.append(element('h2', '', 'Skema'));
      block.append(panel.heading, panel);
      draw();
      refresh(false);
    } else if (!panel.isConnected) block.append(panel.heading, panel);
  }
  async function refresh(fresh) {
    if (!validUrl(settings.scheduleUrl)) { draw(); return; }
    try {
      events = await load(fresh);
      draw();
    } catch {
      events = null;
      draw('Skemaet kunne ikke hentes fra TimeEdit lige nu. Tjek linket i jlearning-menuen.');
    }
  }

  chrome.storage.sync.get(['scheduleOn', 'scheduleUrl'], saved => {
    settings = { scheduleOn: saved.scheduleOn ?? false, scheduleUrl: saved.scheduleUrl || '' };
    let queued = false;
    const watch = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; place(); });
    });
    const begin = () => { watch.observe(document.body, { childList: true, subtree: true }); place(); };
    if (document.body) begin(); else addEventListener('DOMContentLoaded', begin);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !(changes.scheduleOn || changes.scheduleUrl)) return;
    const urlChanged = changes.scheduleUrl && changes.scheduleUrl.newValue !== settings.scheduleUrl;
    if (changes.scheduleOn) settings.scheduleOn = changes.scheduleOn.newValue;
    if (changes.scheduleUrl) settings.scheduleUrl = changes.scheduleUrl.newValue || '';
    if (urlChanged) events = null;
    place();
    if (panel && urlChanged) refresh(true);
  });
  // a page left open picks up changes to the timetable
  setInterval(() => { if (panel?.isConnected && document.visibilityState === 'visible') refresh(false); }, KEEP_MS);
})();
