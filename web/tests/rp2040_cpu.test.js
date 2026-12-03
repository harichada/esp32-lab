// The RP2040 emulator's processor core, bus, clock, and core registers.
// The opcodes below are written out as the assembler produces them, not built by a helper, so the
// decoder is checked against known encodings and not against a second copy of its own logic.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/rp2040/bus.js');
require('../js/rp2040/cpu.js');
const RP = require('../js/rp2040/ppb.js');

const VT = 0x20000000, CODE = 0x20000400, STACK = 0x20002000;
const HANG = 0xe7fe;      // b .

/** A machine with a vector table in RAM. Handlers are addresses of code placed with at(). */
function machine(program, o) {
  const opt = o || {};
  const clock = RP.createClock(), bus = RP.createBus(), cpu = RP.createCpu(bus, clock);
  const ppb = RP.createPpb(bus, cpu, clock, { referenceCycles: () => 125 });
  const put = (addr, words) => words.forEach((w, i) => bus.write16(addr + i * 2, w));
  bus.write32(VT, STACK);
  bus.write32(VT + 4, CODE | 1);
  for (let n = 2; n < 48; n++) bus.write32(VT + 4 * n, (opt.vectors && opt.vectors[n] ? opt.vectors[n] : 0x20001f00) | 1);
  put(0x20001f00, [HANG]);
  put(CODE, program);
  for (const [addr, words] of Object.entries(opt.at || {})) put(+addr, words);
  cpu.reset(VT);
  return { cpu, bus, clock, ppb, put, steps(n) { for (let i = 0; i < n; i++) cpu.step(); return cpu; } };
}
const flags = (cpu) => { const f = cpu.flags(); return '' + (f.n ? 'N' : '-') + (f.z ? 'Z' : '-') + (f.c ? 'C' : '-') + (f.v ? 'V' : '-'); };

test('reset loads the stack pointer and the entry point from the vector table', () => {
  const m = machine([HANG]);
  assert.equal(m.cpu.r[13], STACK);
  assert.equal(m.cpu.r[15], CODE);
  assert.equal(m.cpu.r[14], 0xffffffff);
  assert.equal(m.cpu.ipsr, 0);
  // An entry point without the Thumb bit cannot run.
  m.bus.write32(VT + 4, CODE);
  m.cpu.reset(VT);
  assert.equal(m.cpu.lockup, true);
});

test('moves, immediates, and the shift instructions set the flags the manual says', () => {
  let m = machine([0x2001, 0x3001, 0x3803, 0x2805]);       // movs r0,#1; adds r0,#1; subs r0,#3; cmp r0,#5
  m.steps(1); assert.equal(m.cpu.r[0], 1); assert.equal(flags(m.cpu), '----');
  m.steps(1); assert.equal(m.cpu.r[0], 2);
  m.steps(1); assert.equal(m.cpu.r[0], 0xffffffff); assert.equal(flags(m.cpu), 'N---');   // 2 - 3 borrows: carry clear
  m.steps(1); assert.equal(flags(m.cpu), 'N-C-');           // -1 - 5: no borrow as unsigned
  m = machine([0x0108, 0x0908, 0x1108, 0x0008]);            // lsls r0,r1,#4; lsrs r0,r1,#4; asrs r0,r1,#4; movs r0,r1
  m.cpu.r[1] = 0xf000000f;
  m.steps(1); assert.equal(m.cpu.r[0], 0x000000f0); assert.equal(flags(m.cpu), '--C-');
  m.steps(1); assert.equal(m.cpu.r[0], 0x0f000000); assert.equal(flags(m.cpu), '--C-');
  m.steps(1); assert.equal(m.cpu.r[0], 0xff000000); assert.equal(flags(m.cpu), 'N-C-');
  m.cpu.setFlags(0, 0, 1, 1);
  m.steps(1); assert.equal(m.cpu.r[0], 0xf000000f); assert.equal(flags(m.cpu), 'N-CV', 'MOVS leaves C and V alone');
  // A shift count of zero in LSRS and ASRS means 32.
  m = machine([0x0808, 0x1008]);                            // lsrs r0,r1,#32; asrs r0,r1,#32
  m.cpu.r[1] = 0x80000000;
  m.steps(1); assert.equal(m.cpu.r[0], 0); assert.equal(flags(m.cpu), '-ZC-');
  m.steps(1); assert.equal(m.cpu.r[0], 0xffffffff); assert.equal(flags(m.cpu), 'N-C-');
});

