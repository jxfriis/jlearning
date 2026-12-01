// A plain zip file: everything stored as it is (course files are mostly PDFs and Office files, which are compressed already),
// with UTF-8 names so æ, ø and å survive. content.js uses it to pack folders. Shared through the extension's own world.
(() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  const crc32 = parts => {
    let crc = 0xFFFFFFFF;
    for (const part of parts) for (let i = 0; i < part.length; i++) crc = table[(crc ^ part[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  };
  const dosTime = date => ({
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  });

  // entries: [{ path: 'Mappe/fil.pdf', parts: [Uint8Array, ...] }] → Blob; a path ending in / with no parts is a folder
  globalThis.jlZip = entries => {
    const encoder = new TextEncoder();
    const { time, day } = dosTime(new Date());
    const out = [], central = [];
    let offset = 0;
    for (const entry of entries) {
      const name = encoder.encode(entry.path);
      const size = entry.parts.reduce((sum, part) => sum + part.length, 0);
      const crc = crc32(entry.parts);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);   // names in UTF-8
      local.setUint16(8, 0, true);        // stored
      local.setUint16(10, time, true);
      local.setUint16(12, day, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, size, true);
      local.setUint32(22, size, true);
      local.setUint16(26, name.length, true);
      out.push(local, name, ...entry.parts);
      const record = new DataView(new ArrayBuffer(46));
      record.setUint32(0, 0x02014b50, true);
      record.setUint16(4, 20, true);
      record.setUint16(6, 20, true);
      record.setUint16(8, 0x0800, true);
      record.setUint16(10, 0, true);
      record.setUint16(12, time, true);
      record.setUint16(14, day, true);
      record.setUint32(16, crc, true);
      record.setUint32(20, size, true);
      record.setUint32(24, size, true);
      record.setUint16(28, name.length, true);
      if (entry.path.endsWith('/')) record.setUint32(38, 0x10, true);   // a folder
      record.setUint32(42, offset, true);
      central.push(record, name);
      offset += 30 + name.length + size;
    }
    const centralSize = central.reduce((sum, part) => sum + part.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...out, ...central, end], { type: 'application/zip' });
  };
})();
