// The RP2040 emulator as a whole chip: our ROM, the housekeeping blocks, pins, timer, serial, and,
// when a Pico toolchain is installed, real compiled Arduino sketches run on it.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
for (const f of ['bus', 'cpu', 'ppb', 'image', 'rom', 'float', 'system', 'gpio', 'xip', 'timer', 'uart', 'usb', 'usbhost']) require('../js/rp2040/' + f + '.js');
const RP = require('../js/rp2040/machine.js');

const RAM = 0x20000400;
/** A machine whose flash holds only a vector table and a tiny program, for poking registers. */
function bare(program, o) {
  const m = RP.createMachine(o);
  const img = new Uint8Array(0x400).fill(0xff), v = new DataView(img.buffer);
  v.setUint32(0x100, 0x20002000, true); v.setUint32(0x104, 0x10000201, true);
  for (let n = 2; n < 48; n++) v.setUint32(0x100 + 4 * n, 0x10000301, true);
  (program || [0xe7fe]).forEach((w, i) => v.setUint16(0x200 + i * 2, w, true));
  v.setUint16(0x300, 0x4770, true);                         // every handler: bx lr
  m.load(img);
  return m;
}

test('a firmware image: raw binary and UF2, and the reasons a file is refused', () => {
  const bin = Uint8Array.from({ length: 600 }, (_, i) => i & 0xff);
  assert.deepEqual([RP.readImage(bin).format, RP.readImage(bin).used], ['bin', 600]);
  const block = (addr, payload, family, flags) => {
    const b = new Uint8Array(512), v = new DataView(b.buffer);
    v.setUint32(0, 0x0a324655, true); v.setUint32(4, 0x9e5d5157, true); v.setUint32(8, flags === undefined ? 0x2000 : flags, true);
    v.setUint32(12, addr, true); v.setUint32(16, payload.length, true); v.setUint32(28, family === undefined ? 0xe48bff56 : family, true);
    b.set(payload, 32); v.setUint32(508, 0x0ab16f30, true);
    return b;
  };
  const join = (...parts) => { const out = new Uint8Array(parts.length * 512); parts.forEach((p, i) => out.set(p, i * 512)); return out; };
  const uf2 = join(block(0x10000000, bin.subarray(0, 256)), block(0x10000100, bin.subarray(256, 512)), block(0x10000300, Uint8Array.of(7, 8)));
  const got = RP.readImage(uf2);
  assert.equal(got.format, 'uf2'); assert.equal(got.used, 0x302);
  assert.deepEqual(Array.from(got.flash.subarray(254, 258)), [254, 255, 0, 1]);
  assert.equal(got.flash[0x2ff], 0xff, 'a gap between blocks stays erased');
  assert.deepEqual(Array.from(got.flash.subarray(0x300, 0x302)), [7, 8]);
  assert.throws(() => RP.readImage(new Uint8Array(0)), /empty/);
  assert.throws(() => RP.readImage(new Uint8Array(3 * 1024 * 1024)), /larger than/);
  assert.throws(() => RP.readImage(join(block(0x10000000, bin.subarray(0, 8), 0x1234))), /different chip/);
  assert.throws(() => RP.readImage(join(block(0x20000000, bin.subarray(0, 8)))), /outside/);
  assert.throws(() => RP.readImage(join(block(0x10000000, bin.subarray(0, 8), undefined, 0x2001))), /nothing for the flash/);
  const bad = join(block(0x10000000, bin.subarray(0, 8))); bad[508] = 0;
  assert.throws(() => RP.readImage(bad), /damaged/);
});