test('add and subtract: carry, borrow, and signed overflow', () => {
  const m = machine([0x1840, 0x1840, 0x1a40, 0x1c40, 0x1e40]);   // adds r0,r0,r1 x2; subs r0,r0,r1; adds r0,r0,#1; subs r0,r0,#1
  m.cpu.r[0] = 0x7fffffff; m.cpu.r[1] = 1;
  m.steps(1); assert.equal(m.cpu.r[0], 0x80000000); assert.equal(flags(m.cpu), 'N--V');
  m.cpu.r[0] = 0xffffffff;
  m.steps(1); assert.equal(m.cpu.r[0], 0); assert.equal(flags(m.cpu), '-ZC-');
  m.cpu.r[0] = 0x80000000;
  m.steps(1); assert.equal(m.cpu.r[0], 0x7fffffff); assert.equal(flags(m.cpu), '--CV');
  m.steps(1); assert.equal(m.cpu.r[0], 0x80000000); assert.equal(flags(m.cpu), 'N--V');
  m.steps(1); assert.equal(m.cpu.r[0], 0x7fffffff); assert.equal(flags(m.cpu), '--CV');
});

test('the sixteen data-processing instructions', () => {
  const run = (op, a, b, f) => { const m = machine([op]); m.cpu.r[0] = a; m.cpu.r[1] = b; if (f) m.cpu.setFlags(...f); m.steps(1); return [m.cpu.r[0], flags(m.cpu)]; };
  assert.deepEqual(run(0x4008, 0xf0f0, 0x0ff0), [0x00f0, '----']);                 // ands
  assert.deepEqual(run(0x4048, 0xff, 0xff), [0, '-Z--']);                          // eors
  assert.deepEqual(run(0x4088, 1, 31), [0x80000000, 'N---']);                      // lsls r0,r1
  assert.deepEqual(run(0x4088, 3, 32), [0, '-ZC-']);
  assert.deepEqual(run(0x4088, 3, 33), [0, '-Z--']);
  assert.deepEqual(run(0x4088, 3, 0x100, [0, 0, 1, 0]), [3, '--C-'], 'only the low byte of the count is used');
  assert.deepEqual(run(0x40c8, 0x80000000, 32), [0, '-ZC-']);                      // lsrs
  assert.deepEqual(run(0x40c8, 0x80000000, 31), [1, '----']);
  assert.deepEqual(run(0x4108, 0x80000000, 40), [0xffffffff, 'N-C-']);             // asrs
  assert.deepEqual(run(0x4148, 0xffffffff, 0, [0, 0, 1, 0]), [0, '-ZC-']);         // adcs
  assert.deepEqual(run(0x4188, 5, 3, [0, 0, 0, 0]), [1, '--C-']);                  // sbcs: 5 - 3 - 1
  assert.deepEqual(run(0x4188, 5, 3, [0, 0, 1, 0]), [2, '--C-']);
  assert.deepEqual(run(0x41c8, 0x000000f1, 4), [0x1000000f, '----']);              // rors
  assert.deepEqual(run(0x41c8, 0x80000001, 32), [0x80000001, 'N-C-']);
  assert.deepEqual(run(0x4208, 0xf0, 0x0f), [0xf0, '-Z--']);                       // tst
  assert.deepEqual(run(0x4248, 99, 1), [0xffffffff, 'N---']);                      // rsbs r0,r1,#0
  assert.deepEqual(run(0x4288, 5, 5), [5, '-ZC-']);                                // cmp
  assert.deepEqual(run(0x42c8, 1, 0xffffffff), [1, '-ZC-']);                       // cmn
  assert.deepEqual(run(0x4308, 0xf0, 0x0f), [0xff, '----']);                       // orrs
  assert.deepEqual(run(0x4348, 0x10000, 0x10000), [0, '-Z--']);                    // muls: low 32 bits
  assert.deepEqual(run(0x4348, 0xffffffff, 7), [0xfffffff9, 'N---']);
  assert.deepEqual(run(0x4388, 0xff, 0x0f), [0xf0, '----']);                       // bics
  assert.deepEqual(run(0x43c8, 0, 0), [0xffffffff, 'N---']);                       // mvns
});

test('high registers, extension, and byte reversal', () => {
  let m = machine([0x4680, 0x4641, 0x4440, 0x4540]);        // mov r8,r0; mov r1,r8; add r0,r8; cmp r0,r8
  m.cpu.r[0] = 0x1234; m.cpu.setFlags(1, 1, 1, 1);
  m.steps(2); assert.equal(m.cpu.r[8], 0x1234); assert.equal(m.cpu.r[1], 0x1234); assert.equal(flags(m.cpu), 'NZCV', 'MOV between registers leaves the flags');
  m.steps(1); assert.equal(m.cpu.r[0], 0x2468); assert.equal(flags(m.cpu), 'NZCV');
  m.steps(1); assert.equal(flags(m.cpu), '--C-');
  m = machine([0xb208, 0xb248, 0xb288, 0xb2c8, 0xba08, 0xba48, 0xbac8]);   // sxth sxtb uxth uxtb rev rev16 revsh  (r0 <- r1)
  m.cpu.r[1] = 0x1234f6f8;
  const seen = []; for (let i = 0; i < 7; i++) { m.steps(1); seen.push(m.cpu.r[0]); }
  assert.deepEqual(seen, [0xfffff6f8, 0xfffffff8, 0x0000f6f8, 0x000000f8, 0xf8f63412, 0x3412f8f6, 0xfffff8f6]);
});

