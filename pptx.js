// The text of a PowerPoint (.pptx) file, slide by slide, so content.js can search it. A .pptx is a zip of XML files:
// presentation.xml lists the slides in order, each slide's XML holds its text, and its notes sit in a file of their own.
// Read with the browser's own inflate (DecompressionStream). Shared through the extension's own world, like zip.js.
(() => {
  const u16 = (b, at) => b[at] | b[at + 1] << 8;
  const u32 = (b, at) => (b[at] | b[at + 1] << 8 | b[at + 2] << 16 | b[at + 3] << 24) >>> 0;

  // name → () => Promise<text>, from the zip's table of contents at its end
  function entries(bytes) {
    let end = -1;
    for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65557); at--) {
      if (u32(bytes, at) === 0x06054b50) { end = at; break; }
    }
    if (end < 0) throw new Error('not a zip');
    const files = new Map();
    let at = u32(bytes, end + 16);
    for (let n = u16(bytes, end + 10); n > 0 && u32(bytes, at) === 0x02014b50; n--) {
      const method = u16(bytes, at + 10), size = u32(bytes, at + 20);
      const nameLength = u16(bytes, at + 28), extra = u16(bytes, at + 30), comment = u16(bytes, at + 32);
      const local = u32(bytes, at + 42);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      files.set(name, async () => {
        const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
        const data = bytes.subarray(start, start + size);
        if (method === 0) return new TextDecoder().decode(data);
        if (method !== 8) throw new Error('unknown compression');
        return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      });
      at += 46 + nameLength + extra + comment;
    }
    return files;
  }

  const decode = text => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, named) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec)
      : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[named.toLowerCase()]);
  const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, key, value]) => [key, decode(value)]));
  // one line per paragraph, empty ones left out
  const paragraphs = xml => xml.split(/<\/a:p>/).map(part =>
    [...part.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>|<a:br\b/g)].map(([, text]) => (text === undefined ? ' ' : decode(text))).join('').replace(/\s+/g, ' ').trim()
  ).filter(Boolean);
  const shapes = xml => xml.match(/<p:sp\b[\s\S]*?<\/p:sp>/g) || [];
  const placeholder = shape => shape.match(/<p:ph\b[^>]*?\btype="(\w+)"/)?.[1];
  const relations = xml => [...(xml || '').matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => attrs(tag));
  // a relation's target, from the folder of the file that points to it
  const resolve = (from, target) => {
    if (target.startsWith('/')) return target.slice(1);
    const path = from.split('/').slice(0, -1);
    for (const step of target.split('/')) {
      if (step === '..') path.pop();
      else if (step !== '.') path.push(step);
    }
    return path.join('/');
  };
  const relsOf = path => path.replace(/([^/]+)$/, '_rels/$1.rels');

  // bytes of a .pptx → [{ title, text, notes, hidden }] in the order shown
  globalThis.jlPptxText = async bytes => {
    const files = entries(bytes);
    const read = async path => (files.has(path) ? files.get(path)() : null);
    const presentation = await read('ppt/presentation.xml');
    if (!presentation) throw new Error('not a presentation');
    const links = relations(await read(relsOf('ppt/presentation.xml')));
    const order = [...presentation.matchAll(/<p:sldId\b[^>]*>/g)].map(([tag]) => {
      const id = Object.entries(attrs(tag)).find(([key]) => key.endsWith(':id'))?.[1];
      const target = links.find(link => link.Id === id)?.Target;
      return target && resolve('ppt/presentation.xml', target);
    }).filter(Boolean);
    return Promise.all(order.map(async path => {
      // the slide's number and date are on every slide, so they'd only get in the way
      const xml = (await read(path) || '').replace(/<p:sp\b[\s\S]*?<\/p:sp>/g, shape => (/^(sldNum|dt)$/.test(placeholder(shape)) ? '' : shape));
      const title = shapes(xml).find(shape => /^(title|ctrTitle)$/.test(placeholder(shape)));
      const notesLink = relations(await read(relsOf(path))).find(link => /\/notesSlide$/.test(link.Type || ''));
      const notesXml = notesLink ? await read(resolve(path, notesLink.Target)) : null;
      return {
        title: title ? paragraphs(title).join(' ') : '',
        text: paragraphs(xml).join('\n'),
        notes: notesXml ? shapes(notesXml).filter(shape => placeholder(shape) === 'body').flatMap(paragraphs).join('\n') : '',
        hidden: /<p:sld\b[^>]*\bshow="(0|false)"/.test(xml),
      };
    }));
  };
})();
