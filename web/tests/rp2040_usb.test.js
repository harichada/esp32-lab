// The RP2040 emulator's USB: the device controller's registers and shared memory, the host that
// enumerates a serial port, and, when a Pico toolchain is installed, real firmware talking over it.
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

const DPRAM = 0x50100000, USB = 0x50110000, CLR = 0x3000;
const R = { ADDR: 0x00, MAIN: 0x40, SOF_RD: 0x48, SIE_CTRL: 0x4c, SIE_STATUS: 0x50, BUFF_STATUS: 0x58, SHOULD_HANDLE: 0x5c, ABORT: 0x60, ABORT_DONE: 0x64, STALL_ARM: 0x68, INTR: 0x8c, INTE: 0x90, INTS: 0x98 };
const FULL = 0x8000, LAST = 0x4000, PID1 = 0x2000, SEL = 0x1000, STALL = 0x0800, AVAIL = 0x0400;
const PULLUP = 0x10000, EP0_INT_1BUF = 0x20000000;

/** A bus with only the controller on it, and a record of the interrupt line and the callbacks. */
function controller() {
  const bus = RP.createBus(), seen = { irq: false, pullups: [], armed: 0 };
  const cpu = { cycles: 0, setIrq: (n, on) => { assert.equal(n, 5); seen.irq = on; } };
  const usb = RP.createUsb(bus, cpu, { onPullup: (on) => seen.pullups.push(on), onArmed: () => { seen.armed++; } });
  const reg = (off) => bus.read32(USB + off), set = (off, v) => bus.write32(USB + off, v);
  const connect = () => { usb.attach(true); set(R.MAIN, 1); set(R.SIE_CTRL, PULLUP | EP0_INT_1BUF); };
  return { bus, usb, seen, reg, set, connect };
}

test('the shared memory is memory: a byte or half-word write changes only the bytes it names', () => {
  const { bus } = controller();
  bus.write32(DPRAM + 0x180, 0x11223344);
  bus.write8(DPRAM + 0x181, 0xaa);
  assert.equal(bus.read32(DPRAM + 0x180), 0x1122aa44);
  bus.write16(DPRAM + 0x182, 0xbeef);
  assert.equal(bus.read32(DPRAM + 0x180), 0xbeefaa44);
  assert.deepEqual([bus.read8(DPRAM + 0x183), bus.read16(DPRAM + 0x180)], [0xbe, 0xaa44]);
  assert.throws(() => bus.mapRam(0x40000000, new Uint8Array(4096)), /memory block/);
  assert.throws(() => bus.mapRam(0x50400000, new Uint8Array(3000)), /power of two/);
  assert.throws(() => bus.mapRam(0x50401000, new Uint8Array(4096)), /16 kB block/);
});

test('a write to the ROM is accepted and changes nothing, as the SDK\'s USB driver relies on', () => {
  const { bus } = controller();
  bus.rom[0] = 0x5a;
  bus.write32(0, 0xffffffff); bus.write16(2, 0xffff); bus.write8(1, 0xff);
  assert.equal(bus.read8(0), 0x5a);
  assert.throws(() => bus.write32(0x4000, 1), (e) => e === RP.BUS_FAULT, 'above the ROM there is still nothing');
});

test('the device answers only once it is enabled, pulled up, plugged in, and addressed', () => {
  const { usb, seen, reg, set } = controller();
  const setup = Uint8Array.of(0x80, 6, 0, 1, 0, 0, 8, 0);
  assert.equal(usb.setup(0, setup), 'none');
  set(R.MAIN, 1); set(R.SIE_CTRL, PULLUP);
  assert.deepEqual(seen.pullups, [true]);
  assert.equal(usb.setup(0, setup), 'none', 'the cable is not in');
  assert.equal(reg(R.SIE_STATUS) & 0x10001, 0);
  usb.attach(true);
  assert.equal(reg(R.SIE_STATUS) & 0x10001, 0x10001, 'VBUS detected and connected');
  assert.equal(usb.setup(5, setup), 'none', 'another device\'s address');
  assert.equal(usb.setup(0, setup), 'ack');
  set(R.MAIN, 3);                                             // host mode is not built: the device stops answering
  assert.deepEqual([usb.pulledUp(), usb.setup(0, setup), seen.pullups], [false, 'none', [true, false]]);
});

