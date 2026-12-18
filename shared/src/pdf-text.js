/* Reads the text of a PDF that Chromium made (which is what Pathbuilder 2e's "PDF" export is), with enough
 * layout to rebuild its lines: where each piece of text sits, whether it is bold, and where the small action
 * icons are. In Node, extractLines(buffer) unpacks the compressed parts with zlib. In the browser (window.PF2EPdfText)
 * there is no zlib: extractLinesAsync(bytes) unpacks them first with the browser's own DecompressionStream, then reads.
 *
 * It is deliberately small and does not read every kind of PDF: no encryption, no object streams, no scanned
 * pages. extractLines() throws a plain-English error for anything it cannot read. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('zlib'));
  else root.PF2EPdfText = factory(null);
})(typeof self !== 'undefined' ? self : this, function (zlib) {
'use strict';

const MAX_PAGES = 30;
/** Bytes as a Latin-1 string: a Node Buffer or a browser Uint8Array. */
function latin1(bytes) {
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(bytes)) return bytes.toString('latin1');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return s;
}
const isFlate = (f) => f === '/FlateDecode' || f === '/Fl';
/* Node: unpack with zlib, once for each filter. A stream cut short is unpacked as far as it goes. */
function zlibInflate(data, times) {
  for (let k = 0; k < times; k++) {
    try { data = zlib.inflateSync(data); } catch (err) { data = zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); }
  }
  return data;
}
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/* ---------- PDF objects ---------- */
const WS = /[\s\0]/;
const DELIM = /[()<>[\]{}/%]/;

function skipWs(s, i) {
  for (;;) {
    while (i < s.length && WS.test(s[i])) i++;
    if (s[i] === '%') { while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; } else return i;
  }
}

/* Reads one PDF value at s[i]: dict -> object, array -> array, /Name -> '/Name', (string) and <hex> -> { str: bytes },
 * numbers, and references -> { ref: n }. Returns [value, nextIndex]. */
function parseValue(s, i) {
  i = skipWs(s, i);
  const c = s[i];
  if (c === '<' && s[i + 1] === '<') {
    const out = {};
    i += 2;
    for (;;) {
      i = skipWs(s, i);
      if (s[i] === '>' && s[i + 1] === '>') return [out, i + 2];
      if (i >= s.length) throw new Error('unterminated dictionary');
      const [key, j] = parseValue(s, i);
      if (typeof key !== 'string' || key[0] !== '/') throw new Error('bad dictionary key');
      const [val, k] = parseValue(s, j);
      out[key.slice(1)] = val;
      i = k;
    }
  }
  if (c === '[') {
    const out = [];
    i++;
    for (;;) {
      i = skipWs(s, i);
      if (s[i] === ']') return [out, i + 1];
      if (i >= s.length) throw new Error('unterminated array');
      const [val, j] = parseValue(s, i);
      out.push(val);
      i = j;
    }
  }
  if (c === '/') {
    let j = i + 1;
    while (j < s.length && !WS.test(s[j]) && !DELIM.test(s[j])) j++;
    return [s.slice(i, j).replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), j];
  }
  if (c === '(') return readLiteral(s, i);
  if (c === '<') {
    const j = s.indexOf('>', i);
    const hex = s.slice(i + 1, j).replace(/\s+/g, '');
    return [{ str: hexBytes(hex) }, j + 1];
  }
  const m = /^(?:(\d+)\s+(\d+)\s+R(?![A-Za-z]))|^([+-]?(?:\d+\.?\d*|\.\d+))|^(true|false|null)/.exec(s.slice(i, i + 40));
  if (!m) throw new Error('unexpected character in PDF data');
  if (m[1] !== undefined) return [{ ref: Number(m[1]) }, i + m[0].length];
  if (m[3] !== undefined) return [Number(m[3]), i + m[0].length];
  return [m[4] === 'true' ? true : m[4] === 'false' ? false : null, i + m[0].length];
}