test('loads and stores: word, half, byte, signed, literal, and stack-relative', () => {
  const D = 0x20001000;
  let m = machine([0x6008, 0x6808, 0x8048, 0x7848, 0x5688, 0x5e88, 0x9001, 0x9802]);
  // str r0,[r1]; ldr r0,[r1]; strh r0,[r1,#2]; ldrb r0,[r1,#1]; ldrsb r0,[r1,r2]; ldrsh r0,[r1,r2]; str r0,[sp,#4]; ldr r0,[sp,#8]
  m.cpu.r[0] = 0x11223344; m.cpu.r[1] = D; m.cpu.r[2] = 2;
  m.steps(1); assert.equal(m.bus.read32(D), 0x11223344);
  m.cpu.r[0] = 0; m.steps(1); assert.equal(m.cpu.r[0], 0x11223344);
  m.cpu.r[0] = 0xaaaa80f0; m.steps(1); assert.equal(m.bus.read32(D), 0x80f03344, 'little-endian: the half lands in the upper two bytes');
  m.steps(1); assert.equal(m.cpu.r[0], 0x33);
  m.steps(1); assert.equal(m.cpu.r[0], 0xfffffff0);
  m.steps(1); assert.equal(m.cpu.r[0], 0xffff80f0);
  m.steps(1); assert.equal(m.bus.read32(STACK + 4), 0xffff80f0);
  m.bus.write32(STACK + 8, 0xcafef00d); m.steps(1); assert.equal(m.cpu.r[0], 0xcafef00d);
  // A literal load and ADR are relative to the PC rounded down to a word.
  m = machine([0x46c0, 0x4801, 0xa001, 0xa801, 0xbeef, 0xdead]);   // nop; ldr r0,[pc,#4]; adr r0,#4; add r0,sp,#4; then the literal
  m.steps(2); assert.equal(m.cpu.r[0], 0xdeadbeef, 'at CODE+2 the PC reads CODE+6, rounded to CODE+4, plus 4');
  m.steps(1); assert.equal(m.cpu.r[0], CODE + 8 + 4);
  m.steps(1); assert.equal(m.cpu.r[0], STACK + 4);
});

test('push, pop, and the multiple load and store instructions', () => {
  let m = machine([0xb510, 0xb082, 0xb002, 0xbd10]);        // push {r4,lr}; sub sp,#8; add sp,#8; pop {r4,pc}
  m.cpu.r[4] = 0x44; m.cpu.r[14] = (CODE + 0x40) | 1;
  m.steps(1);
  assert.equal(m.cpu.r[13], STACK - 8);
  assert.deepEqual([m.bus.read32(STACK - 8), m.bus.read32(STACK - 4)], [0x44, (CODE + 0x40) | 1], 'the lowest register goes at the lowest address');
  m.steps(1); assert.equal(m.cpu.r[13], STACK - 16);
  m.steps(1); m.cpu.r[4] = 0;
  m.steps(1);
  assert.deepEqual([m.cpu.r[4], m.cpu.r[15], m.cpu.r[13]], [0x44, CODE + 0x40, STACK]);
  m = machine([0xc006, 0xc818, 0xc801]);                    // stmia r0!,{r1,r2}; ldmia r0!,{r3,r4}; ldmia r0,{r0}
  const D = 0x20001000;
  m.cpu.r[0] = D; m.cpu.r[1] = 0xa; m.cpu.r[2] = 0xb; m.bus.write32(D + 8, 0x70); m.bus.write32(D + 12, 0x71); m.bus.write32(D + 16, 0x99);
  m.steps(1); assert.deepEqual([m.bus.read32(D), m.bus.read32(D + 4), m.cpu.r[0]], [0xa, 0xb, D + 8]);
  m.steps(1); assert.deepEqual([m.cpu.r[3], m.cpu.r[4], m.cpu.r[0]], [0x70, 0x71, D + 16]);
  m.steps(1); assert.equal(m.cpu.r[0], 0x99, 'no write-back when the base register is loaded');
});