test('a SETUP packet lands in shared memory and raises SETUP_REQ until the program clears it', () => {
  const { bus, usb, seen, reg, set, connect } = controller();
  connect();
  set(R.STALL_ARM, 3);
  assert.equal(usb.setup(0, Uint8Array.of(0x80, 6, 0, 1, 0, 0, 0x12, 0)), 'ack');
  assert.deepEqual([bus.read32(DPRAM), bus.read32(DPRAM + 4)], [0x01000680, 0x00120000]);
  assert.equal(reg(R.STALL_ARM), 0, 'a SETUP ends a stall on endpoint 0');
  assert.equal(reg(R.INTR) & 0x10000, 0x10000);
  assert.equal(seen.irq, false, 'not enabled yet');
  set(R.INTE, 0x10000);
  assert.deepEqual([seen.irq, reg(R.INTS)], [true, 0x10000]);
  bus.write32(USB + CLR + R.SIE_STATUS, 0x20000);             // the SDK acknowledges through the CLEAR alias
  assert.deepEqual([seen.irq, reg(R.INTR) & 0x10000], [false, 0]);
  assert.equal(usb.setup(0, new Uint8Array(7)), 'none', 'a SETUP packet is eight bytes');
});

test('an IN transaction: NAK until a full buffer is handed over, then the data, and BUFF_STATUS', () => {
  const { bus, usb, seen, reg, set, connect } = controller();
  connect(); set(R.INTE, 0x10);
  assert.deepEqual(usb.dataIn(0, 0), { status: 'nak' });
  for (let i = 0; i < 5; i++) bus.write8(DPRAM + 0x100 + i, 0x30 + i);
  bus.write32(DPRAM + 0x80, FULL | PID1 | 5);
  assert.deepEqual(usb.dataIn(0, 0), { status: 'nak' }, 'full but not yet available');
  bus.write32(DPRAM + 0x80, FULL | LAST | PID1 | AVAIL | 5);
  assert.ok(seen.armed >= 1);
  const got = usb.dataIn(0, 0);
  assert.deepEqual([got.status, Array.from(got.data), got.pid], ['data', [0x30, 0x31, 0x32, 0x33, 0x34], 1]);
  assert.equal(bus.read32(DPRAM + 0x80) & (FULL | AVAIL), 0, 'the controller took the buffer back');
  assert.deepEqual([reg(R.BUFF_STATUS), seen.irq], [1, true]);
  assert.equal(reg(R.SIE_STATUS) & 0x40000, 0x40000, 'LAST marks the transfer complete');
  assert.deepEqual(usb.dataIn(0, 0), { status: 'nak' }, 'a buffer is sent once');
  bus.write32(USB + CLR + R.BUFF_STATUS, 1);
  assert.deepEqual([reg(R.BUFF_STATUS), seen.irq], [0, false]);
  // Without the per-buffer interrupt for endpoint 0 the transaction still happens, silently.
  set(R.SIE_CTRL, PULLUP);
  bus.write32(DPRAM + 0x80, FULL | AVAIL | 0);
  assert.equal(usb.dataIn(0, 0).status, 'data');
  assert.equal(reg(R.BUFF_STATUS), 0);
});

test('an OUT transaction: the data and its length are stored, and too much data is refused', () => {
  const { bus, usb, reg, connect } = controller();
  connect();
  assert.equal(usb.dataOut(0, 0, Uint8Array.of(1)), 'nak');
  bus.write32(DPRAM + 0x84, AVAIL | 64);
  assert.equal(usb.dataOut(0, 0, Uint8Array.of(9, 8, 7)), 'ack');
  assert.equal(bus.read32(DPRAM + 0x84), FULL | 3);
  assert.equal(bus.read32(DPRAM + 0x100) & 0xffffff, 0x070809);
  assert.equal(reg(R.BUFF_STATUS), 2);
  assert.equal(usb.dataOut(0, 0, Uint8Array.of(1)), 'nak', 'the buffer is full until the program empties it');
  bus.write32(DPRAM + 0x84, AVAIL | 2);
  assert.equal(usb.dataOut(0, 0, Uint8Array.of(1, 2, 3)), 'none');
  assert.equal(reg(R.SIE_STATUS) & (1 << 26), 1 << 26, 'receive overflow is reported');
  assert.equal(reg(R.INTR) & 0x80, 0x80);
  assert.equal(bus.read32(DPRAM + 0x84), AVAIL | 2, 'and the buffer is left alone');
});

