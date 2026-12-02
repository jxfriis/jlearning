// Fetches a file's contents for the page, to pack folders into a zip. itslearning sends its files from another of its sites
// (filerepository.itslearning.com), which a page isn't allowed to read; the extension is, for itslearning only. Only
// itslearning's own download addresses are fetched, and the contents go back in pieces, as messages carry text.
const ALLOWED = /^https:\/\/resource\.itslearning\.com\/Proxy\/DownloadRedirect\.ashx\?/;
const PIECE = 1 << 20;   // 1 MB per message

const toBase64 = bytes => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(at, at + 0x8000));
  return btoa(text);
};

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'jl-file') return;
  const stop = new AbortController();
  port.onDisconnect.addListener(() => stop.abort());   // cancelled, or the page was left
  port.onMessage.addListener(async ({ url }) => {
    try {
      if (!ALLOWED.test(url)) throw new Error('not an itslearning download');
      const response = await fetch(url, { credentials: 'include', signal: stop.signal });
      if (!response.ok) throw new Error(`status ${response.status}`);
      // the file's own name, which may carry an extension its title in itslearning lacks
      const disposition = response.headers.get('content-disposition') || '';
      let name = disposition.match(/filename="?([^";]+)/i)?.[1] || '';
      try { name = decodeURIComponent(disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1] || '') || name; } catch {}
      port.postMessage({ total: Number(response.headers.get('content-length')) || 0, name });
      const reader = response.body.getReader();
      let held = new Uint8Array(0);
      const send = bytes => port.postMessage({ piece: toBase64(bytes) });
      for (;;) {
        const { done, value } = await reader.read();
        if (value) {
          const joined = new Uint8Array(held.length + value.length);
          joined.set(held);
          joined.set(value, held.length);
          held = joined;
          while (held.length >= PIECE) { send(held.subarray(0, PIECE)); held = held.slice(PIECE); }
        }
        if (done) break;
      }
      if (held.length) send(held);
      port.postMessage({ done: true });
    } catch (error) {
      if (!stop.signal.aborted) port.postMessage({ error: String(error?.message || error) });
    }
  });
});
