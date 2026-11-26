// Reads student lists from Excel (.xlsx), CSV/TSV/TXT and PDF files.
// Everything runs in the browser: the file itself is never uploaded, only the
// cleaned-up student rows are sent to the server after the user confirms.

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_ROWS = 5000;

/** Returns { sheets: [{ name, rows: string[][] }] } */
export async function readFileTable(file) {
  if (file.size > MAX_BYTES) throw new Error('That file is too big (max 15 MB).');
  const buf = new Uint8Array(await file.arrayBuffer());
  const name = file.name.toLowerCase();
  const head = latin1(buf.subarray(0, 1024));
  if (head.includes('%PDF')) {
    const rows = await readPdf(buf);
    if (!rows.length) throw new Error("We couldn't find any text in this PDF. If it is a scanned photo, please use the Excel or CSV version instead.");
    return { sheets: [{ name: 'PDF', rows }] };
  }
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    if (name.endsWith('.ods') || name.endsWith('.numbers')) throw new Error('Please save this file as Excel (.xlsx) or CSV first, then upload it.');
    return { sheets: await readXlsx(buf) };
  }
  if (buf[0] === 0xd0 && buf[1] === 0xcf) {
    throw new Error('This is an old Excel file (.xls). In Excel, choose File → Save As → “Excel Workbook (.xlsx)”, then upload the new file.');
  }
  if (/\.(xlsx|xlsm|pdf|docx?)$/.test(name)) throw new Error('This file seems damaged or is not the type its name says.');
  return { sheets: [{ name: 'Sheet', rows: parseDelimited(decodeText(buf)) }] };
}

/* ======================= text / CSV ======================= */
function decodeText(buf) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { text = new TextDecoder('windows-1252').decode(buf); }
  return text.replace(/^﻿/, '');
}

export function parseDelimited(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delim = ['\t', ',', ';', '|'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length && rows.length < MAX_ROWS; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += ch;
    } else if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return clean(rows);
}

const clean = (rows) => rows.map((r) => Array.from(r, (c) => String(c ?? '').replace(/\s+/g, ' ').trim())).filter((r) => r.some(Boolean));

/* ======================= ZIP + XLSX ======================= */
async function streamBytes(bytes, format) {
  const ds = new DecompressionStream(format);
  const writer = ds.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
      if (total > 80 * 1024 * 1024) break; // guard against "zip bombs"
    }
  } catch { /* keep whatever was decoded (some files have junk at the end) */ }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

async function unzip(buf, wanted) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This Excel file seems damaged.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map();
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name) || local + 30 > buf.length) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = buf.subarray(start, start + csize);
    if (method === 0) files.set(name, data);
    else if (method === 8) files.set(name, await streamBytes(data, 'deflate-raw'));
  }
  return files;
}

async function readXlsx(buf) {
  const files = await unzip(buf, (n) => (n.startsWith('xl/') && n.endsWith('.xml')) || n === 'xl/_rels/workbook.xml.rels');
  if (!files.has('xl/workbook.xml')) throw new Error("This doesn't look like an Excel workbook. Try saving it as .xlsx or CSV.");
  const xml = (n) => (files.get(n) ? new DOMParser().parseFromString(new TextDecoder().decode(files.get(n)), 'application/xml') : null);

  const shared = [];
  const ss = xml('xl/sharedStrings.xml');
  if (ss) {
    for (const si of ss.getElementsByTagNameNS('*', 'si')) {
      let s = '';
      for (const child of si.children) {
        if (child.localName === 't') s += child.textContent;
        else if (child.localName === 'r') s += [...child.children].filter((x) => x.localName === 't').map((x) => x.textContent).join('');
      }
      shared.push(s);
    }
  }
  const rels = new Map();
  const relDoc = xml('xl/_rels/workbook.xml.rels');
  if (relDoc) for (const r of relDoc.getElementsByTagNameNS('*', 'Relationship')) rels.set(r.getAttribute('Id'), r.getAttribute('Target'));

  const sheets = [];
  for (const s of xml('xl/workbook.xml').getElementsByTagNameNS('*', 'sheet')) {
    const rid = s.getAttribute('r:id') || [...s.attributes].find((a) => a.localName === 'id')?.value;
    let target = rels.get(rid) || '';
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const doc = xml(target);
    if (doc) sheets.push({ name: s.getAttribute('name') || 'Sheet', rows: sheetRows(doc, shared) });
  }
  if (!sheets.length) throw new Error('No sheets found in this Excel file.');
  return sheets;
}

