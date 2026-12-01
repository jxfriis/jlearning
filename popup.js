const buttons = [...document.querySelectorAll('.seg button')];
const rows = [...document.querySelectorAll('.row')];
const pill = document.querySelector('.pill');

function show(theme) {
  buttons.forEach((b, i) => {
    const on = b.dataset.v === theme;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', on);
    if (on) pill.style.translate = `${i * 100}% 0`;
  });
}

const OFF_UNLESS_CHOSEN = ['scheduleOn'];
const field = document.getElementById('schedule-url');
const note = document.getElementById('schedule-note');
chrome.storage.sync.get(['theme', 'roomView', 'readerPdf', 'readerPpt', 'readerVideo', 'scheduleOn', 'scheduleUrl'], saved => {
  show(saved.theme || 'dark');
  for (const row of rows) row.setAttribute('aria-checked', saved[row.dataset.key] ?? !OFF_UNLESS_CHOSEN.includes(row.dataset.key));
  field.value = saved.scheduleUrl || '';
});
// the TimeEdit link is kept as soon as it looks right, and turns the timetable on
field.addEventListener('input', () => {
  const url = field.value.trim();
  if (!url) { chrome.storage.sync.set({ scheduleUrl: '' }); note.textContent = 'Replaces "Seneste ændringer". In TimeEdit: Subscribe, then copy the link.'; return; }
  if (!/^https:\/\/[^/]+\/.+\.ics(\?.*)?$/i.test(url)) { note.textContent = 'The link starts with https:// and ends in .ics'; return; }
  chrome.storage.sync.set({ scheduleUrl: url, scheduleOn: true });
  document.querySelector('[data-key="scheduleOn"]').setAttribute('aria-checked', true);
  note.textContent = 'Saved. Open a room to see today.';
});
for (const b of buttons) {
  b.addEventListener('click', () => {
    show(b.dataset.v);
    chrome.storage.sync.set({ theme: b.dataset.v });
  });
}
for (const row of rows) {
  row.addEventListener('click', () => {
    const on = row.getAttribute('aria-checked') !== 'true';
    row.setAttribute('aria-checked', on);
    chrome.storage.sync.set({ [row.dataset.key]: on });
  });
}