test('a stall: endpoint 0 needs it armed as well; other endpoints stall on the buffer bit alone', () => {
  const { bus, usb, set, connect } = controller();
  connect();
  bus.write32(DPRAM + 0x80, STALL); bus.write32(DPRAM + 0x84, STALL);
  assert.deepEqual([usb.dataIn(0, 0).status, usb.dataOut(0, 0, new Uint8Array(0))], ['nak', 'nak']);
  set(R.STALL_ARM, 1);
  assert.deepEqual([usb.dataIn(0, 0).status, usb.dataOut(0, 0, new Uint8Array(0))], ['stall', 'nak']);
  set(R.STALL_ARM, 3);
  assert.equal(usb.dataOut(0, 0, new Uint8Array(0)), 'stall');
  bus.write32(DPRAM + 0x08, 0x80000000 | (2 << 26) | 0x180);  // endpoint 1 IN, bulk, buffer at 0x180
  bus.write32(DPRAM + 0x88, STALL);
  assert.equal(usb.dataIn(0, 1).status, 'stall');
});

test('other endpoints: closed until enabled, their own buffer, and a double-buffered pair in turn', () => {
  const { bus, usb, reg, connect } = controller();
  connect();
  assert.deepEqual([usb.dataIn(0, 2).status, usb.dataOut(0, 2, new Uint8Array(1)), usb.dataIn(0, 16).status], ['none', 'none', 'none']);
  // Endpoint 2 OUT, single buffer at 0x200, an interrupt for each buffer.
  bus.write32(DPRAM + 0x08 + 8 + 4, 0x80000000 | 0x20000000 | (2 << 26) | 0x200);
  bus.write32(DPRAM + 0x80 + 16 + 4, AVAIL | 64);
  assert.equal(usb.dataOut(0, 2, Uint8Array.of(0x41, 0x42)), 'ack');
  assert.equal(bus.read16(DPRAM + 0x200), 0x4241);
  assert.equal(reg(R.BUFF_STATUS), 1 << 5);
  // Endpoint 3 IN, double buffered at 0x240, one interrupt for the pair. SEL starts from the first buffer.
  bus.write32(DPRAM + 0x08 + 16, 0x80000000 | 0x40000000 | 0x10000000 | (2 << 26) | 0x240);
  bus.write8(DPRAM + 0x240, 0x61); bus.write8(DPRAM + 0x240 + 64, 0x62);
  bus.write32(DPRAM + 0x80 + 24, ((FULL | AVAIL | LAST | 1) << 16 | FULL | AVAIL | SEL | 1) >>> 0);
  bus.write32(USB + CLR + R.BUFF_STATUS, 0xffffffff);
  assert.deepEqual(Array.from(usb.dataIn(0, 3).data), [0x61]);
  assert.equal(reg(R.BUFF_STATUS), 0, 'nothing is reported until the pair is done');
  assert.equal(bus.read32(DPRAM + 0x80 + 24) >>> 16, FULL | AVAIL | LAST | 1, 'the second buffer is untouched');
  assert.deepEqual(Array.from(usb.dataIn(0, 3).data), [0x62]);
  assert.equal(reg(R.BUFF_STATUS), 1 << 6, 'reported once, when the pair is done');
  assert.equal(usb.dataIn(0, 3).status, 'nak');
  // Handing over only the second half-word (the newer driver does this) is noticed too.
  bus.write16(DPRAM + 0x80 + 24, FULL | AVAIL | 1);
  assert.deepEqual(Array.from(usb.dataIn(0, 3).data), [0x61]);
});