function colIndex(ref) {
  const m = /^([A-Z]+)/.exec(ref || '');
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

function sheetRows(doc, shared) {
  const rows = [];
  for (const row of doc.getElementsByTagNameNS('*', 'row')) {
    if (rows.length >= MAX_ROWS) break;
    const out = [];
    let next = 0;
    for (const c of [...row.children].filter((e) => e.localName === 'c')) {
      let i = colIndex(c.getAttribute('r'));
      if (i < 0) i = next;
      next = i + 1;
      if (i > 100) continue;
      const t = c.getAttribute('t');
      const v = c.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? '';
      let val;
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = [...c.getElementsByTagNameNS('*', 't')].map((x) => x.textContent).join('');
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else if (t === 'e') val = '';
      else if (t === 'str') val = v;
      else { const n = Number(v); val = v === '' || !Number.isFinite(n) ? v : String(Math.round(n * 100) / 100); }
      out[i] = val;
    }
    rows.push(out);
  }
  return clean(rows);
}

/* ======================= PDF ======================= */
function latin1(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return s;
}
const bytesOf = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

// --- tiny PDF lexer ---
const WS = /[\0\t\n\f\r ]/;
const DELIM = /[()<>[\]{}/%]/;
function* lex(s) {
  let i = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i];
    if (WS.test(c)) { i++; continue; }
    if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
    if (c === '<' && s[i + 1] === '<') { yield { t: '<<' }; i += 2; continue; }
    if (c === '>' && s[i + 1] === '>') { yield { t: '>>' }; i += 2; continue; }
    if (c === '[' || c === ']' || c === '{' || c === '}') { yield { t: c }; i++; continue; }
    if (c === '(') {
      let depth = 1, out = '';
      i++;
      while (i < n && depth) {
        const ch = s[i];
        if (ch === '\\') {
          const e = s[i + 1];
          i += 2;
          if (e === 'n') out += '\n'; else if (e === 'r') out += '\r'; else if (e === 't') out += '\t';
          else if (e === 'b') out += '\b'; else if (e === 'f') out += '\f';
          else if (e === '\r') { if (s[i] === '\n') i++; }
          else if (e === '\n') { /* line continuation */ }
          else if (/[0-7]/.test(e)) {
            let oct = e;
            while (oct.length < 3 && /[0-7]/.test(s[i])) oct += s[i++];
            out += String.fromCharCode(parseInt(oct, 8) & 255);
          } else out += e ?? '';
          continue;
        }
        if (ch === '(') depth++;
        else if (ch === ')') { depth--; if (!depth) { i++; break; } }
        out += ch;
        i++;
      }
      yield { t: 'str', v: out };
      continue;
    }
    if (c === '<') {
      const end = s.indexOf('>', i);
      let hex = s.slice(i + 1, end < 0 ? n : end).replace(/[^0-9a-fA-F]/g, '');
      if (hex.length % 2) hex += '0';
      let out = '';
      for (let k = 0; k < hex.length; k += 2) out += String.fromCharCode(parseInt(hex.slice(k, k + 2), 16));
      yield { t: 'str', v: out };
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (c === '/') {
      let j = i + 1;
      while (j < n && !WS.test(s[j]) && !DELIM.test(s[j])) j++;
      yield { t: 'name', v: s.slice(i + 1, j).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) };
      i = j;
      continue;
    }
    let j = i;
    while (j < n && !WS.test(s[j]) && !DELIM.test(s[j])) j++;
    if (j === i) { i++; continue; }
    const word = s.slice(i, j);
    i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) { yield { t: 'num', v: parseFloat(word) }; continue; }
    if (word === 'ID') { // inline image data: skip to "EI"
      const m = /\sEI(?=[\s]|$)/g;
      m.lastIndex = i;
      const r = m.exec(s);
      i = r ? r.index + 3 : n;
      continue;
    }
    yield { t: 'op', v: word };
  }
}

