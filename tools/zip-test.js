// Checks zip.js: builds a zip with Danish names, a folder and several pieces per file, and writes it for an unzip tool to
// check. Run from the project folder: node tools/zip-test.js <out.zip>
const fs = require('fs'), path = require('path'), vm = require('vm');
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'zip.js'), 'utf8'));
const text = s => new TextEncoder().encode(s);
const big = new Uint8Array(3_000_000).map((_, i) => i % 251);
const blob = globalThis.jlZip([
  { path: 'Opgave 5/Bilag æøå.txt', parts: [text('Hej '), text('verden ÆØÅ')] },
  { path: 'Opgave 5/Grupper/stor.bin', parts: [big.subarray(0, 1_000_000), big.subarray(1_000_000)] },
  { path: 'Ikke med.txt', parts: [text('intet')] },
  { path: 'Opgave 5/', parts: [] },
  { path: 'Opgave 5/Tom mappe/', parts: [] },
]);
blob.arrayBuffer().then(buffer => {
  fs.writeFileSync(process.argv[2], Buffer.from(buffer));
  console.log('wrote', buffer.byteLength, 'bytes');
});