function hexBytes(hex) {
  const h = hex.length % 2 ? hex + '0' : hex;
  const out = [];
  for (let k = 0; k < h.length; k += 2) out.push(parseInt(h.slice(k, k + 2), 16));
  return out;
}

function readLiteral(s, i) {
  const out = [];
  let depth = 0;
  for (i = i + 1; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      const n = s[++i];
      if (n === 'n') out.push(10); else if (n === 'r') out.push(13); else if (n === 't') out.push(9);
      else if (n === 'b') out.push(8); else if (n === 'f') out.push(12);
      else if (/[0-7]/.test(n)) {
        let oct = n;
        while (oct.length < 3 && /[0-7]/.test(s[i + 1])) oct += s[++i];
        out.push(parseInt(oct, 8) & 255);
      } else if (n === '\r' || n === '\n') { if (n === '\r' && s[i + 1] === '\n') i++; } else out.push(n.charCodeAt(0));
    } else if (ch === '(') { depth++; out.push(40); }
    else if (ch === ')') { if (depth === 0) return [{ str: out }, i + 1]; depth--; out.push(41); }
    else out.push(ch.charCodeAt(0) & 255);
  }
  throw new Error('unterminated string');
}

function strText(bytes) {          // a PDF text string: UTF-16BE with a byte-order mark, or plain Latin-1
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let t = '';
    for (let k = 2; k + 1 < bytes.length; k += 2) t += String.fromCharCode((bytes[k] << 8) | bytes[k + 1]);
    return t;
  }
  return String.fromCharCode(...bytes);
}

/* ---------- the file: objects, streams, pages ---------- */
/* inflate(data, times, objectNumber) unpacks a stream; it defaults to zlib. */
function openPdf(buf, inflate) {
  inflate = inflate || zlibInflate;
  const s = latin1(buf);
  if (!s.startsWith('%PDF-')) throw new Error('This file is not a PDF.');
  if (/\/Encrypt\b/.test(s.slice(-4000))) throw new Error('This PDF is encrypted, so it cannot be read.');
  const objects = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const num = Number(m[1]);
    let value, i;
    try { [value, i] = parseValue(s, re.lastIndex); } catch (e) { continue; }
    const entry = { value, stream: null };
    const after = /^\s*stream\r?\n/.exec(s.slice(i, i + 12));
    if (after && isObj(value)) {
      const start = i + after[0].length;
      const lenRaw = value.Length;
      let len = typeof lenRaw === 'number' ? lenRaw : null;
      if (isObj(lenRaw) && lenRaw.ref !== undefined && objects.has(lenRaw.ref)) len = objects.get(lenRaw.ref).value;
      let end = Number.isFinite(len) ? start + len : -1;
      if (end < 0 || !/^\s*endstream/.test(s.slice(end, end + 12))) end = s.indexOf('endstream', start);
      if (end < 0) continue;
      entry.stream = { start, end: Math.min(end, s.length) };
      re.lastIndex = end;
    } else {
      re.lastIndex = Math.max(re.lastIndex, i);
    }
    objects.set(num, entry);
  }
  const get = (v) => {
    let n = 0;
    while (isObj(v) && v.ref !== undefined && n++ < 20) { const e = objects.get(v.ref); v = e ? e.value : null; }
    return v;
  };
  const streamOf = (v) => {
    const e = isObj(v) && v.ref !== undefined ? objects.get(v.ref) : null;
    if (!e || !e.stream) return null;
    const data = buf.subarray(e.stream.start, e.stream.end);
    const filters = filtersOf(e.value);
    if (!filters.every(isFlate)) throw new Error('This PDF uses a compression this reader does not handle.');
    return filters.length ? inflate(data, filters.length, v.ref) : data;
  };
  const filtersOf = (dict) => [].concat(get(dict.Filter) || []).map(get);
  const rootRef = [...s.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)].pop();
  if (!rootRef) throw new Error('This PDF has no page list.');
  return { objects, get, streamOf, filtersOf, root: get({ ref: Number(rootRef[1]) }) };
}