/** Parses one PDF object (dict, array, number, name, ref…) from a token array. */
function parseObj(tokens, pos = { i: 0 }) {
  const tok = tokens[pos.i++];
  if (!tok) return null;
  if (tok.t === '<<') {
    const d = {};
    while (pos.i < tokens.length && tokens[pos.i].t !== '>>') {
      const k = tokens[pos.i++];
      if (k.t !== 'name') continue;
      d[k.v] = parseObj(tokens, pos);
    }
    pos.i++;
    return d;
  }
  if (tok.t === '[') {
    const a = [];
    while (pos.i < tokens.length && tokens[pos.i].t !== ']') a.push(parseObj(tokens, pos));
    pos.i++;
    return a;
  }
  if (tok.t === 'num') {
    const t1 = tokens[pos.i], t2 = tokens[pos.i + 1];
    if (t1?.t === 'num' && t2?.t === 'op' && t2.v === 'R') { pos.i += 2; return { ref: tok.v }; }
    return tok.v;
  }
  if (tok.t === 'name') return { name: tok.v };
  if (tok.t === 'str') return { str: tok.v };
  return null;
}
const parseDict = (s) => parseObj([...lex(s)]) || {};

async function readPdf(buf) {
  const L = latin1(buf);
  const objs = new Map(); // num -> { body, dict, streamBytes }

  // 1. Find every "N G obj ... endobj"
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(L))) {
    const start = m.index + m[0].length;
    const endobj = L.indexOf('endobj', start);
    const streamKw = L.indexOf('stream', start);
    if (streamKw >= 0 && (endobj < 0 || streamKw < endobj)) {
      let dataStart = streamKw + 6;
      if (L[dataStart] === '\r') dataStart++;
      if (L[dataStart] === '\n') dataStart++;
      const dictStr = L.slice(start, streamKw);
      const dict = parseDict(dictStr);
      let dataEnd = -1;
      if (typeof dict.Length === 'number' && L.slice(dataStart + dict.Length, dataStart + dict.Length + 20).includes('endstream')) dataEnd = dataStart + dict.Length;
      else dataEnd = L.indexOf('endstream', dataStart);
      if (dataEnd < 0) continue;
      objs.set(Number(m[1]), { dict, data: buf.subarray(dataStart, dataEnd) });
      re.lastIndex = dataEnd;
    } else {
      const body = L.slice(start, endobj < 0 ? undefined : endobj);
      objs.set(Number(m[1]), { body });
      if (endobj >= 0) re.lastIndex = endobj;
    }
  }

  const decoded = new Map();
  async function streamOf(o) {
    if (!o?.data) return null;
    if (decoded.has(o)) return decoded.get(o);
    const f = o.dict.Filter;
    const filters = Array.isArray(f) ? f.map((x) => x?.name) : f ? [f.name] : [];
    let out = null;
    if (!filters.length) out = o.data;
    else if (filters.length === 1 && filters[0] === 'FlateDecode') out = await streamBytes(o.data, 'deflate');
    decoded.set(o, out);
    return out;
  }

  // 2. Unpack compressed object streams (/Type /ObjStm)
  for (const o of [...objs.values()]) {
    if (o.dict?.Type?.name !== 'ObjStm') continue;
    const data = await streamOf(o);
    if (!data) continue;
    const s = latin1(data);
    const first = o.dict.First, count = o.dict.N;
    const nums = s.slice(0, first).trim().split(/\s+/).map(Number);
    for (let k = 0; k < count; k++) {
      const num = nums[k * 2], off = nums[k * 2 + 1];
      const end = k + 1 < count ? nums[k * 2 + 3] : s.length - first;
      if (!objs.has(num)) objs.set(num, { body: s.slice(first + off, first + end) });
    }
  }

  const get = (v) => {
    for (let guard = 0; v && v.ref !== undefined && guard < 10; guard++) {
      const o = objs.get(v.ref);
      if (!o) return null;
      if (o.dict) return o.dict;
      if (o.parsed === undefined) o.parsed = parseObj([...lex(o.body)]);
      v = o.parsed;
    }
    return v;
  };
  const objOf = (v) => (v?.ref !== undefined ? objs.get(v.ref) : null);

  // 3. Pages in reading order
  const pages = [];
  const roots = [...objs.values()].map((o) => o.dict || (o.parsed ??= parseObj([...lex(o.body || '')])))
    .filter((d) => d && d.Type?.name === 'Pages' && !d.Parent);
  const walk = (node, inherited, depth = 0) => {
    if (!node || depth > 30 || pages.length > 500) return;
    const res = node.Resources ?? inherited;
    if (node.Type?.name === 'Page') { pages.push({ node, res }); return; }
    for (const kid of get(node.Kids) || []) walk(get(kid), res, depth + 1);
  };
  for (const r of roots) walk(r, null);

  // 4. Fonts → how to turn bytes into letters
  const fontCache = new Map();
  async function fontInfo(ref) {
    const key = ref?.ref ?? JSON.stringify(ref);
    if (fontCache.has(key)) return fontCache.get(key);
    const fd = get(ref) || {};
    const info = { twoByte: fd.Subtype?.name === 'Type0', map: null };
    const tu = objOf(fd.ToUnicode);
    const data = tu ? await streamOf(tu) : null;
    if (data) parseCMap(latin1(data), info);
    fontCache.set(key, info);
    return info;
  }

  // 5. Read text with positions from each page
  const allLines = [];
  for (const { node, res } of pages) {
    const resources = get(res) || {};
    const fonts = get(resources.Font) || {};
    let content = node.Contents;
    content = Array.isArray(get(content)) ? get(content) : [content];
    let text = '';
    for (const c of content) {
      const data = await streamOf(objOf(c));
      if (data) text += latin1(data) + '\n';
    }
    const fontByName = {};
    for (const [n, ref] of Object.entries(fonts)) fontByName[n] = await fontInfo(ref);
    allLines.push(...linesFromItems(textItems(text, fontByName)));
  }
  return linesToTable(allLines);
}