test('bus reset, start of frame, abort, and a chip reset', () => {
  const { bus, usb, seen, reg, set, connect } = controller();
  connect(); set(R.ADDR, 9); set(R.INTE, 0x61000);
  usb.busReset();
  assert.deepEqual([reg(R.ADDR), reg(R.INTR) & 0x1000, seen.irq], [0, 0x1000, true]);
  set(R.SIE_STATUS, 1 << 19);
  assert.equal(seen.irq, false);
  usb.sof(0x123);
  assert.equal(reg(R.INTS), 0x20000);
  assert.equal(reg(R.SOF_RD), 0x123, 'reading the frame number acknowledges it');
  assert.deepEqual([reg(R.INTS), seen.irq], [0, false]);
  set(R.ABORT, 0x0c);
  assert.deepEqual([reg(R.ABORT_DONE), reg(R.INTS)], [0x0c, 0x40000]);
  set(R.ABORT_DONE, 0x0c);
  assert.equal(reg(R.INTS), 0);
  // An aborted endpoint answers NAK even with a buffer waiting, until the program clears the abort.
  set(R.ABORT, 3);
  bus.write32(DPRAM + 0x80, FULL | AVAIL | 1); bus.write32(DPRAM + 0x84, AVAIL | 8);
  assert.deepEqual([usb.dataIn(0, 0).status, usb.dataOut(0, 0, Uint8Array.of(1))], ['nak', 'nak']);
  set(R.ABORT, 0);
  assert.deepEqual([usb.dataIn(0, 0).status, usb.dataOut(0, 0, Uint8Array.of(1))], ['data', 'ack']);
  usb.reset();
  assert.deepEqual([usb.pulledUp(), reg(R.MAIN), reg(R.INTE), seen.pullups], [false, 0, 0, [true, false]]);
  assert.equal(reg(R.SIE_STATUS) & 1, 1, 'the cable is still in');
});

// ---------------- the host, against a device written here ----------------
const CONFIG = Uint8Array.from([
  9, 2, 67, 0, 2, 1, 0, 0x80, 125,                            // configuration: 67 bytes, 2 interfaces, value 1
  9, 4, 0, 0, 1, 2, 2, 0, 0,                                  // interface 0: CDC, abstract control model
  5, 0x24, 0, 0x20, 1, 5, 0x24, 1, 0, 1, 4, 0x24, 2, 2, 5, 0x24, 6, 0, 1,   // the class's own descriptors
  7, 5, 0x81, 3, 8, 0, 16,                                    // notification endpoint: interrupt IN
  9, 4, 1, 0, 2, 10, 0, 0, 0,                                 // interface 1: CDC data
  7, 5, 0x02, 2, 64, 0, 0,                                    // bulk OUT
  7, 5, 0x82, 2, 64, 0, 0,                                    // bulk IN
]);
const DEVICE = Uint8Array.from([18, 1, 0, 2, 0xef, 2, 1, 64, 0x34, 0x12, 0x78, 0x56, 0, 1, 0, 0, 0, 1]);

/** A device that answers enumeration the way a CDC serial device does. o.stall: a request code to refuse. o.config: another configuration. o.silent: never answers. */
function fakeDevice(o) {
  const opt = o || {}, config = opt.config || CONFIG;
  const d = { address: 0, pending: -1, pulled: true, resets: 0, requests: [], line: null, dtr: -1, configured: 0, toHost: [], fromHost: [] };
  let inQueue = null, outWant = 0, setup = null;
  return Object.assign(d, {
    attach() {}, sof() {}, pulledUp: () => d.pulled,
    busReset() { d.resets++; d.address = 0; },
    setup(addr, p) {
      if (addr !== d.address || opt.silent) return 'none';
      setup = Array.from(p); d.requests.push(p[1]);
      const len = p[6] | (p[7] << 8);
      inQueue = null; outWant = 0;
      if (p[1] === 6) inQueue = Array.from((p[3] === 1 ? DEVICE : config).subarray(0, len));
      else if (p[1] === 5) d.pending = p[2];
      else if (p[1] === 9) d.configured = p[2];
      else if (p[1] === 0x20) outWant = len;
      else if (p[1] === 0x22) d.dtr = p[2];
      return 'ack';
    },
    dataIn(addr, ep) {
      if (addr !== d.address) return { status: 'none' };
      if (ep === 0) {
        if (setup && setup[1] === opt.stall) return { status: 'stall' };
        if (inQueue) { const chunk = inQueue.splice(0, 64); if (!inQueue.length) inQueue = null; return { status: 'data', data: Uint8Array.from(chunk), pid: 1 }; }
        if (d.pending >= 0) { d.address = d.pending; d.pending = -1; }   // the status stage of SET_ADDRESS
        return { status: 'data', data: new Uint8Array(0), pid: 1 };
      }
      if (ep !== 2 || !d.toHost.length) return { status: 'nak' };
      return { status: 'data', data: Uint8Array.from(d.toHost.splice(0, 64)), pid: 0 };
    },
    dataOut(addr, ep, data) {
      if (addr !== d.address) return 'none';
      if (ep === 0) { if (outWant) { d.line = Array.from(data); outWant = 0; } return 'ack'; }
      if (ep !== 2 || opt.busy) return 'nak';
      d.fromHost.push(...data);
      return 'ack';
    },
  });
}
/** A host on a device, with a clock that the test turns by hand. One cycle is one microsecond. */
function hosted(dev) {
  const cpu = { cycles: 0 }, clock = RP.createClock(), states = [], got = [];
  const host = RP.createUsbHost(dev, cpu, clock, () => 1, { onData: (b) => got.push(...b), onState: (s, why) => states.push(why ? s + ': ' + why : s) });
  const run = (ms) => { const end = cpu.cycles + ms * 1000; while (clock.next <= end) { cpu.cycles = clock.next; clock.fire(cpu.cycles); } cpu.cycles = end; };
  return { host, run, states, got, cpu, clock };
}