function pageList(pdf) {
  const pages = [];
  const walk = (node, inherited, depth) => {
    node = pdf.get(node);
    if (!isObj(node) || depth > 20) return;
    const inh = Object.assign({}, inherited);
    for (const k of ['Resources', 'MediaBox']) if (node[k] !== undefined) inh[k] = node[k];
    if (node.Type === '/Pages' || Array.isArray(node.Kids)) for (const kid of pdf.get(node.Kids) || []) walk(kid, inh, depth + 1);
    else pages.push({ node, resources: pdf.get(inh.Resources), mediaBox: pdf.get(inh.MediaBox) });
  };
  walk(pdf.root && pdf.root.Pages, {}, 0);
  return pages.slice(0, MAX_PAGES);
}

/* ---------- fonts: which character each glyph code means, and how wide it is ---------- */
function parseToUnicode(text) {
  const map = new Map();
  const hexNum = (h) => parseInt(h, 16);
  const hexStr = (h) => { let t = ''; for (let k = 0; k + 3 < h.length + 1; k += 4) t += String.fromCharCode(hexNum(h.slice(k, k + 4))); return t; };
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const p of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(hexNum(p[1]), hexStr(p[2]));
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const p of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g)) {
      const lo = hexNum(p[1]), hi = hexNum(p[2]);
      if (p[3] !== undefined) {
        const base = hexStr(p[3]);
        for (let c = lo; c <= hi && c - lo < 65536; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - lo)));
      } else {
        const list = [...p[4].matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => hexStr(x[1]));
        list.forEach((t, k) => map.set(lo + k, t));
      }
    }
  }
  return map;
}

function loadFont(pdf, ref) {
  const f = pdf.get(ref);
  if (!isObj(f)) return null;
  const font = { type3: f.Subtype === '/Type3', bytes: f.Subtype === '/Type0' ? 2 : 1, map: new Map(), widths: new Map(), dw: 1000, scale: 0.001 };
  const tu = pdf.streamOf(f.ToUnicode);
  if (tu) font.map = parseToUnicode(latin1(tu));
  if (font.type3) {
    const fm = pdf.get(f.FontMatrix);
    font.scale = Array.isArray(fm) && Number.isFinite(fm[0]) ? Math.abs(fm[0]) : 0.001;
    const first = Number(pdf.get(f.FirstChar)) || 0;
    (pdf.get(f.Widths) || []).forEach((w, k) => font.widths.set(first + k, Number(pdf.get(w)) || 0));
  } else if (font.bytes === 2) {
    const d = pdf.get((pdf.get(f.DescendantFonts) || [])[0]);
    if (isObj(d)) {
      if (Number.isFinite(d.DW)) font.dw = d.DW;
      const w = pdf.get(d.W) || [];
      for (let k = 0; k < w.length;) {
        const a = pdf.get(w[k]), b = pdf.get(w[k + 1]);
        if (Array.isArray(b)) { b.forEach((x, n) => font.widths.set(a + n, Number(pdf.get(x)) || 0)); k += 2; }
        else { for (let c = a; c <= b && c - a < 65536; c++) font.widths.set(c, Number(pdf.get(w[k + 2])) || 0); k += 3; }
      }
    }
  } else {
    const first = Number(pdf.get(f.FirstChar)) || 0;
    (pdf.get(f.Widths) || []).forEach((w, k) => font.widths.set(first + k, Number(pdf.get(w)) || 0));
  }
  return font;
}