test('our ROM: the header, the lookup routine, and the routines a program calls', () => {
  // Look a routine up and call it, as the SDK does: r0 = table, r1 = code, blx to the lookup routine.
  //   ldr r3,[pc,#..] is avoided: the registers are set from the test, and the program is "blx r3; blx r0; b ."
  const m = bare([0x4798, 0x0004, 0x0028, 0x0031, 0x003a, 0x47a0, 0xe7fe]);   // blx r3; movs r4,r0; movs r0,r5; movs r1,r6; movs r2,r7; blx r4; b .
  // A reset clears RAM, so anything a call needs in memory is put there by `ram` after it.
  const b = m.bus, call = (code, a0, a1, a2, ram) => {
    m.reset();
    for (const [addr, value] of ram || []) b.write32(addr, value);
    const r = m.cpu.r;
    r[0] = b.read16(0x14); r[1] = code.charCodeAt(0) | (code.charCodeAt(1) << 8); r[3] = b.read16(0x18);
    r[5] = a0 >>> 0; r[6] = (a1 || 0) >>> 0; r[7] = (a2 || 0) >>> 0;
    m.run(200);
    return r[0];
  };
  assert.deepEqual([b.read8(0x10), b.read8(0x11), b.read8(0x12), b.read8(0x13)], [0x4d, 0x75, 1, 3]);
  assert.equal(call('P3', 0xf0f01), 9);
  assert.equal(call('L3', 0x00010000), 15);
  assert.equal(call('L3', 0), 32);
  assert.equal(call('T3', 0x00010000), 16);
  assert.equal(call('T3', 0), 32);
  assert.equal(call('R3', 0x80000001), 0x80000001);
  assert.equal(call('R3', 0x00000003), 0xc0000000);
  assert.equal(call('MC', RAM + 0x101, RAM + 1, 6, [[RAM, 0x11223344], [RAM + 4, 0x55667788]]), RAM + 0x101, 'memcpy returns the destination');
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((i) => b.read8(RAM + 0x100 + i)), [0x33, 0x22, 0x11, 0x88, 0x77, 0x66]);
  assert.equal(call('MS', RAM + 0x200, 0xab, 5), RAM + 0x200);
  assert.deepEqual([0, 4, 5].map((i) => b.read8(RAM + 0x200 + i)), [0xab, 0xab, 0]);
  // An unknown code looks up to zero rather than to somewhere arbitrary.
  const q = bare([0x4798, 0xe7fe]);                         // blx r3; b .
  q.cpu.r[0] = b.read16(0x14); q.cpu.r[1] = 0x5a5a; q.cpu.r[3] = b.read16(0x18); q.run(50);
  assert.equal(q.cpu.r[0], 0);
  // Flash programming can only clear bits; erasing sets them again.
  call('RE', 0x1000, 0x1000); assert.equal(b.read32(0x10001000), 0xffffffff);
  call('RP', 0x1000, RAM, 4, [[RAM, 0x0f0f0f0f]]); assert.equal(b.read32(0x10001000), 0x0f0f0f0f);
  call('RP', 0x1000, RAM, 4, [[RAM, 0xf0ff00ff]]); assert.equal(b.read32(0x10001000), 0x000f000f);
  // A breakpoint in the program itself is not one of the ROM's.
  const p = bare([0xbe01, 0xe7fe]); p.run(100);
  assert.equal(p.cpu.ipsr, 3);
});