test('branches: conditional, unconditional, BL, BX and BLX', () => {
  // A loop: r0 counts down from 5, r1 sums it.  movs r0,#5; movs r1,#0; adds r1,r1,r0; subs r0,#1; bne -2; b .
  let m = machine([0x2005, 0x2100, 0x1809, 0x3801, 0xd1fc, HANG]);
  m.steps(2 + 5 * 3 + 1);
  assert.deepEqual([m.cpu.r[0], m.cpu.r[1], m.cpu.r[15]], [0, 15, CODE + 10]);
  // Every condition, against flags that make it true and then false.
  const cases = [[0xd0, [0, 1, 0, 0]], [0xd1, [0, 0, 0, 0]], [0xd2, [0, 0, 1, 0]], [0xd3, [0, 0, 0, 0]], [0xd4, [1, 0, 0, 0]], [0xd5, [0, 0, 0, 0]], [0xd6, [0, 0, 0, 1]], [0xd7, [0, 0, 0, 0]],
    [0xd8, [0, 0, 1, 0]], [0xd9, [0, 1, 1, 0]], [0xda, [1, 0, 0, 1]], [0xdb, [1, 0, 0, 0]], [0xdc, [0, 0, 0, 0]], [0xdd, [0, 1, 0, 0]]];
  for (const [op, f] of cases) {
    m = machine([(op << 8) | 0x02]); m.cpu.setFlags(...f); m.steps(1);
    assert.equal(m.cpu.r[15], CODE + 8, 'taken: ' + op.toString(16));
    const not = cases.find((c) => c[0] === (op ^ 1))[1];
    m = machine([(op << 8) | 0x02]); m.cpu.setFlags(...not); m.steps(1);
    assert.equal(m.cpu.r[15], CODE + 2, 'not taken: ' + op.toString(16));
  }
  // BL forward and back, with the return address in LR.
  m = machine([0xf000, 0xf802, 0x46c0, 0x46c0, 0x4770]);    // bl +4 (to CODE+8); nop; nop; bx lr
  m.steps(1); assert.deepEqual([m.cpu.r[15], m.cpu.r[14]], [CODE + 8, (CODE + 4) | 1]);
  m.steps(1); assert.equal(m.cpu.r[15], CODE + 4);
  m = machine([0x46c0, 0x46c0, 0xf7ff, 0xfffc]);            // bl back to CODE
  m.steps(3); assert.equal(m.cpu.r[15], CODE);
  // BLX through a register. A target without the Thumb bit is a fault.
  m = machine([0x4780, HANG]); m.cpu.r[0] = (CODE + 0x20) | 1; m.steps(1);
  assert.deepEqual([m.cpu.r[15], m.cpu.r[14]], [CODE + 0x20, (CODE + 2) | 1]);
  m = machine([0x4700]); m.cpu.r[0] = CODE + 0x20; m.steps(2);
  assert.equal(m.cpu.ipsr, 3, 'BX to an ARM-state address takes HardFault');
});

test('a function call: recursive factorial through the stack', () => {
  // fact(r0): push {r4,lr}; movs r4,r0; cmp r0,#1; bls done; subs r0,#1; bl fact; muls r0,r4; pop {r4,pc}; done: movs r0,#1; pop {r4,pc}
  const F = CODE + 0x10;
  const m = machine([0x2006, 0xf000, 0xf805, HANG], { at: { [F]: [0xb510, 0x0004, 0x2801, 0xd904, 0x3801, 0xf7ff, 0xfff9, 0x4360, 0xbd10, 0x2001, 0xbd10] } });
  // movs r0,#6; bl F   (BL at CODE+2: target = CODE+6 + 10 = F)
  m.cpu.run(m.cpu.cycles + 400);
  assert.equal(m.cpu.r[0], 720);
  assert.equal(m.cpu.r[13], STACK);
  assert.equal(m.cpu.r[15], CODE + 6);
});

test('special registers: PRIMASK, CONTROL, and the two stack pointers', () => {
  let m = machine([0xb672, 0xf3ef, 0x8010, 0xb662, 0xf3ef, 0x8110]);   // cpsid i; mrs r0,primask; cpsie i; mrs r1,primask
  m.steps(4);
  assert.deepEqual([m.cpu.r[0], m.cpu.r[1], m.cpu.primask], [1, 0, 0]);
  // Set the process stack, then switch thread mode onto it.
  m = machine([0xf380, 0x8809, 0xf381, 0x8814, 0xf3ef, 0x8208, 0xf3ef, 0x8309, 0xf3ef, 0x8414]);
  // msr psp,r0; msr control,r1; mrs r2,msp; mrs r3,psp; mrs r4,control
  m.cpu.r[0] = 0x20003000; m.cpu.r[1] = 2;
  m.steps(5);
  assert.deepEqual([m.cpu.r[13], m.cpu.r[2], m.cpu.r[3], m.cpu.r[4]], [0x20003000, STACK, 0x20003000, 2]);
  assert.deepEqual([m.cpu.msp, m.cpu.psp], [STACK, 0x20003000]);
  // APSR round trip.
  m = machine([0xf380, 0x8800, 0xf3ef, 0x8100]);            // msr apsr,r0; mrs r1,apsr
  m.cpu.r[0] = 0xa0000000; m.steps(2);
  assert.equal(flags(m.cpu), 'N-C-'); assert.equal(m.cpu.r[1], 0xa0000000);
});