function parseCMap(s, info) {
  const map = new Map();
  const hexToStr = (h) => {
    let out = '';
    for (let k = 0; k + 4 <= h.length; k += 4) out += String.fromCharCode(parseInt(h.slice(k, k + 4), 16));
    if (h.length === 2) out = String.fromCharCode(parseInt(h, 16));
    return out;
  };
  const cs = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(s);
  if (cs) info.twoByte = cs[1].length >= 4;
  for (const block of s.split('beginbfchar').slice(1)) {
    const body = block.split('endbfchar')[0];
    for (const mm of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) map.set(parseInt(mm[1], 16), hexToStr(mm[2]));
  }
  for (const block of s.split('beginbfrange').slice(1)) {
    const body = block.split('endbfrange')[0];
    for (const mm of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const lo = parseInt(mm[1], 16), hi = Math.min(parseInt(mm[2], 16), lo + 65535);
      if (mm[3].startsWith('[')) {
        const items = [...mm[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => hexToStr(x[1]));
        for (let c = lo; c <= hi && c - lo < items.length; c++) map.set(c, items[c - lo]);
      } else {
        const dst = mm[3].slice(1, -1);
        const base = hexToStr(dst);
        for (let c = lo; c <= hi; c++) {
          map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - lo)));
        }
      }
    }
  }
  info.map = map;
}

function decodeStr(raw, font) {
  if (!font) return raw;
  let out = '';
  if (font.twoByte) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const code = (raw.charCodeAt(i) << 8) | raw.charCodeAt(i + 1);
      out += font.map?.get(code) ?? '';
    }
  } else {
    for (const ch of raw) {
      const code = ch.charCodeAt(0);
      out += font.map?.get(code) ?? ch;
    }
  }
  return out;
}

const mult = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const I6 = [1, 0, 0, 1, 0, 0];