/* ---------- a page's drawing instructions ---------- */
function tokenize(str) {
  const out = [];
  let i = 0;
  while (i < str.length) {
    i = skipWs(str, i);
    if (i >= str.length) break;
    const c = str[i];
    if (c === '<' && str[i + 1] === '<') {         // a property list (marked content): kept only for its ActualText
      let depth = 0, j = i;
      for (; j < str.length; j++) {
        if (str[j] === '<' && str[j + 1] === '<') { depth++; j++; } else if (str[j] === '>' && str[j + 1] === '>') { depth--; j++; if (!depth) { j++; break; } }
      }
      let actual = null;
      try { const [d] = parseValue(str, i); if (isObj(d) && d.ActualText && d.ActualText.str) actual = strText(d.ActualText.str); } catch (e) { /* not needed */ }
      out.push({ t: 'dict', v: actual });
      i = j;
    } else if (c === '[') {
      const [arr, j] = parseValue(str, i);
      out.push({ t: 'arr', v: arr });
      i = j;
    } else if (c === '(' || c === '<') {
      const [v, j] = parseValue(str, i);
      out.push({ t: 'str', v: v.str });
      i = j;
    } else if (c === '/') {
      const [v, j] = parseValue(str, i);
      out.push({ t: 'name', v });
      i = j;
    } else {
      let j = i;
      while (j < str.length && !WS.test(str[j]) && !DELIM.test(str[j])) j++;
      if (j === i) { i++; continue; }
      const w = str.slice(i, j);
      out.push(/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w) ? { t: 'num', v: Number(w) } : { t: 'op', v: w });
      i = j;
    }
  }
  return out;
}

const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]
];

function interpretPage(pdf, page) {
  const res = isObj(page.resources) ? page.resources : {};
  const fontDict = pdf.get(res.Font) || {};
  const xobjDict = pdf.get(res.XObject) || {};
  const fonts = new Map();
  const fontFor = (name) => {
    if (!fonts.has(name)) fonts.set(name, fontDict[name.slice(1)] ? loadFont(pdf, fontDict[name.slice(1)]) : null);
    return fonts.get(name);
  };
  const box = Array.isArray(page.mediaBox) ? page.mediaBox.map((n) => Number(pdf.get(n))) : [0, 0, 612, 792];
  const pageH = box[3] - box[1];

  let content = '';
  // /Contents is either one stream reference or an array of them (possibly itself behind a reference); keep the
  // stream references intact, since resolving one to its dictionary loses the stream.
  let parts = page.node.Contents;
  if (isObj(parts) && parts.ref !== undefined && !pdf.streamOf(parts)) parts = pdf.get(parts);
  for (const c of [].concat(parts || [])) { const d = pdf.streamOf(c); if (d) content += latin1(d) + '\n'; }
  const toks = tokenize(content);

  const glyphs = [], icons = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  let tm = [1, 0, 0, 1, 0, 0], tlm = tm, font = null, size = 0;
  const actual = [];                 // ActualText of open marked-content spans (innermost last)
  let pendingActual = null, args = [];

  const show = (bytes) => {
    if (!font) return;
    for (let k = 0; k + font.bytes <= bytes.length; k += font.bytes) {
      const code = font.bytes === 2 ? (bytes[k] << 8) | bytes[k + 1] : bytes[k];
      const w = font.widths.has(code) ? font.widths.get(code) : font.dw;
      const adv = font.type3 ? w * font.scale * size : (w / 1000) * size;
      const x = tm[4] * ctm[0] + tm[5] * ctm[2] + ctm[4];
      const y = tm[4] * ctm[1] + tm[5] * ctm[3] + ctm[5];
      const sx = Math.hypot(tm[0], tm[1]) * Math.hypot(ctm[0], ctm[1]);
      const sy = Math.hypot(tm[2], tm[3]) * Math.hypot(ctm[2], ctm[3]);
      let text = font.map.has(code) ? font.map.get(code) : '';
      const span = actual.length ? actual[actual.length - 1] : null;
      if (span !== null && span !== undefined) { text = span.used ? '' : span.text; span.used = true; }
      glyphs.push({ x, top: pageH - y, end: x + adv * sx, size: size * sy, text, bold: font.type3 });
      tm = mul([1, 0, 0, 1, adv, 0], tm);
    }
  };

  for (const t of toks) {
    if (t.t !== 'op') { args.push(t); continue; }
    const op = t.v, n = (k) => (args[k] ? args[k].v : 0);
    switch (op) {
      case 'q': stack.push(ctm); break;
      case 'Q': if (stack.length) ctm = stack.pop(); break;
      case 'cm': if (args.length >= 6) ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], ctm); break;
      case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break;
      case 'Tf': if (args.length >= 2) { font = fontFor(args[0].v); size = n(1); } break;
      case 'Tm': if (args.length >= 6) tm = tlm = [n(0), n(1), n(2), n(3), n(4), n(5)]; break;
      case 'Td': case 'TD': tlm = mul([1, 0, 0, 1, n(0), n(1)], tlm); tm = tlm; break;
      case 'Tj': if (args[0] && args[0].t === 'str') show(args[0].v); break;
      case 'TJ': {
        const arr = args[0] && args[0].t === 'arr' ? args[0].v : [];
        for (const part of arr) {
          if (isObj(part) && part.str) show(part.str);
          else if (typeof part === 'number') tm = mul([1, 0, 0, 1, (-part / 1000) * size, 0], tm);
        }
        break;
      }
      case 'BDC': actual.push(args.length && args[args.length - 1].t === 'dict' && args[args.length - 1].v !== null ? { text: args[args.length - 1].v, used: false } : null); break;
      case 'BMC': actual.push(null); break;
      case 'EMC': actual.pop(); break;
      case 'Do': {
        const name = args[0] && args[0].t === 'name' ? args[0].v : '';
        const xo = pdf.get(xobjDict[name.slice(1)]);
        if (isObj(xo) && xo.Subtype === '/Image') {
          const cx = ctm[4] + (ctm[0] + ctm[2]) / 2, cy = ctm[5] + (ctm[1] + ctm[3]) / 2;
          icons.push({ x: cx - Math.abs(ctm[0]) / 2, top: pageH - cy, w: Math.abs(ctm[0]), h: Math.abs(ctm[3]), px: Number(pdf.get(xo.Width)) || 0, py: Number(pdf.get(xo.Height)) || 0 });
        }
        break;
      }
      default: break;
    }
    args = [];
  }
  void pendingActual;
  return { glyphs, icons };
}