test('an interrupt: stacking, the handler on the main stack, and the return', () => {
  const H = CODE + 0x100;
  // handler: movs r7,#42; bx lr
  const m = machine([0x2001, 0x2102, 0x2203, HANG], { vectors: { 16: H }, at: { [H]: [0x272a, 0x4770] } });
  m.cpu.enable(16, true);
  m.steps(1);
  m.cpu.setFlags(1, 0, 1, 0); m.cpu.r[12] = 0xc; m.cpu.r[14] = 0x77;
  m.cpu.setIrq(0, true);
  assert.equal(m.cpu.step(), 15, 'entry takes the documented cycles');
  assert.equal(m.cpu.ipsr, 16);
  assert.equal(m.cpu.r[15], H);
  assert.equal(m.cpu.r[14], 0xfffffff9, 'return to thread mode on the main stack');
  assert.equal(m.cpu.r[13], STACK - 32);
  const frame = []; for (let i = 0; i < 8; i++) frame.push(m.bus.read32(STACK - 32 + i * 4));
  assert.deepEqual(frame, [1, 0, 0, 0, 0xc, 0x77, CODE + 2, 0xa1000000], 'r0-r3, r12, lr, return address, xPSR with the Thumb bit');
  assert.equal(m.cpu.isActive(16), true); assert.equal(m.cpu.isPending(16), false);
  m.cpu.setIrq(0, false);
  m.steps(2);
  assert.deepEqual([m.cpu.ipsr, m.cpu.r[15], m.cpu.r[13], m.cpu.r[7], m.cpu.r[14]], [0, CODE + 2, STACK, 42, 0x77]);
  assert.equal(flags(m.cpu), 'N-C-', 'the flags come back from the frame');
  m.steps(2);
  assert.deepEqual([m.cpu.r[1], m.cpu.r[2]], [2, 3]);
});

test('interrupt rules: PRIMASK, priorities, nesting, a held line, and stack alignment', () => {
  const H = CODE + 0x100, H2 = CODE + 0x140;
  // Masked: stays pending. Unmasked: taken.
  let m = machine([0xb672, 0x46c0, 0xb662, 0x46c0, HANG], { vectors: { 16: H }, at: { [H]: [0x4770] } });
  m.cpu.enable(16, true);
  m.steps(1); m.cpu.setIrq(0, true);                        // raised once interrupts are masked
  m.steps(1); assert.equal(m.cpu.ipsr, 0); assert.equal(m.cpu.isPending(16), true);
  assert.equal(m.cpu.r[15], CODE + 4, 'the program carried on');
  m.steps(2); assert.equal(m.cpu.ipsr, 16);
  assert.equal(m.bus.read32(m.cpu.r[13] + 24), CODE + 6, 'taken right after CPSIE');
  // A disabled interrupt is never taken.
  m = machine([0x46c0, 0x46c0, HANG], { vectors: { 16: H }, at: { [H]: [0x4770] } });
  m.cpu.setIrq(0, true); m.steps(3); assert.equal(m.cpu.ipsr, 0);
  // Two pending: the higher priority first; equal priorities, the lower number first.
  m = machine([0x46c0, HANG], { vectors: { 16: H, 17: H2 }, at: { [H]: [0x4770], [H2]: [0x4770] } });
  m.cpu.enable(16, true); m.cpu.enable(17, true); m.cpu.setPriority(16, 2); m.cpu.setPriority(17, 1);
  m.cpu.pend(16); m.cpu.pend(17); m.steps(1); assert.equal(m.cpu.ipsr, 17);
  m.steps(2); assert.equal(m.cpu.ipsr, 16, 'the other one runs as soon as the first returns');
  m = machine([0x46c0, HANG], { vectors: { 16: H, 17: H2 }, at: { [H]: [0x4770], [H2]: [0x4770] } });
  m.cpu.enable(16, true); m.cpu.enable(17, true); m.cpu.pend(17); m.cpu.pend(16); m.steps(1); assert.equal(m.cpu.ipsr, 16);
  // Nesting: a higher priority interrupts a handler; an equal one waits.
  m = machine([0x46c0, HANG], { vectors: { 16: H, 17: H2 }, at: { [H]: [0x46c0, 0x46c0, 0x4770], [H2]: [0x4770] } });
  m.cpu.enable(16, true); m.cpu.enable(17, true); m.cpu.setPriority(16, 2); m.cpu.setPriority(17, 0);
  m.cpu.pend(16); m.steps(2);                               // in H
  m.cpu.pend(17); m.steps(1);
  assert.equal(m.cpu.ipsr, 17); assert.equal(m.cpu.r[14], 0xfffffff1, 'returning to another handler');
  assert.equal(m.cpu.r[13], STACK - 64);
  m.steps(1); assert.equal(m.cpu.ipsr, 16); assert.equal(m.cpu.r[13], STACK - 32);
  m.steps(3); assert.equal(m.cpu.ipsr, 0);
  // A line still held when the handler returns pends again.
  m = machine([0x46c0, HANG], { vectors: { 16: H }, at: { [H]: [0x3701, 0x4770] } });   // handler: adds r7,#1; bx lr
  m.cpu.enable(16, true); m.cpu.setIrq(0, true);
  m.steps(1 + 2 + 1 + 2);
  assert.equal(m.cpu.r[7], 2);
  // Entry aligns the stack to 8 bytes and the return undoes it.
  m = machine([0xb081, 0x46c0, 0x46c0, HANG], { vectors: { 16: H }, at: { [H]: [0x4770] } });   // sub sp,#4
  m.cpu.enable(16, true); m.steps(1); assert.equal(m.cpu.r[13], STACK - 4);
  m.cpu.pend(16); m.steps(1);
  assert.equal(m.cpu.r[13], STACK - 8 - 32);
  assert.equal((m.bus.read32(m.cpu.r[13] + 28) >>> 9) & 1, 1, 'the frame records that the stack was moved');
  m.steps(1); assert.equal(m.cpu.r[13], STACK - 4);
});