test('finding the serial port in a configuration, and refusing ones that have none or are damaged', () => {
  assert.deepEqual(RP.usbFindSerial(CONFIG), { config: 1, control: 0, epIn: 2, epOut: 2, sizeIn: 64, sizeOut: 64 });
  assert.equal(RP.usbFindSerial(CONFIG.subarray(0, 44)), null, 'no data interface');
  const hid = Uint8Array.from([9, 2, 25, 0, 1, 1, 0, 0x80, 50, 9, 4, 0, 0, 1, 3, 0, 0, 0, 7, 5, 0x81, 3, 8, 0, 10]);
  assert.equal(RP.usbFindSerial(hid), null);
  const bad = CONFIG.slice(); bad[9] = 0;                     // a zero-length descriptor must not loop for ever
  assert.equal(RP.usbFindSerial(bad), null);
  const long = CONFIG.slice(); long[53] = 200;                // a descriptor that claims to run past the end
  assert.equal(RP.usbFindSerial(long), null);
  const huge = CONFIG.slice(); huge[57] = 0xff; huge[58] = 0xff;   // a bulk OUT packet size no full-speed device can have
  assert.equal(RP.usbFindSerial(huge), null);
  assert.equal(RP.usbFindSerial(new Uint8Array(4)), null);
  assert.equal(RP.usbFindSerial(DEVICE), null);
});

test('the host enumerates a serial device in the order the specification gives, then opens the port', () => {
  const dev = fakeDevice(), h = hosted(dev);
  assert.equal(h.host.state(), 'unplugged');
  assert.equal(h.host.write([1]), false, 'nothing can be sent before the port is open');
  h.host.plug(true);
  assert.deepEqual(h.states, ['waiting', 'attached']);
  h.run(99); assert.equal(dev.resets, 0, 'the attach is debounced for 100 ms');
  h.run(40);
  assert.equal(dev.resets, 1);
  h.run(200);
  assert.deepEqual(h.states, ['waiting', 'attached', 'resetting', 'enumerating', 'ready']);
  assert.deepEqual(dev.requests, [6, 5, 6, 6, 9, 0x20, 0x22]);
  assert.deepEqual([dev.address, dev.configured, dev.dtr], [1, 1, 3]);
  assert.deepEqual(dev.line, [0x00, 0xc2, 0x01, 0x00, 0, 0, 8], '115200 baud, 8 data bits, no parity, 1 stop bit');
});

