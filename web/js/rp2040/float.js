/* RP2040 emulator: the ROM's floating-point library.
 *
 * The RP2040 has no floating-point unit. The Pico SDK's compiler support routines call a table of
 * single- and double-precision functions in the boot ROM (RP2040 datasheet section 2.8.3.2, and the
 * SDK's pico/bootrom/sf_table.h for the table layout). This file provides that table for our ROM,
 * with each function computed by the host from its documented behaviour.
 *
 * One honest difference: the real ROM trades accuracy for speed (results can be off in the last
 * bit, and NaN and denormal handling is partial). These are IEEE 754 results, so a program sees
 * answers at least as accurate as on hardware, not bit-identical in every case. The time the real
 * routines take is not modelled either: a call costs a few cycles here. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const TABLE_WORDS = 32;               // 0x80 bytes of pointers: the version 2/3 table
  const scratch = new DataView(new ArrayBuffer(8));
  const f32 = (/** @type {number} */ bits) => { scratch.setUint32(0, bits, true); return scratch.getFloat32(0, true); };
  const bits32 = (/** @type {number} */ f) => { scratch.setFloat32(0, f, true); return scratch.getUint32(0, true); };
  const TWO31 = 2147483648, TWO32 = 4294967296, TWO63 = 9223372036854775808, TWO64 = 18446744073709551616;
  /** Round toward minus infinity and saturate, as the ROM's conversions do. @param {number} x */
  const toInt = (x) => (x !== x ? 0 : Math.max(-TWO31, Math.min(TWO31 - 1, Math.floor(x))) >>> 0);
  /** @param {number} x */
  const toUint = (x) => (x !== x ? 0 : Math.max(0, Math.min(TWO32 - 1, Math.floor(x))) >>> 0);
  /** @param {number} x @returns {bigint} */
  const toInt64 = (x) => (x !== x ? 0n : x >= TWO63 ? 0x7fffffffffffffffn : x < -TWO63 ? -0x8000000000000000n : BigInt(Math.floor(x)));
  /** @param {number} x @returns {bigint} */
  const toUint64 = (x) => (x !== x || x <= 0 ? 0n : x >= TWO64 ? 0xffffffffffffffffn : BigInt(Math.floor(x)));
  /** @param {number} a @param {number} b */
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  /** @param {any} rom from installRom @param {any} cpu @param {any} bus */
  function installFloat(rom, cpu, bus) {
    const r = /** @type {Uint32Array} */ (cpu.r), view = new DataView(bus.rom.buffer);
    // ---- reading and writing arguments, by the ARM calling convention ----
    const fa = () => f32(r[0]), fb = () => f32(r[1]);
    const retF = (/** @type {number} */ x) => { r[0] = bits32(Math.fround(x)); };
    /** @param {number} lo register holding the low word */
    const getD = (lo) => { scratch.setUint32(0, r[lo], true); scratch.setUint32(4, r[lo + 1], true); return scratch.getFloat64(0, true); };
    /** @param {number} x @param {number} [lo] */
    const retD = (x, lo) => { scratch.setFloat64(0, x, true); r[lo || 0] = scratch.getUint32(0, true); r[(lo || 0) + 1] = scratch.getUint32(4, true); };
    const getI64 = () => BigInt.asIntN(64, (BigInt(r[1]) << 32n) | BigInt(r[0]));
    const getU64 = () => (BigInt(r[1]) << 32n) | BigInt(r[0]);
    /** @param {bigint} v */
    const retI64 = (v) => { const u = BigInt.asUintN(64, v); r[0] = Number(u & 0xffffffffn); r[1] = Number(u >> 32n); };
    /** @param {number} c -1, 0 or 1 */
    const flags = (c) => cpu.setFlags(c < 0 ? 1 : 0, c === 0 ? 1 : 0, c >= 0 ? 1 : 0, 0);
    const scale = (/** @type {number} */ n) => Math.pow(2, n | 0);

    /** Single precision, in table order. @type {(() => void)[]} */
    const single = [
      () => retF(fa() + fb()), () => retF(fa() - fb()), () => retF(fa() * fb()), () => retF(fa() / fb()),
      () => { r[0] = order(fa(), fb()) >>> 0; },
      () => flags(order(fa(), fb())),
      () => retF(Math.sqrt(fa())),
      () => { r[0] = toInt(fa()); }, () => { r[0] = toInt(fa() * scale(r[1])); },
      () => { r[0] = toUint(fa()); }, () => { r[0] = toUint(fa() * scale(r[1])); },
      () => retF(r[0] | 0), () => retF((r[0] | 0) / scale(r[1])),
      () => retF(r[0]), () => retF(r[0] / scale(r[1])),
      () => { const a = fa(); r[1] = bits32(Math.fround(Math.sin(a))); retF(Math.cos(a)); },     // cosine, with the sine left in r1
      () => { const a = fa(); r[1] = bits32(Math.fround(Math.cos(a))); retF(Math.sin(a)); },     // sine, with the cosine left in r1
      () => retF(Math.tan(fa())),
      () => { const a = fa(); r[1] = bits32(Math.fround(Math.cos(a))); retF(Math.sin(a)); },     // sine and cosine together
      () => retF(Math.exp(fa())), () => retF(Math.log(fa())),
      () => { r[0] = order(fa(), fb()) >>> 0; },
      () => retF(Math.atan2(fa(), fb())),
      () => retF(Number(getI64())), () => retF(Number(getI64()) / scale(r[2])),
      () => retF(Number(getU64())), () => retF(Number(getU64()) / scale(r[2])),
      () => retI64(toInt64(fa())), () => retI64(toInt64(fa() * scale(r[1]))),
      () => retI64(toUint64(fa())), () => retI64(toUint64(fa() * scale(r[1]))),
      () => retD(fa()),
    ];
    /** Double precision: the same slots. A double is in r0:r1, a second one in r2:r3. @type {(() => void)[]} */
    const double = [
      () => retD(getD(0) + getD(2)), () => retD(getD(0) - getD(2)), () => retD(getD(0) * getD(2)), () => retD(getD(0) / getD(2)),
      () => { r[0] = order(getD(0), getD(2)) >>> 0; },
      () => flags(order(getD(0), getD(2))),
      () => retD(Math.sqrt(getD(0))),
      () => { r[0] = toInt(getD(0)); }, () => { r[0] = toInt(getD(0) * scale(r[2])); },
      () => { r[0] = toUint(getD(0)); }, () => { r[0] = toUint(getD(0) * scale(r[2])); },
      () => retD(r[0] | 0), () => retD((r[0] | 0) / scale(r[1])),
      () => retD(r[0]), () => retD(r[0] / scale(r[1])),
      () => { const a = getD(0); retD(Math.sin(a), 2); retD(Math.cos(a)); },
      () => { const a = getD(0); retD(Math.cos(a), 2); retD(Math.sin(a)); },
      () => retD(Math.tan(getD(0))),
      () => { const a = getD(0); retD(Math.cos(a), 2); retD(Math.sin(a)); },                    // sine in r0:r1, cosine in r2:r3
      () => retD(Math.exp(getD(0))), () => retD(Math.log(getD(0))),
      () => { r[0] = order(getD(0), getD(2)) >>> 0; },
      () => retD(Math.atan2(getD(0), getD(2))),
      () => retD(Number(getI64())), () => retD(Number(getI64()) / scale(r[2])),
      () => retD(Number(getU64())), () => retD(Number(getU64()) / scale(r[2])),
      () => retI64(toInt64(getD(0))), () => retI64(toInt64(getD(0) * scale(r[2]))),
      () => retI64(toUint64(getD(0))), () => retI64(toUint64(getD(0) * scale(r[2]))),
      () => retF(getD(0)),
    ];
    if (single.length !== TABLE_WORDS || double.length !== TABLE_WORDS) throw new Error('rp2040: the float tables must have ' + TABLE_WORDS + ' entries');

    /** Lay a table of 32-bit routine addresses in the ROM, with its length in words two bytes before it. @param {number} at @param {(() => void)[]} fns */
    function table(at, fns) {
      bus.rom[at - 2] = fns.length;
      fns.forEach((fn, i) => view.setUint32(at + i * 4, rom.stub(fn), true));
      return at;
    }
    rom.data.SF = table(rom.scratch + 4, single);
    rom.data.SD = table(rom.scratch + 4 + TABLE_WORDS * 4 + 4, double);
  }

  RP.installFloat = installFloat;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
