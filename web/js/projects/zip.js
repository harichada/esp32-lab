/* A zip file written in the browser, for downloading several projects at once. Files are stored as they
 * are (no compression): project files are small text, and this keeps the writer short enough to read
 * and test in full. Nothing is uploaded; the server is not involved. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const UTF8_NAMES = 0x0800;          // general-purpose flag: names are UTF-8
  const VERSION = 20;                 // zip 2.0, the plainest form every tool reads

  /** @type {Uint32Array | null} */ let table = null;
  function crcTable() {
    if (table) return table;
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  }
  /** The checksum every zip entry carries. @param {Uint8Array} bytes @returns {number} */
  function crc32(bytes) {
    const t = crcTable();
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  /** A date in the two 16-bit fields zip uses. Zip cannot say a year before 1980. @param {Date} d */
  function dosStamp(d) {
    const year = Math.max(1980, d.getFullYear());
    const early = d.getFullYear() < 1980;
    return {
      time: early ? 0 : (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      date: ((year - 1980) << 9) | ((early ? 1 : d.getMonth() + 1) << 5) | (early ? 1 : d.getDate()),
    };
  }
  /** @param {number[]} out @param {number} v */
  const put16 = (out, v) => { out.push(v & 0xFF, (v >>> 8) & 0xFF); };
  /** @param {number[]} out @param {number} v */
  const put32 = (out, v) => { out.push(v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF); };

  /** The bytes of a zip holding these text files. An entry without a name or a text is left out.
   * @param {any[]} files each `{ name, text }` @param {Date} [when] the date written on every entry
   * @returns {Uint8Array} */
  function build(files, when) {
    const enc = new TextEncoder();
    const stamp = dosStamp(when instanceof Date && !isNaN(when.getTime()) ? when : new Date());
    const items = (Array.isArray(files) ? files : [])
      .filter((f) => f && typeof f.name === 'string' && f.name && typeof f.text === 'string')
      .map((f) => { const data = enc.encode(f.text); return { name: enc.encode(f.name), data: data, crc: crc32(data), at: 0 }; });
    /** @type {Uint8Array[]} */ const parts = [];
    let offset = 0;
    /** Shared by the local and the central record. @param {number[]} head @param {typeof items[0]} it */
    const common = (head, it) => {
      put16(head, VERSION); put16(head, UTF8_NAMES); put16(head, 0);          // needed version, flags, method 0 = stored
      put16(head, stamp.time); put16(head, stamp.date);
      put32(head, it.crc); put32(head, it.data.length); put32(head, it.data.length);
      put16(head, it.name.length); put16(head, 0);                           // name length, extra length
    };
    for (const it of items) {
      /** @type {number[]} */ const head = [];
      put32(head, 0x04034b50);
      common(head, it);
      it.at = offset;
      parts.push(Uint8Array.from(head), it.name, it.data);
      offset += head.length + it.name.length + it.data.length;
    }
    const dirAt = offset;
    for (const it of items) {
      /** @type {number[]} */ const head = [];
      put32(head, 0x02014b50); put16(head, VERSION);
      common(head, it);
      put16(head, 0); put16(head, 0); put16(head, 0); put32(head, 0);          // comment, disk, internal and external attributes
      put32(head, it.at);
      parts.push(Uint8Array.from(head), it.name);
      offset += head.length + it.name.length;
    }
    /** @type {number[]} */ const end = [];
    put32(end, 0x06054b50); put16(end, 0); put16(end, 0);
    put16(end, items.length); put16(end, items.length);
    put32(end, offset - dirAt); put32(end, dirAt); put16(end, 0);
    parts.push(Uint8Array.from(end));
    const out = new Uint8Array(offset + end.length);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  /** @param {Date} [when] */
  function fileName(when) {
    const d = when instanceof Date && !isNaN(when.getTime()) ? when : new Date();
    const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
    return 'projects-' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + '.zip';
  }

  const api = { build, crc32, fileName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ProjectsZip = api;
})(typeof window !== 'undefined' ? window : globalThis);