test('thread mode on the process stack: the frame goes on PSP and the handler runs on MSP', () => {
  const H = CODE + 0x100;
  const m = machine([0xf380, 0x8809, 0xf381, 0x8814, 0xdf05, HANG], { vectors: { 11: H }, at: { [H]: [0x466f, 0x4770] } });   // ...; svc 5 / handler: mov r7,sp; bx lr
  m.cpu.r[0] = 0x20003000; m.cpu.r[1] = 2;
  m.steps(3);                                               // msr, msr, svc
  m.steps(1);                                               // entry
  assert.equal(m.cpu.ipsr, 11);
  assert.equal(m.cpu.r[14], 0xfffffffd);
  assert.equal(m.cpu.r[13], STACK, 'the handler is on the main stack');
  assert.equal(m.cpu.psp, 0x20003000 - 32);
  assert.equal(m.bus.read32(0x20003000 - 32 + 24), CODE + 10, 'the return address is the instruction after SVC');
  m.steps(2);
  assert.deepEqual([m.cpu.ipsr, m.cpu.r[13], m.cpu.r[15], m.cpu.r[7]], [0, 0x20003000, CODE + 10, STACK]);
  assert.equal(m.cpu.control & 2, 2);
});

test('faults: undefined instructions, bad addresses, unaligned access, and lockup', () => {
  const F = CODE + 0x100;
  for (const prog of [[0xde00], [0xb100], [0xbf18], [0xe800], [0x6808], [0x6008], [0x8808]]) {   // udf; cbz; it; a Thumb-2 prefix; ldr/str to nowhere; ldrh
    const m = machine(prog.concat([HANG]), { vectors: { 3: F }, at: { [F]: [HANG] } });
    m.cpu.r[1] = prog[0] === 0x8808 ? 0x20001001 : 0x30000000;
    m.steps(2);
    assert.equal(m.cpu.ipsr, 3, 'HardFault for ' + prog[0].toString(16));
    assert.equal(m.bus.read32(m.cpu.r[13] + 24), CODE, 'the frame points at the faulting instruction');
  }
  // A fault inside the HardFault handler locks the core up.
  const m = machine([0xde00, HANG], { vectors: { 3: F }, at: { [F]: [0xde00] } });
  m.steps(3);
  assert.equal(m.cpu.lockup, true);
  assert.equal(m.cpu.step(), 0);
  // SVC with interrupts masked cannot be taken: it escalates.
  const m2 = machine([0xb672, 0xdf00, HANG], { vectors: { 3: F, 11: F + 8 }, at: { [F]: [HANG] } });
  m2.steps(3);
  assert.equal(m2.cpu.ipsr, 3);
  // BKPT faults unless the host takes it.
  const m3 = machine([0xbe07, 0x2001, HANG], { vectors: { 3: F }, at: { [F]: [HANG] } });
  let seen = -1; m3.cpu.onBreak((imm) => { seen = imm; return true; });
  m3.steps(2);
  assert.deepEqual([seen, m3.cpu.r[0], m3.cpu.ipsr], [7, 1, 0]);
});