/* ---------- lines ---------- */
/* Groups a page's glyphs and icons into lines, top to bottom, each a list of runs left to right. */
function buildLines(glyphs, icons, pageNo) {
  const things = glyphs.filter((g) => g.text !== '' || true).map((g) => Object.assign({ kind: 'g' }, g))
    .concat(icons.map((ic) => Object.assign({ kind: 'i' }, ic)));
  things.sort((a, b) => a.top - b.top || a.x - b.x);
  const lines = [];
  for (const th of things) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(th.top - last.top) <= 3.2) last.things.push(th);
    else lines.push({ top: th.top, things: [th] });
  }
  return lines.map((ln) => {
    ln.things.sort((a, b) => a.x - b.x);
    const items = [];
    let prev = null;
    for (const th of ln.things) {
      if (th.kind === 'i') {
        items.push({ type: 'icon', x: th.x, px: th.px });
        prev = null;
        continue;
      }
      if (!th.text) { prev = th; continue; }
      const gap = prev ? th.x - prev.end : 0;
      const cur = items[items.length - 1];
      const isText = cur && cur.type === 'text';
      if (isText && gap <= 6 && /^\s+$/.test(th.text)) { cur.text += th.text; prev = th; continue; }   // a space stays in the run before it
      // a wide gap (a right-aligned level, the padding between trait chips) starts a new run of its own
      const sameRun = isText && cur.bold === th.bold && gap <= 6;
      const needSpace = prev && gap > 0.28 * Math.max(th.size, 1) && !/\s$/.test(cur ? cur.text : ' ') && !/^\s/.test(th.text);
      if (sameRun) cur.text += (needSpace ? ' ' : '') + th.text;
      else items.push({ type: 'text', x: th.x, bold: th.bold, size: th.size, text: (gap > 6 && cur && !/^\s/.test(th.text) ? ' ' : '') + th.text });
      prev = th;
    }
    return { page: pageNo, top: ln.top, items };
  });
}