test('the ROM float library: arithmetic, conversions that round down and saturate, and the double table', () => {
  const m = bare([0x4798, 0xe7fe]), b = m.bus, r = m.cpu.r;                  // blx r3; b .
  const dv = new DataView(new ArrayBuffer(8));
  const fbits = (x) => { dv.setFloat32(0, x, true); return dv.getUint32(0, true); };
  const ffrom = (u) => { dv.setUint32(0, u, true); return dv.getFloat32(0, true); };
  const dparts = (x) => { dv.setFloat64(0, x, true); return [dv.getUint32(0, true), dv.getUint32(4, true)]; };
  const dfrom = (lo, hi) => { dv.setUint32(0, lo, true); dv.setUint32(4, hi, true); return dv.getFloat64(0, true); };
  // Find a table the way the SDK does: look 'SF' or 'SD' up in the data table.
  const tableOf = (code) => { m.reset(); r[0] = b.read16(0x16); r[1] = code.charCodeAt(0) | (code.charCodeAt(1) << 8); r[3] = b.read16(0x18); m.run(50); return r[0]; };
  const SF = tableOf('SF'), SD = tableOf('SD');
  assert.ok(SF > 0 && SD > 0 && SF !== SD);
  assert.equal(b.read8(SF - 2), 32, 'the table says how many entries it has');
  const call = (table, offset, regs) => { m.reset(); regs.forEach((v, i) => { r[i] = v >>> 0; }); r[3] = regs[3] === undefined ? 0 : regs[3]; const fn = b.read32(table + offset); const keep = r[3]; r[3] = fn; r[4] = keep; m.run(50); return [r[0], r[1], r[2], r[3]]; };
  // Calls with fewer than four arguments leave r3 free for the routine's address.
  const f = (offset, ...args) => call(SF, offset, args);
  assert.equal(ffrom(f(0x00, fbits(1.5), fbits(2.25))[0]), 3.75);            // fadd
  assert.equal(ffrom(f(0x04, fbits(1.5), fbits(2.25))[0]), -0.75);           // fsub
  assert.equal(ffrom(f(0x08, fbits(3.5), fbits(1.25))[0]), 4.375);           // fmul
  assert.equal(ffrom(f(0x0c, fbits(1), fbits(3))[0]), Math.fround(1 / 3));   // fdiv: correctly rounded to single
  assert.equal(ffrom(f(0x18, fbits(2))[0]), Math.fround(Math.SQRT2));        // fsqrt
  assert.equal(f(0x1c, fbits(-1.5))[0] | 0, -2, 'float2int rounds toward minus infinity');
  assert.equal(f(0x1c, fbits(1e20))[0], 0x7fffffff, 'and saturates');
  assert.equal(f(0x24, fbits(-5))[0], 0, 'float2uint clamps at zero');
  assert.equal(f(0x20, fbits(1.75), 4)[0], 28, 'float2fix: 1.75 with four fraction bits');
  assert.equal(ffrom(f(0x2c, -7 >>> 0)[0]), -7);                              // int2float
  assert.equal(ffrom(f(0x34, 0xffffffff)[0]), 4294967296);                    // uint2float rounds to the nearest single
  assert.equal(ffrom(f(0x30, 28, 4)[0]), 1.75);                               // fix2float
  assert.equal(f(0x54, fbits(1), fbits(2))[0] | 0, -1);                       // fcmp
  assert.equal(f(0x54, fbits(2), fbits(2))[0], 0);
  const sc = f(0x40, fbits(0.5));                                             // fsin leaves the cosine in r1
  assert.deepEqual([ffrom(sc[0]), ffrom(sc[1])], [Math.fround(Math.sin(0.5)), Math.fround(Math.cos(0.5))]);
  assert.deepEqual(f(0x6c, fbits(-3e10)).slice(0, 2), [Number(BigInt.asUintN(64, -30000001024n) & 0xffffffffn), Number(BigInt.asUintN(64, -30000001024n) >> 32n)], 'float2int64');
  assert.equal(dfrom(...f(0x7c, fbits(0.1)).slice(0, 2)), Math.fround(0.1));  // float2double
  // Doubles: r0:r1 and r2:r3. The routine's address goes in r4 for these, since all four are in use.
  const d = (offset, x, y) => {
    m.reset(); const a = dparts(x), c = y === undefined ? [0, 0] : dparts(y);
    r[0] = a[0]; r[1] = a[1]; r[2] = c[0]; r[3] = c[1]; r[4] = b.read32(SD + offset);
    b.write16(0x20000400, 0x47a0); b.write16(0x20000402, 0xe7fe); r[15] = 0x20000400;   // blx r4; b .
    m.run(50); return [r[0], r[1], r[2], r[3]];
  };
  assert.equal(dfrom(...d(0x00, 0.1, 0.2).slice(0, 2)), 0.1 + 0.2);
  assert.equal(dfrom(...d(0x0c, 1, 3).slice(0, 2)), 1 / 3);
  assert.equal(dfrom(...d(0x18, 2).slice(0, 2)), Math.SQRT2);
  assert.equal(d(0x1c, -2.5)[0] | 0, -3);
  const both = d(0x48, 1.25);
  assert.deepEqual([dfrom(both[0], both[1]), dfrom(both[2], both[3])], [Math.sin(1.25), Math.cos(1.25)], 'sine in r0:r1, cosine in r2:r3');
  assert.equal(ffrom(d(0x7c, 0.1)[0]), Math.fround(0.1));                     // double2float
});