function textItems(content, fonts) {
  const items = [];
  let ctm = I6, tm = I6, tlm = I6, font = null, size = 10, leading = 0;
  const stack = [];
  const ops = [];
  const show = (raw) => {
    const str = decodeStr(raw, font);
    const m = mult(tm, ctm);
    const sx = Math.hypot(m[0], m[1]) || 1, sy = Math.hypot(m[2], m[3]) || 1;
    const glyphs = font?.twoByte ? raw.length / 2 : raw.length;
    const w = glyphs * 0.5 * size; // estimated width in text space
    if (str.trim()) items.push({ x: m[4], y: m[5], w: w * sx, h: size * sy, s: str });
    tm = mult([1, 0, 0, 1, w, 0], tm);
  };
  const newline = () => { tlm = mult([1, 0, 0, 1, 0, -leading], tlm); tm = tlm; };
  for (const tok of lex(content)) {
    if (tok.t === '[') { ops.push({ arr: [] }); continue; }
    if (tok.t === ']') {
      const arr = ops.pop();
      const target = ops.at(-1);
      if (target?.arr) target.arr.push(arr.arr); else ops.push(arr.arr);
      continue;
    }
    if (tok.t !== 'op') {
      const v = tok.t === 'num' ? tok.v : tok.t === 'str' ? { s: tok.v } : tok.t === 'name' ? { n: tok.v } : null;
      const target = ops.at(-1);
      if (target?.arr) target.arr.push(v); else ops.push(v);
      continue;
    }
    const a = ops.splice(0);
    const num = (k) => (typeof a[a.length - k] === 'number' ? a[a.length - k] : 0);
    switch (tok.v) {
      case 'q': stack.push(ctm); break;
      case 'Q': ctm = stack.pop() || I6; break;
      case 'cm': ctm = mult([num(6), num(5), num(4), num(3), num(2), num(1)], ctm); break;
      case 'BT': tm = tlm = I6; break;
      case 'Tf': { const f = a[a.length - 2]; font = f?.n ? fonts[f.n] || null : null; size = num(1) || size; break; }
      case 'TL': leading = num(1); break;
      case 'Td': tlm = mult([1, 0, 0, 1, num(2), num(1)], tlm); tm = tlm; break;
      case 'TD': leading = -num(1); tlm = mult([1, 0, 0, 1, num(2), num(1)], tlm); tm = tlm; break;
      case 'Tm': tm = tlm = [num(6), num(5), num(4), num(3), num(2), num(1)]; break;
      case 'T*': newline(); break;
      case 'Tj': if (a.at(-1)?.s !== undefined) show(a.at(-1).s); break;
      case "'": newline(); if (a.at(-1)?.s !== undefined) show(a.at(-1).s); break;
      case '"': newline(); if (a.at(-1)?.s !== undefined) show(a.at(-1).s); break;
      case 'TJ': {
        const arr = Array.isArray(a.at(-1)) ? a.at(-1) : [];
        for (const el of arr) {
          if (el?.s !== undefined) show(el.s);
          else if (typeof el === 'number') tm = mult([1, 0, 0, 1, (-el / 1000) * size, 0], tm);
        }
        break;
      }
      default: break;
    }
    if (items.length > 200000) break;
  }
  return items;
}

/** Groups text pieces into lines (same height on the page) and cells (close together). */
function linesFromItems(items) {
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of items) {
    const tol = Math.max(1.5, it.h * 0.45);
    let line = null;
    for (let k = lines.length - 1; k >= 0 && k >= lines.length - 4; k--) {
      if (Math.abs(lines[k].y - it.y) <= tol) { line = lines[k]; break; }
    }
    if (line) line.items.push(it); else lines.push({ y: it.y, items: [it] });
  }
  return lines.map((l) => {
    l.items.sort((a, b) => a.x - b.x);
    const cells = [];
    for (const it of l.items) {
      const prev = cells.at(-1);
      const gap = prev ? it.x - prev.x1 : Infinity;
      if (prev && gap < it.h * 0.9) {
        prev.text += (gap > it.h * 0.12 && !prev.text.endsWith(' ') && !it.s.startsWith(' ') ? ' ' : '') + it.s;
        prev.x1 = Math.max(prev.x1, it.x + it.w);
      } else cells.push({ x0: it.x, x1: it.x + it.w, text: it.s });
    }
    return cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })).filter((c) => c.text);
  }).filter((cells) => cells.length);
}