test('a stack that runs off the end of memory: HardFault, then lockup, never a spin', () => {
  const F = CODE + 0x100;
  // The stack pointer is sent below RAM, then an interrupt arrives. Its frame cannot be written.
  const m = machine([0x4685, 0x46c0, HANG], { vectors: { 3: F, 16: F + 8 }, at: { [F]: [HANG], [F + 8]: [0x4770] } });   // mov sp,r0
  m.cpu.r[0] = 0x20000012;
  m.steps(1);
  assert.equal(m.cpu.r[13], 0x20000010, 'the stack pointer is always a multiple of four');
  m.cpu.enable(16, true); m.cpu.pend(16);
  m.cpu.run(m.cpu.cycles + 5000);
  assert.equal(m.cpu.lockup, true, 'the frame for HardFault cannot be written either');
  assert.equal(m.cpu.ipsr, 0, 'no handler was entered on a broken stack');
  const before = m.cpu.cycles;
  m.cpu.run(before + 1000);
  assert.equal(m.cpu.cycles, before, 'a locked-up core does not run');
});

test('in a handler the stack-select bit reads as zero, and BLX costs two cycles', () => {
  const H = CODE + 0x100;
  const m = machine([0xf380, 0x8809, 0xf381, 0x8814, 0xdf00, HANG], { vectors: { 11: H }, at: { [H]: [0xf3ef, 0x8714, 0x4770] } });   // handler: mrs r7,control; bx lr
  m.cpu.r[0] = 0x20003000; m.cpu.r[1] = 2;
  m.steps(5);
  assert.equal(m.cpu.r[7], 0);
  m.steps(1);
  assert.equal(m.cpu.control & 2, 2, 'and it is back after the return');
  const b = machine([0x4780, HANG]); b.cpu.r[0] = (CODE + 0x20) | 1;
  assert.equal(b.cpu.step(), 2);
});

test('a peripheral with write-1-to-clear flags gets the alias write as it arrived', () => {
  const bus = RP.createBus();
  let flags = 0b1111; const seen = [];
  bus.map(0x40054000, { read: () => flags, write: (off, v) => { flags &= ~v; }, alias: (off, kind, bits) => { seen.push([off, kind, bits]); if (kind === 3) flags &= ~bits; } }, { atomic: true });
  bus.write32(0x40057000, 0b0001);                          // CLEAR alias: only bit 0, not every flag that happened to be set
  assert.equal(flags, 0b1110);
  assert.deepEqual(seen, [[0, 3, 1]]);
});

test('WFI sleeps until an interrupt, and the clock runs events in order', () => {
  const H = CODE + 0x100;
  const m = machine([0xbf30, 0x2009, HANG], { vectors: { 16: H }, at: { [H]: [0x4770] } });   // wfi; movs r0,#9
  m.cpu.enable(16, true);
  const order = [];
  m.clock.schedule(500, () => order.push('b'));
  m.clock.schedule(200, () => order.push('a'));
  const late = m.clock.schedule(900, () => order.push('never'));
  m.clock.cancel(late);
  m.clock.schedule(1000, () => { order.push('irq'); m.cpu.pend(16); });
  m.cpu.run(800);
  assert.equal(m.cpu.sleeping, true);
  assert.equal(m.cpu.cycles, 800, 'asleep, time still passes');
  assert.deepEqual(order, ['a', 'b']);
  assert.equal(m.cpu.r[0], 0);
  m.cpu.run(1100);
  assert.deepEqual(order, ['a', 'b', 'irq']);
  assert.equal(m.cpu.sleeping, false);
  assert.equal(m.cpu.r[0], 9, 'the handler ran, then the instruction after WFI');
  // WFI wakes on a pending interrupt even when PRIMASK holds its handler back.
  const m2 = machine([0xb672, 0xbf30, 0x2009, HANG], { vectors: { 16: H }, at: { [H]: [0x4770] } });
  m2.cpu.enable(16, true);
  m2.clock.schedule(300, () => m2.cpu.pend(16));
  m2.cpu.run(600);
  assert.deepEqual([m2.cpu.r[0], m2.cpu.ipsr, m2.cpu.isPending(16)], [9, 0, true]);
});

test('the bus: memory regions, read-only flash, narrow register writes, and the atomic aliases', () => {
  const bus = RP.createBus();
  bus.loadFlash(Uint8Array.from([0x78, 0x56, 0x34, 0x12]), 0x100);
  assert.equal(bus.read32(0x10000100), 0x12345678);
  assert.equal(bus.read16(0x10000102), 0x1234);
  assert.equal(bus.read8(0x10000101), 0x56);
  assert.equal(bus.read32(0x10000000), 0xffffffff, 'erased flash');
  assert.throws(() => bus.write32(0x10000100, 0), (e) => e === RP.BUS_FAULT);
  assert.throws(() => bus.read32(0x20042000), (e) => e === RP.BUS_FAULT, 'past the end of SRAM');
  assert.throws(() => bus.read32(0x20000002), (e) => e === RP.BUS_FAULT, 'unaligned');
  assert.throws(() => bus.read32(0x40000000), (e) => e === RP.BUS_FAULT, 'no peripheral there');
  assert.throws(() => bus.loadFlash(new Uint8Array(8), 2 * 1024 * 1024 - 4));
  let reg = 0xf0, reads = 0;
  bus.map(0x40014000, { read: (off) => { reads++; return off === 4 ? reg : 0; }, write: (off, v) => { if (off === 4) reg = v; }, peek: () => reg }, { atomic: true });
  bus.write32(0x40014004, 0x0f);
  assert.equal(bus.read32(0x40014004), 0x0f);
  bus.write32(0x40016004, 0xf0); assert.equal(reg, 0xff, 'SET alias');
  bus.write32(0x40017004, 0x0f); assert.equal(reg, 0xf0, 'CLEAR alias');
  bus.write32(0x40015004, 0xff); assert.equal(reg, 0x0f, 'XOR alias');
  assert.equal(reads, 1, 'the aliases use peek, so they have no read side effects');
  bus.write8(0x40014004, 0xab); assert.equal(reg, 0xabababab, 'a byte write reaches the register repeated across the word');
  assert.equal(bus.read8(0x40014005), 0xab);
});