test('clocks and resets: blocks come out of reset, oscillators report stable, the system clock follows the PLL', () => {
  const changes = [];
  const m = bare(), b = m.bus;
  assert.equal(b.read32(0x4000c008), 0, 'everything starts held in reset');
  b.write32(0x4000f000, 0x00000120);                        // CLEAR alias: release two blocks
  assert.equal(b.read32(0x4000c008), 0x120);
  assert.equal(b.read32(0x40024004) >>> 31, 1);             // crystal stable
  assert.equal(m.system.sysHz(), 6500000, 'the ring oscillator until the program says otherwise');
  b.write32(0x40008030, 2);                                 // clk_ref from the crystal
  assert.equal(b.read32(0x40008038), 4, 'SELECTED is one bit per source');
  b.write32(0x40028000, 1); b.write32(0x40028008, 125); b.write32(0x4002800c, (6 << 16) | (2 << 12));
  assert.equal(b.read32(0x40028000) >>> 31, 1, 'locked');
  b.write32(0x4000803c, 1);                                 // clk_sys from the auxiliary source, the system PLL
  assert.equal(m.system.sysHz(), 125000000);
  assert.equal(b.read32(0x40008044), 2);
  b.write32(0x40008040, 0x200);                             // divide by two
  assert.equal(m.system.sysHz(), 62500000);
  assert.equal(b.read32(0x40000000), 0x20002927);
  assert.equal(changes.length, 0);
});

test('the timer counts microseconds of the configured clock, and an alarm interrupts once', () => {
  const m = bare([0xbf30, 0xe7fd]), b = m.bus;              // wfi; b back to it
  b.write32(0x40008030, 2); b.write32(0x40028000, 1); b.write32(0x40028008, 100); b.write32(0x4002800c, (6 << 16) | (2 << 12)); b.write32(0x4000803c, 1);
  assert.equal(m.system.sysHz(), 100000000);
  const t0 = b.read32(0x40054028);
  m.run(100 * 5000);
  assert.equal(b.read32(0x40054028) - t0, 5000);
  b.write32(0xe000e100, 1);                                 // enable interrupt 0 in the NVIC
  b.write32(0x40054038, 1);                                 // and alarm 0's interrupt in the timer
  const fire = b.read32(0x40054028) + 2000;
  b.write32(0x40054010, fire);
  assert.equal(b.read32(0x40054020), 1, 'armed');
  m.run(100 * 1999); assert.equal(b.read32(0x40054034), 0);
  m.run(100 * 2);
  assert.equal(b.read32(0x40054034), 1); assert.equal(b.read32(0x40054020), 0, 'an alarm disarms itself when it fires');
  assert.equal(m.cpu.ipsr, 16);
  b.write32(0x40057034, 1);                                 // the SDK clears it through the CLEAR alias
  assert.equal(b.read32(0x40054034), 0);
  m.run(1000); assert.equal(m.cpu.ipsr, 0);
  // The latched pair gives a consistent 64-bit reading.
  b.write32(0x40054004, 0xfffffff0); b.write32(0x40054000, 7);
  m.run(100 * 0x20);
  const lo = b.read32(0x4005400c), hi = b.read32(0x40054008);
  assert.deepEqual([hi, lo], [8, 0x10]);
});