/** Lines up cells into columns, using the header row if there is one. */
function linesToTable(lines) {
  if (!lines.length) return [];
  let headerIdx = -1, best = 1;
  lines.slice(0, 40).forEach((cells, i) => {
    const fields = new Set(cells.map((c) => classifyHeader(c.text)).filter(Boolean));
    if (fields.size > best) { best = fields.size; headerIdx = i; }
  });
  let anchors;
  if (headerIdx >= 0) {
    anchors = lines[headerIdx].map((c) => (c.x0 + c.x1) / 2);
    const bounds = anchors.slice(1).map((a, k) => (a + anchors[k]) / 2);
    const colOf = (c) => {
      const mid = (c.x0 + Math.min(c.x1, c.x0 + 400)) / 2;
      let k = 0;
      while (k < bounds.length && mid > bounds[k]) k++;
      return k;
    };
    return clean(lines.slice(headerIdx).map((cells) => {
      const row = new Array(anchors.length).fill('');
      for (const c of cells) { const k = colOf(c); row[k] = row[k] ? `${row[k]} ${c.text}` : c.text; }
      return row;
    }));
  }
  // No header: cluster the left edges of cells
  const xs = lines.flatMap((cells) => cells.map((c) => c.x0)).sort((a, b) => a - b);
  anchors = [];
  for (const x of xs) {
    const last = anchors.at(-1);
    if (last && x - last.max < 12) { last.max = x; last.n++; } else anchors.push({ min: x, max: x, n: 1 });
  }
  anchors = anchors.filter((a) => a.n >= Math.max(2, lines.length * 0.2));
  if (!anchors.length) return clean(lines.map((cells) => cells.map((c) => c.text)));
  return clean(lines.map((cells) => {
    const row = new Array(anchors.length).fill('');
    for (const c of cells) {
      let k = 0, d = Infinity;
      anchors.forEach((a, j) => { const dd = Math.abs(c.x0 - a.min); if (dd < d) { d = dd; k = j; } });
      row[k] = row[k] ? `${row[k]} ${c.text}` : c.text;
    }
    return row;
  }));
}

/* ======================= find the right columns ======================= */
export const FIELDS = [
  ['name', 'Student name'], ['className', 'Class'], ['parent', 'Parent name'],
  ['phone', 'Phone'], ['route', 'Bus route'], ['fee', 'Monthly fee'],
];

