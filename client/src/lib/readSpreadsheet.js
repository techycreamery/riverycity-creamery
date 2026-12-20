// Reads a spreadsheet file in the browser and returns its rows (arrays of cell text).
// Handles Excel .xlsx (first sheet), and .csv / .tsv / .txt. No library: an .xlsx
// file is a zip of XML, which the browser can unpack with DecompressionStream.

// ---- CSV / TSV ----
function parseDelimited(text) {
  const delimiter = text.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// ---- XLSX ----
async function unzip(buffer) {
  const view = new DataView(buffer);
  // Find the end of the zip's table of contents.
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("That file isn't a spreadsheet we can read. Save it as .xlsx or .csv and try again.");
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const files = {};
  for (let n = 0; n < count; n += 1) {
    const method = view.getUint16(offset + 10, true);
    const size = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, offset + 46, nameLength));
    files[name] = { method, size, local };
    offset += 46 + nameLength + extraLength + commentLength;
  }
  const read = async (name) => {
    const entry = files[name];
    if (!entry) return '';
    const start = entry.local + 30 + view.getUint16(entry.local + 26, true) + view.getUint16(entry.local + 28, true);
    const bytes = new Uint8Array(buffer, start, entry.size);
    if (entry.method === 0) return new TextDecoder().decode(bytes);
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser can’t open Excel files. Save it as .csv and try again.');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  };
  return { files, read };
}

const columnIndex = (ref) => {
  const letters = String(ref).replace(/\d+/g, '');
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
};

async function parseXlsx(buffer) {
  const zip = await unzip(buffer);
  const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
  const shared = [];
  const sharedXml = await zip.read('xl/sharedStrings.xml');
  if (sharedXml) {
    for (const item of xml(sharedXml).getElementsByTagName('si')) {
      shared.push([...item.getElementsByTagName('t')].map((node) => node.textContent).join(''));
    }
  }
  const sheetName = Object.keys(zip.files).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10))[0];
  if (!sheetName) throw new Error("That spreadsheet doesn't have a sheet we can read.");
  const rows = [];
  for (const rowNode of xml(await zip.read(sheetName)).getElementsByTagName('row')) {
    const row = [];
    for (const cellNode of rowNode.getElementsByTagName('c')) {
      const type = cellNode.getAttribute('t');
      const value = cellNode.getElementsByTagName('v')[0]?.textContent ?? '';
      let text = value;
      if (type === 's') text = shared[Number(value)] ?? '';
      else if (type === 'inlineStr') text = [...cellNode.getElementsByTagName('t')].map((node) => node.textContent).join('');
      row[columnIndex(cellNode.getAttribute('r'))] = text;
    }
    rows.push(Array.from(row, (cell) => cell ?? ''));
  }
  return rows;
}

export async function readSpreadsheet(file) {
  const name = String(file?.name || '').toLowerCase();
  if (name.endsWith('.xlsx')) return parseXlsx(await file.arrayBuffer());
  if (name.endsWith('.xls') || name.endsWith('.numbers')) throw new Error('Save it as .xlsx or .csv first (File → Save As or Export), then choose it here.');
  return parseDelimited(await file.text());
}

// Rows as "one person per line" text for the import box (tabs between columns).
export function rowsToText(rows) {
  return rows
    .map((row) => row.map((cell) => String(cell ?? '').replace(/[\t\r\n,]+/g, ' ').replace(/\s+/g, ' ').trim()))
    .filter((row) => row.some(Boolean))
    .map((row) => row.join('\t'))
    .join('\n');
}