test('serial bytes move both ways, a busy device is retried, and too much waiting is refused', () => {
  const dev = fakeDevice(), h = hosted(dev);
  h.host.plug(true); h.run(400);
  dev.toHost.push(...Buffer.from('x'.repeat(100) + 'end'));
  h.run(5);
  assert.equal(Buffer.from(h.got).toString(), 'x'.repeat(100) + 'end');
  const big = Uint8Array.from({ length: 150 }, (_, i) => i);
  assert.equal(h.host.write(big), true);
  h.run(5);
  assert.deepEqual(dev.fromHost, Array.from(big));
  dev.busy = true;
  const stuck = fakeDevice({ busy: true }), s = hosted(stuck);
  s.host.plug(true); s.run(400);
  assert.equal(s.host.write(new Uint8Array(60000)), true);
  assert.equal(s.host.write(new Uint8Array(6000)), false, 'more than 64 kB waiting');
  s.run(50);
  assert.equal(stuck.fromHost.length, 0);
});

test('a device with no serial port, one that refuses a request, and one that never answers', () => {
  const plain = fakeDevice({ config: CONFIG.subarray(0, 44) }), a = hosted(plain);
  a.host.plug(true); a.run(400);
  assert.equal(a.host.state(), 'no-serial');
  assert.match(a.host.reason(), /no serial port/);
  assert.equal(plain.configured, 1, 'it is still configured, as a host would');

  const refuses = fakeDevice({ stall: 9 }), b = hosted(refuses);
  b.host.plug(true); b.run(1000);
  assert.equal(b.host.state(), 'failed');
  assert.match(b.host.reason(), /refused the USB request “choose the configuration”/);
  assert.equal(refuses.resets, 3, 'three tries, each from a bus reset');
  // Giving up is reported, not final: a program that was only slow to start is found on a later round.
  refuses.requests.length = 0;
  b.run(3200);
  assert.ok(refuses.resets > 3 && refuses.requests.length > 0, 'the host came back');

  const mute = fakeDevice({ silent: true }), c = hosted(mute);
  c.host.plug(true); c.run(500);
  assert.equal(c.host.state(), 'enumerating');
  c.run(4000);
  assert.equal(c.host.state(), 'failed');
  assert.match(c.host.reason(), /did not answer the USB request “read the device descriptor”/);
});

test('pulling the cable, a device that drops off the bus, and a chip reset', () => {
  const dev = fakeDevice(), h = hosted(dev);
  h.host.plug(true); h.run(400);
  assert.equal(h.host.state(), 'ready');
  dev.pulled = false; h.host.pullup(false);
  assert.equal(h.host.state(), 'waiting');
  h.run(50);
  assert.equal(h.clock.pending(), 0, 'nothing is left ticking while there is no device');
  dev.pulled = true; h.host.pullup(true);
  h.run(400);
  assert.deepEqual([h.host.state(), dev.resets], ['ready', 2]);
  h.host.plug(false);
  assert.deepEqual([h.host.state(), h.clock.pending()], ['unplugged', 0]);
  h.host.pullup(true);
  assert.equal(h.host.state(), 'unplugged', 'a pull-up with no cable is nobody\'s business');
  h.host.plug(true); h.run(400);
  h.clock.reset(); h.host.reset();                            // what the machine does on a chip reset
  assert.equal(h.host.state(), 'waiting');
  h.host.pullup(true); h.run(400);
  assert.equal(h.host.state(), 'ready');
});

// ---------------- real firmware ----------------
const CLI = process.env.ARDUINO_CLI || path.join(os.homedir(), '.esp32lab/bin/arduino-cli');
function hasPicoCore() {
  try { return /rp2040:rp2040/.test(execFileSync(CLI, ['core', 'list'], { encoding: 'utf8', timeout: 30000 })); } catch (e) { return false; }
}
/** Compile the test sketch with one of the core's USB stacks, reusing the result until the sketch changes. */
function build(name, stack) {
  const dir = path.join(__dirname, 'rp2040_sketches', name), src = fs.readFileSync(path.join(dir, name + '.ino'));
  const out = path.join(os.tmpdir(), 'esp32lab-rp2040-tests', name + '-' + stack + '-' + crypto.createHash('sha1').update(src).digest('hex').slice(0, 12));
  const uf2 = path.join(out, name + '.ino.uf2');
  if (!fs.existsSync(uf2)) execFileSync(CLI, ['compile', '--fqbn', 'rp2040:rp2040:rpipico:usbstack=' + stack, '--output-dir', out, dir], { stdio: 'pipe', timeout: 600000 });
  return new Uint8Array(fs.readFileSync(uf2));
}
const skip = hasPicoCore() ? false : 'no Pico toolchain on this machine (arduino-cli with the rp2040:rp2040 core)';
/** Run until the emulated clock reaches a time or a test is satisfied. */
function runUntil(m, ms, enough) {
  let why = 'ok';
  while (why === 'ok' && m.micros() < ms * 1000 && !(enough && enough())) why = m.run(200000);
  return why;
}