export function classifyHeader(text) {
  if (/\d/.test(String(text))) return null; // headers don't contain numbers ('Class 5' is data)
  const s = String(text).toLowerCase().replace(/[^a-z/ ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 40) return null;
  if (/\b(mobile|phone|contact|whatsapp|mob|cell|tel|telephone)\b/.test(s)) return 'phone';
  if (/\b(fee|fees|amount|charges?|rate|rs|inr)\b/.test(s)) return 'fee';
  if (/\b(parent|parents|father|mother|guardian|fathers|mothers)\b/.test(s)) return 'parent';
  if (/\b(route|bus|van|stop|pickup|vehicle|area|location|stage)\b/.test(s)) return 'route';
  if (/\b(section|sec|div|division)\b/.test(s) && !/\b(class|std|standard|grade)\b/.test(s)) return 'section';
  if (/\b(class|std|standard|grade|cls)\b/.test(s)) return 'className';
  if (/\b(first ?name|fname|given name)\b/.test(s)) return 'first';
  if (/\b(last ?name|surname|lname|family name)\b/.test(s)) return 'last';
  if (/\b(name|student|students|pupil|child)\b/.test(s)) return 'name';
  return null;
}

const digits = (s) => String(s).replace(/\D/g, '');
const isPhone = (s) => { const d = digits(s); return d.length >= 10 && d.length <= 13 && /^[+\d\s()-]+$/.test(String(s)); };
const toNumber = (s) => { const n = Number(String(s).replace(/[^\d.]/g, '')); return String(s).match(/\d/) ? n : NaN; };
const isFee = (s) => { const n = toNumber(s); return Number.isFinite(n) && n >= 50 && n <= 500000 && !isPhone(s) && !/[a-z]{3,}/i.test(s); };
const isName = (s) => /[a-z]{2,}/i.test(s) && !/\d{3,}/.test(s);

/**
 * Looks at a table and guesses which column is which.
 * Returns { headerIdx, columns: [{ index, label, sample }], map: { name, className, section, parent, phone, route, fee, first, last } }
 */
export function analyse(rows) {
  let headerIdx = -1, best = 1;
  rows.slice(0, 20).forEach((r, i) => {
    const fields = new Set(r.map(classifyHeader).filter(Boolean));
    if (fields.size > best) { best = fields.size; headerIdx = i; }
  });
  const width = Math.max(0, ...rows.map((r) => r.length));
  const data = rows.slice(headerIdx + 1).slice(0, 300);
  const header = headerIdx >= 0 ? rows[headerIdx] : [];
  const map = {};
  for (let c = 0; c < width; c++) {
    const f = classifyHeader(header[c] || '');
    if (f && map[f] === undefined) map[f] = c;
  }
  // Fill gaps by looking at the values themselves
  const share = (c, test) => {
    const vals = data.map((r) => r[c]).filter(Boolean);
    return vals.length ? vals.filter(test).length / vals.length : 0;
  };
  const used = () => new Set(Object.values(map));
  if (map.phone === undefined) {
    for (let c = 0; c < width; c++) if (!used().has(c) && share(c, isPhone) >= 0.6) { map.phone = c; break; }
  }
  if (map.fee === undefined) {
    for (let c = width - 1; c >= 0; c--) if (!used().has(c) && share(c, isFee) >= 0.6) { map.fee = c; break; }
  }
  if (map.name === undefined && map.first === undefined) {
    for (let c = 0; c < width; c++) if (!used().has(c) && share(c, isName) >= 0.6) { map.name = c; break; }
  }
  const columns = Array.from({ length: width }, (_, c) => ({
    index: c,
    label: `Column ${String.fromCharCode(65 + (c % 26))}${c >= 26 ? Math.floor(c / 26) : ''}${header[c] ? `: ${header[c]}` : ''}`,
    sample: data.map((r) => r[c]).find(Boolean) || '',
  }));
  return { headerIdx, columns, map };
}

/** Turns table rows into clean student records using the chosen columns. */
export function buildStudents(rows, headerIdx, map, { defaultFee = 0 } = {}) {
  const pick = (r, k) => (map[k] !== undefined && map[k] >= 0 ? String(r[map[k]] ?? '').trim() : '');
  const headerRow = headerIdx >= 0 ? rows[headerIdx].join('|').toLowerCase() : null;
  const students = [];
  let skipped = 0, badPhones = 0;
  for (const r of rows.slice(headerIdx + 1)) {
    if (headerRow && r.join('|').toLowerCase() === headerRow) continue; // header repeated on each PDF page
    let name = pick(r, 'name') || [pick(r, 'first'), pick(r, 'last')].filter(Boolean).join(' ');
    name = name.replace(/\s+/g, ' ').trim();
    if (!name || !/[a-z]/i.test(name) || /^(total|grand total|sub ?total|page \d)/i.test(name) || classifyHeader(name) === 'name') {
      if (r.some(Boolean)) skipped++;
      continue;
    }
    let phone = pick(r, 'phone');
    if (phone) {
      const first = phone.split(/[/,;]| or /i)[0].trim(); // "98765 43210 / 91234 56789" → first number
      const d = digits(first);
      if (d.length >= 6 && d.length <= 15) phone = (first.trim().startsWith('+') ? '+' : '') + d;
      else { phone = ''; badPhones++; }
    }
    const feeRaw = pick(r, 'fee');
    let fee = toNumber(feeRaw);
    if (!Number.isFinite(fee) || fee < 0 || fee > 10_000_000) fee = Number(defaultFee) || 0;
    const className = [pick(r, 'className'), pick(r, 'section')].filter(Boolean).join(' ');
    students.push({
      name: name.slice(0, 80),
      className: className.slice(0, 30),
      parent: pick(r, 'parent').slice(0, 80),
      phone,
      route: pick(r, 'route').slice(0, 40),
      fee: Math.round(fee * 100) / 100,
    });
  }
  return { students, skipped, badPhones };
}