test('pins: output, output enable, pulls, an outside level, pin functions, and a pin interrupt', () => {
  const seen = [];
  const m = bare([0xbf30, 0xe7fd], { onPin: (p) => seen.push(p) }), b = m.bus, g = m.gpio;
  assert.deepEqual(g.pin(5), { func: 31, level: 0, oe: false, pullUp: false, pullDown: true });
  b.write32(0x4001402c, 5);                                 // GPIO5 to the processor (SIO)
  b.write32(0xd0000024, 1 << 5); b.write32(0xd0000014, 1 << 5);
  assert.deepEqual([g.pin(5).oe, g.pin(5).level, g.read(5)], [true, 1, 1]);
  assert.equal((b.read32(0xd0000004) >>> 5) & 1, 1, 'an output reads back its own level');
  b.write32(0xd000001c, 1 << 5); assert.equal(g.pin(5).level, 0);
  assert.ok(seen.includes(5));
  // An input with a pull-up, then a button to ground.
  b.write32(0x40014074, 5); b.write32(0x4001c03c, 0x4a);    // GPIO14: SIO, input enabled, pull-up
  assert.deepEqual([g.pin(14).pullUp, g.pin(14).oe, g.read(14)], [true, false, 1]);
  assert.equal((b.read32(0x400140f4) >>> 24) & 0xf, 8 | 2, 'the pull-up taking the pin high was a rising edge');
  b.write32(0x400140f4, 0xf << 24);                         // clear what is latched before watching for the press
  b.write32(0x40014104, 4 << 24);                           // interrupt on GPIO14 falling edge
  b.write32(0xe000e100, 1 << 13);
  g.setInput(14, 0);
  assert.equal(g.read(14), 0);
  assert.equal((b.read32(0x400140f4) >>> 24) & 0xf, 4 | 1, 'falling edge latched, level low');
  m.run(100); assert.equal(m.cpu.ipsr, 29);
  b.write32(0x400140f4, 4 << 24);                           // acknowledge
  m.run(100); assert.equal(m.cpu.ipsr, 0);
  g.setInput(14, -1); assert.equal(g.read(14), 1, 'released: the pull-up takes it high again');
  // Overrides and the pad's output disable.
  b.write32(0x4001402c, 5 | (3 << 8)); assert.equal(g.pin(5).level, 1, 'output forced high');
  b.write32(0x4001c018, 0xd6); assert.equal(g.pin(5).oe, false, 'the pad can cut the output off');
});

test('the hardware divider, the spinlocks, and the flash chip\'s identity', () => {
  const m = bare(), b = m.bus;
  b.write32(0xd0000060, 1000003); b.write32(0xd0000064, 97);
  assert.equal(b.read32(0xd0000078) & 1, 1);
  assert.deepEqual([b.read32(0xd0000074), b.read32(0xd0000070)], [1000003 % 97, Math.floor(1000003 / 97)]);
  b.write32(0xd0000068, (-1000003) >>> 0); b.write32(0xd000006c, 97);
  assert.deepEqual([b.read32(0xd0000070) | 0, b.read32(0xd0000074) | 0], [-10309, -30]);
  b.write32(0xd0000060, 55); b.write32(0xd0000064, 0);
  assert.deepEqual([b.read32(0xd0000070), b.read32(0xd0000074)], [0xffffffff, 55], 'unsigned divide by zero');
  b.write32(0xd0000068, 0x80000000); b.write32(0xd000006c, 0xffffffff);
  assert.deepEqual([b.read32(0xd0000070), b.read32(0xd0000074)], [0x80000000, 0], 'the one signed overflow');
  assert.equal(b.read32(0xd000010c), 8, 'reading a free spinlock claims it');
  assert.equal(b.read32(0xd000010c), 0, 'and it is then taken');
  b.write32(0xd000010c, 0); assert.equal(b.read32(0xd000010c), 8);
  b.write32(0x4001800c, 2 << 8);                            // chip-select low
  const ask = (bytes) => bytes.map((x) => { b.write32(0x18000060, x); return b.read32(0x18000060); });
  assert.deepEqual(ask([0x9f, 0, 0, 0]).slice(1), [0xef, 0x40, 0x15]);
  b.write32(0x4001800c, 3 << 8); b.write32(0x4001800c, 2 << 8);
  assert.deepEqual(ask([0x4b, 0, 0, 0, 0, 0, 0]).slice(5), [0xe6, 0x61]);
});

test('serial: a byte out reaches the host, a byte in raises the receive interrupt', () => {
  const out = [];
  const m = bare([0xbf30, 0xe7fd], { onSerial: (port, byte) => out.push([port, byte]) }), b = m.bus, U = 0x40034000;
  b.write32(U + 0x00, 0x41); assert.deepEqual(out, [], 'a disabled UART sends nothing');
  assert.equal(m.uarts[0].feed(0x31), false, 'and receives nothing');
  b.write32(U + 0x24, 67); b.write32(U + 0x28, 52); b.write32(U + 0x2c, 0x70); b.write32(U + 0x30, 0x301);
  assert.equal(m.uarts[0].baud(125000000), 115207);
  b.write32(U + 0x00, 0x41); b.write32(0x40038000 + 0x30, 0x301); b.write32(0x40038000, 0x42);
  assert.deepEqual(out, [[0, 0x41], [1, 0x42]]);
  assert.equal(b.read32(U + 0x18) & 0x90, 0x90, 'transmit empty, receive empty');
  b.write32(U + 0x38, 0x50); b.write32(0xe000e100, 1 << 20);
  assert.equal(m.uarts[0].feed(0x68), true);
  assert.equal(b.read32(U + 0x18) & 0x10, 0);
  m.run(100); assert.equal(m.cpu.ipsr, 36);
  assert.equal(b.read32(U + 0x00), 0x68);
  m.run(100); assert.equal(m.cpu.ipsr, 0, 'reading the byte ends the interrupt');
  assert.equal(b.read32(U + 0xfe0), 0x11);
});