test('SysTick counts down, sets COUNTFLAG, reloads, and interrupts', () => {
  const H = CODE + 0x100;
  const m = machine([HANG], { vectors: { 15: H }, at: { [H]: [0x3701, 0x4770] } });   // handler: adds r7,#1; bx lr
  const CSR = 0xe000e010, RVR = 0xe000e014, CVR = 0xe000e018;
  m.bus.write32(RVR, 99);
  m.bus.write32(CVR, 0);
  m.bus.write32(CSR, 7);                                    // enable, interrupt, processor clock
  assert.equal(m.bus.read32(RVR), 99);
  m.cpu.run(50);
  const mid = m.bus.read32(CVR);
  assert.ok(mid > 40 && mid < 100, 'counting down from the reload value: ' + mid);
  assert.equal(m.cpu.r[7], 0);
  m.cpu.run(1050);
  assert.equal(m.cpu.r[7], 10, 'one interrupt every reload + 1 cycles');
  assert.equal((m.bus.read32(CSR) >>> 16) & 1, 1);
  assert.equal((m.bus.read32(CSR) >>> 16) & 1, 0, 'reading the register clears COUNTFLAG');
  // On the reference clock it ticks once a microsecond: 125 cycles here.
  m.bus.write32(CSR, 0); m.bus.write32(CVR, 0); m.cpu.r[7] = 0;
  m.bus.write32(CSR, 3);
  const t0 = m.cpu.cycles;
  m.cpu.run(t0 + 100 * 125 * 3 + 200);
  assert.equal(m.cpu.r[7], 3);
  m.bus.write32(CSR, 0);
  const frozen = m.bus.read32(CVR); m.cpu.run(m.cpu.cycles + 5000);
  assert.equal(m.bus.read32(CVR), frozen, 'stopped');
});

test('the interrupt controller and system control registers', () => {
  const m = machine([HANG]);
  const b = m.bus;
  assert.equal(b.read32(0xe000ed00), 0x410cc601);
  b.write32(0xe000e100, 0x5); assert.equal(b.read32(0xe000e100), 0x5); assert.equal(m.cpu.isEnabled(18), true);
  b.write32(0xe000e180, 0x1); assert.equal(b.read32(0xe000e100), 0x4);
  b.write32(0xe000e200, 0x4); assert.equal(m.cpu.isPending(18), true); assert.equal(b.read32(0xe000e200), 0x4);
  assert.equal((b.read32(0xe000ed04) >>> 12) & 0x1ff, 18, 'VECTPENDING');
  b.write32(0xe000e280, 0x4); assert.equal(m.cpu.isPending(18), false);
  b.write32(0xe000e404, 0xc0804000);                        // IRQ 4..7: priorities 0, 1, 2, 3
  assert.deepEqual([20, 21, 22, 23].map((n) => m.cpu.priority(n)), [0, 1, 2, 3]);
  assert.equal(b.read32(0xe000e404), 0xc0804000);
  b.write32(0xe000ed20, 0x80c00000);                        // SysTick 2, PendSV 3
  assert.deepEqual([m.cpu.priority(15), m.cpu.priority(14)], [2, 3]);
  b.write32(0xe000ed04, 1 << 28); assert.equal(m.cpu.isPending(14), true);
  b.write32(0xe000ed04, 1 << 27); assert.equal(m.cpu.isPending(14), false);
  b.write32(0xe000ed08, 0x10000100); assert.equal(m.cpu.vtor, 0x10000100);
  let resets = 0;
  const clock = RP.createClock(), bus = RP.createBus(), cpu = RP.createCpu(bus, clock);
  RP.createPpb(bus, cpu, clock, { onSystemReset: () => resets++ });
  bus.write32(0xe000ed0c, 0x00000004); assert.equal(resets, 0, 'without the key nothing happens');
  bus.write32(0xe000ed0c, 0x05fa0004); assert.equal(resets, 1);
});