for (const stack of ['picosdk', 'tinyusb']) {
  test('real firmware (' + stack + ' USB stack): Serial opens over USB, prints, and echoes what is typed', { skip }, () => {
    let text = ''; const states = [];
    const m = RP.createMachine({ onSerial: (port, b) => { assert.equal(port, RP.SERIAL_USB); text += String.fromCharCode(b); }, onUsb: (s) => states.push(s) });
    assert.equal(m.usb.state(), 'waiting');
    m.load(build('UsbSerial', stack));
    assert.equal(runUntil(m, 1500, () => /tick 2\r\n/.test(text)), 'ok');
    assert.equal(states[states.length - 1], 'ready', states.join(' '));
    assert.deepEqual(states.slice(-3), ['resetting', 'enumerating', 'ready']);
    assert.match(text, /^usb serial is open\r\ntick 1\r\ntick 2\r\n/);
    assert.equal(m.usb.write(Buffer.from('ok')), true);
    assert.equal(runUntil(m, 2500, () => /got k\r\n/.test(text)), 'ok');
    assert.match(text, /got o\r\ngot k\r\n/);
    assert.deepEqual(m.untouched(), [], 'the program touched no hardware the emulator lacks');
    // Pull the cable: the program carries on, and plugging back in enumerates again.
    m.usb.plug(false);
    assert.equal(m.usb.state(), 'unplugged');
    const before = text.length;
    assert.equal(runUntil(m, m.micros() / 1000 + 300), 'ok');
    assert.equal(text.length, before, 'nothing arrives with the cable out');
    m.usb.plug(true);
    assert.equal(runUntil(m, m.micros() / 1000 + 1500, () => m.usb.state() === 'ready' && text.length > before + 20), 'ok');
    assert.equal(m.usb.state(), 'ready');
    assert.match(text.slice(before), /tick \d+\r\n/);
  });
}

test('real firmware: a chip reset drops the USB device, and it comes back by itself', { skip }, () => {
  let text = '';
  const m = RP.createMachine({ onSerial: (port, b) => { text += String.fromCharCode(b); } });
  m.load(build('UsbSerial', 'picosdk'));
  assert.equal(runUntil(m, 1500, () => /tick 1\r\n/.test(text)), 'ok');
  m.reset({ warm: true });
  assert.equal(m.usb.state(), 'waiting');
  text = '';
  assert.equal(runUntil(m, 1500, () => /tick 1\r\n/.test(text)), 'ok');
  assert.match(text, /^usb serial is open\r\ntick 1\r\n/);
});

// MicroPython's firmware is not kept in this repository. Point RP2040_MICROPYTHON_UF2 at the official
// "Raspberry Pi Pico" UF2 from micropython.org to run this.
const MPY = process.env.RP2040_MICROPYTHON_UF2 || '';
test('MicroPython: the prompt appears over USB and runs a statement', { skip: MPY && fs.existsSync(MPY) ? false : 'set RP2040_MICROPYTHON_UF2 to the official MicroPython UF2 to run this' }, () => {
  let text = '';
  const m = RP.createMachine({ onSerial: (port, b) => { if (port === RP.SERIAL_USB) text += String.fromCharCode(b); } });
  m.load(new Uint8Array(fs.readFileSync(MPY)));
  assert.equal(runUntil(m, 3000, () => />>> $/.test(text)), 'ok');
  assert.match(text, /^MicroPython v[\d.]+ .*Raspberry Pi Pico with RP2040\r\n/);
  assert.equal(m.usb.write(Buffer.from('print(6*7, 2**100, 10/4)\r')), true);
  assert.equal(runUntil(m, 6000, () => /10\/4\)\r\n.*\r\n>>> $/.test(text)), 'ok');
  assert.match(text, /\r\n42 1267650600228229401496703205376 2\.5\r\n>>> $/);
});