/* A browser prints "Headers and footers" into its page margins when that option is on: the date and time with the
 * page title at the top, the address and "1/3" at the bottom. They are not part of the stat block. */
const lineText = (ln) => ln.items.filter((it) => it.type === 'text').map((it) => it.text).join(' ').replace(/\s+/g, ' ').trim();
function dropPrintMargins(lines, pageH) {
  const MARGIN = 40;
  return lines.filter((ln) => {
    if (ln.top > MARGIN && ln.top < pageH - MARGIN) return true;
    const t = lineText(ln);
    if (/^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}:\d{2}/.test(t)) return false;        // 12/6/26, 7:16 PM  Pathbuilder 2e
    if (/^(?:https?:\/\/|file:\/\/|about:)\S*/.test(t)) return false;                        // https://pathbuilder2e.com/...  1/3
    if (/^(?:page\s+)?\d+\s*(?:\/|of)\s*\d+$/i.test(t)) return false;                        // 1/3
    return true;
  });
}

/* Everything: the lines of every page, in reading order. */
function extractLines(buf, inflate) {
  let pdf;
  try { pdf = openPdf(buf, inflate); } catch (err) { throw new Error(err.message || 'This PDF could not be read.'); }
  const lines = [];
  try {
    pageList(pdf).forEach((page, i) => {
      const { glyphs, icons } = interpretPage(pdf, page);
      const box = Array.isArray(page.mediaBox) ? page.mediaBox.map((n) => Number(pdf.get(n))) : [0, 0, 612, 792];
      lines.push(...dropPrintMargins(buildLines(glyphs, icons, i + 1), box[3] - box[1]));
    });
  } catch (err) {
    throw new Error('This PDF could not be read (' + (err && err.message ? err.message : err) + ').');
  }
  if (!lines.length) throw new Error('No text was found in this PDF.');
  return lines;
}

/* ---------- the browser: unpack first, then read ---------- */
/* One stream through the browser's DecompressionStream. Like zlib's sync flush, a stream cut short keeps what came out. */
async function browserInflate(bytes) {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = ds.readable.getReader(), parts = [];
  let size = 0;
  try {
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; }
  } catch (err) {
    if (!parts.length) throw new Error('A part of this PDF could not be unpacked.');
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The lines of a PDF, from an ArrayBuffer or Uint8Array: anywhere, and the only way in a browser. */
async function extractLinesAsync(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (zlib) return extractLines(Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength));
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack PDFs. Use the Pathbuilder JSON export instead.');
  let pdf;
  try { pdf = openPdf(u8, () => null); } catch (err) { throw new Error(err.message || 'This PDF could not be read.'); }
  const unpacked = new Map();
  for (const [num, e] of pdf.objects) {
    if (!e.stream || e.value.Subtype === '/Image') continue;   // pictures are only measured, never read
    const filters = pdf.filtersOf(e.value);
    if (!filters.length || !filters.every(isFlate)) continue;
    let data = u8.subarray(e.stream.start, e.stream.end);
    try { for (let k = 0; k < filters.length; k++) data = await browserInflate(data); } catch (err) { continue; }
    unpacked.set(num, data);
  }
  return extractLines(u8, (data, times, num) => {
    if (!unpacked.has(num)) throw new Error('a part of the file could not be unpacked');
    return unpacked.get(num);
  });
}

return { extractLines, extractLinesAsync, openPdf, parseToUnicode };
});