test('a watchdog timeout and a software reset restart the program; the scratch registers survive', () => {
  const resets = [];
  // The program counts in r0 and stores the count in RAM for ever:  adds r0,#1; str r0,[r1]; b back
  const m = bare([0x3001, 0x6008, 0xe7fc], { onReset: (why) => resets.push(why) }), b = m.bus;
  m.cpu.r[1] = 0x20001000;
  b.write32(0x4005800c, 0xfeedface);                        // scratch 0
  b.write32(0x40008030, 2); b.write32(0x40028000, 1); b.write32(0x40028008, 100); b.write32(0x4002800c, (6 << 16) | (2 << 12)); b.write32(0x4000803c, 1);
  b.write32(0x40058004, 2000); b.write32(0x40058000, 1 << 30);   // 1000 microseconds: the counter drops two per tick
  assert.equal(m.run(100 * 900), 'ok');
  const before = b.read32(0x20001000);
  assert.equal(m.run(100 * 200), 'reset');
  assert.deepEqual(resets, ['watchdog']);
  assert.equal(b.read32(0x4005800c), 0xfeedface);
  assert.equal(b.read32(0x40058008), 1, 'the reason register says it was the timer');
  assert.equal(m.cpu.r[15], 0x10000200);
  // The reset is immediate: the program did not run on to the end of the slice it was given.
  const ranOn = b.read32(0x20001000) - before;
  assert.ok(ranOn > 0 && ranOn < (100 * 110) / 5, 'counted ' + ranOn + ' more times, about 100 microseconds worth');
  assert.equal(b.read32(0x20001000) !== 0, true, 'RAM survives a watchdog restart');
  assert.equal(m.system.sysHz(), 6500000, 'the clocks are back on the ring oscillator');
  assert.equal(b.read32(0x4000c008), 0, 'and every block is held in reset again');
  b.write32(0xe000ed0c, 0x05fa0004);
  assert.equal(m.run(10), 'reset');
  assert.deepEqual(resets, ['watchdog', 'software']);
  // Loading a program is a power-on: no memory of the last restart, and RAM is clear.
  m.reset();
  assert.deepEqual([b.read32(0x40058008), b.read32(0x4005800c), b.read32(0x20001000)], [0, 0, 0]);
  // The real-time clock is not built, but it reports running once enabled, so a program that sets the date does not hang.
  b.write32(0x4005c00c, 1); assert.equal(b.read32(0x4005c00c) & 2, 2);
});

// ---------------- real firmware ----------------
const CLI = process.env.ARDUINO_CLI || path.join(os.homedir(), '.esp32lab/bin/arduino-cli');
function hasPicoCore() {
  try { return /rp2040:rp2040/.test(execFileSync(CLI, ['core', 'list'], { encoding: 'utf8', timeout: 30000 })); } catch (e) { return false; }
}
const toolchain = hasPicoCore();
/** Compile a test sketch, reusing the result until the sketch changes. */
function build(name) {
  const dir = path.join(__dirname, 'rp2040_sketches', name), src = fs.readFileSync(path.join(dir, name + '.ino'));
  const out = path.join(os.tmpdir(), 'esp32lab-rp2040-tests', name + '-' + crypto.createHash('sha1').update(src).digest('hex').slice(0, 12));
  const bin = path.join(out, name + '.ino.bin');
  if (!fs.existsSync(bin)) execFileSync(CLI, ['compile', '--fqbn', 'rp2040:rp2040:rpipico', '--output-dir', out, dir], { stdio: 'pipe', timeout: 600000 });
  return { bin: new Uint8Array(fs.readFileSync(bin)), uf2: new Uint8Array(fs.readFileSync(path.join(out, name + '.ino.uf2'))) };
}
const skip = toolchain ? false : 'no Pico toolchain on this machine (arduino-cli with the rp2040:rp2040 core)';

test('real firmware: a compiled Arduino Blink boots, blinks on time, and prints over serial', { skip }, () => {
  const fw = build('Blink');
  let text = ''; const led = [];
  const m = RP.createMachine({ onSerial: (port, b) => { if (port === 0) text += String.fromCharCode(b); }, onPin: (p) => { if (p === 25) { const d = m.gpio.pin(25); if (d.oe && (!led.length || led[led.length - 1][1] !== d.level)) led.push([m.micros(), d.level]); } } });
  assert.equal(m.load(fw.uf2).format, 'uf2');
  let why = 'ok';
  for (let i = 0; i < 2600 && why === 'ok'; i++) why = m.run(100000);
  assert.equal(why, 'ok');
  assert.ok(m.system.sysHz() >= 100e6, 'the program brought the PLL up: ' + m.system.sysHz());
  assert.match(text, /^hello from the pico\r\nblink 1\r\nblink 2\r\n/);
  const highs = led.filter((e) => e[1] === 1), lows = led.filter((e) => e[1] === 0 && e[0] > highs[0][0]);
  assert.ok(highs.length >= 2 && lows.length >= 2, JSON.stringify(led.slice(0, 6)));
  // 250 ms high, 250 ms low, measured on the emulated chip's own clock.
  assert.ok(Math.abs((lows[0][0] - highs[0][0]) - 250000) < 300, 'high for ' + (lows[0][0] - highs[0][0]) + ' us');
  assert.ok(Math.abs((highs[1][0] - highs[0][0]) - 500000) < 3000, 'period ' + (highs[1][0] - highs[0][0]) + ' us');
  // The same program from the raw binary behaves the same.
  let text2 = '';
  const m2 = RP.createMachine({ onSerial: (port, b) => { text2 += String.fromCharCode(b); } });
  assert.equal(m2.load(fw.bin).format, 'bin');
  for (let i = 0; i < 400; i++) m2.run(100000);
  assert.match(text2, /^hello from the pico/);
});

test('real firmware: a button, a pin interrupt, division, floating point, and serial input', { skip }, () => {
  const fw = build('Inputs');
  let text = '';
  const m = RP.createMachine({ onSerial: (port, b) => { if (port === 0) text += String.fromCharCode(b); } });
  m.load(fw.bin);
  const until = (re, budget) => { for (let i = 0; i < budget && !re.test(text); i++) if (m.run(100000) !== 'ok') break; assert.match(text, re); };
  until(/ready at boot\r\n/, 4000);
  assert.match(text, /div 10309 rem 30\r\n/);
  assert.match(text, /sdiv -10309 srem -30\r\n/);
  assert.match(text, /fmul 4\.3750\r\n/);
  assert.match(text, /fdiv 2\.8000\r\n/);
  assert.match(text, /sqrt 1\.414214\r\n/);
  until(/presses 0\r\n/, 400);
  // The pull-up holds the input high and the sketch copies it to GPIO15.
  assert.equal(m.gpio.pin(14).pullUp, true);
  for (let i = 0; i < 30; i++) m.run(100000);
  assert.deepEqual([m.gpio.pin(15).oe, m.gpio.pin(15).level], [true, 1]);
  m.gpio.setInput(14, 0);                                   // press
  until(/presses 1\r\n/, 400);
  assert.equal(m.gpio.pin(15).level, 0);
  m.gpio.setInput(14, -1);                                  // release
  for (let i = 0; i < 30; i++) m.run(100000);
  assert.equal(m.gpio.pin(15).level, 1);
  m.gpio.setInput(14, 0); until(/presses 2\r\n/, 400);
  for (const ch of 'ok') assert.equal(m.uarts[0].feed(ch.charCodeAt(0)), true);
  until(/got o\r\n[\s\S]*got k\r\n/, 400);
  assert.deepEqual(m.untouched().filter((x) => !/^USB/.test(x)), [], 'nothing unbuilt was needed');
});
