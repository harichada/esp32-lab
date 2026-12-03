/* RP2040 emulator: the Cortex-M0+ processor core.
 *
 * Written from the ARMv6-M Architecture Reference Manual (ARM DDI 0419): the Thumb instruction
 * encodings of chapter A5/A6, the exception model of chapter B1, and the cycle counts in the
 * Cortex-M0+ Technical Reference Manual (table 3-1). No third-party emulator code.
 *
 * What is modelled: every ARMv6-M instruction, the flags, both stack pointers, PRIMASK and CONTROL,
 * exception entry and return with priorities and nesting, level-sensitive interrupt lines, WFI and WFE sleep,
 * and HardFault escalation and lockup. Not modelled: unprivileged mode restrictions (CONTROL.nPRIV is
 * stored but not enforced) and the memory protection unit. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const EXC = { RESET: 1, NMI: 2, HARDFAULT: 3, SVCALL: 11, PENDSV: 14, SYSTICK: 15, IRQ0: 16 };
  const EXC_COUNT = 48;                 // 16 system exceptions and 32 interrupt lines
  const THREAD_PRIORITY = 4;            // lower than any configurable priority (0..3)
  const ENTRY_CYCLES = 15, RETURN_CYCLES = 15;

  /**
   * @param {{ read8: (a: number) => number, read16: (a: number) => number, read32: (a: number) => number,
   *           write8: (a: number, v: number) => void, write16: (a: number, v: number) => void, write32: (a: number, v: number) => void }} bus
   * @param {{ next: number, fire: (now: number) => void }} clock
   */
  function createCpu(bus, clock) {
    const r = new Uint32Array(16);
    let N = 0, Z = 0, C = 0, V = 0;
    let ipsr = 0, primask = 0, control = 0;
    /** The stack pointer that is not in r[13] right now. */
    let otherSp = 0, usingPsp = false;
    const pending = new Uint8Array(EXC_COUNT), active = new Uint8Array(EXC_COUNT), enabled = new Uint8Array(EXC_COUNT);
    const prio = new Int8Array(EXC_COUNT), line = new Uint8Array(32);
    let dirty = true, nextExc = 0, wake = false;
    let sleeping = false, lockup = false, vtor = 0;
    /** The event register: WFE passes straight through once when it is set. */
    let event = 0;
    /** Address of the instruction being executed, for a fault raised part-way through it. */
    let current = 0;
    /** Set by the host to make run() return at once, for a reset that must not let another instruction through. */
    let halted = false;
    /** @type {((imm: number) => boolean) | null} */ let onBreak = null;

    function resetState() {
      r.fill(0); N = Z = C = V = 0; ipsr = 0; primask = 0; control = 0; otherSp = 0; usingPsp = false;
      pending.fill(0); active.fill(0); enabled.fill(0); prio.fill(0); line.fill(0);
      for (let n = 0; n < EXC.IRQ0; n++) enabled[n] = 1;       // system exceptions cannot be disabled
      prio[EXC.NMI] = -2; prio[EXC.HARDFAULT] = -1;
      dirty = true; nextExc = 0; wake = false; sleeping = false; lockup = false; vtor = 0; event = 0;
    }

    /** @param {boolean} toPsp */
    function switchSp(toPsp) {
      if (toPsp === usingPsp) return;
      const t = r[13]; r[13] = otherSp; otherSp = t; usingPsp = toPsp;
    }
    /** The priority the processor is running at: the highest of the active exceptions, or thread level. @param {boolean} masked count PRIMASK */
    function execPriority(masked) {
      let p = THREAD_PRIORITY;
      for (let n = 2; n < EXC_COUNT; n++) if (active[n] && prio[n] < p) p = prio[n];
      if (masked && primask && p > 0) p = 0;
      return p;
    }
    /** Decide which pending exception, if any, is taken next, and whether a sleeping core wakes. */
    function scan() {
      dirty = false;
      let limit = execPriority(true), best = 0;
      const bare = execPriority(false);
      wake = false;
      for (let n = 2; n < EXC_COUNT; n++) {
        if (!pending[n] || !enabled[n]) continue;
        if (prio[n] < bare) wake = true;                     // WFI wakes even when PRIMASK holds the handler back
        if (prio[n] < limit) { limit = prio[n]; best = n; }  // equal priorities: the lower exception number wins
      }
      nextExc = best;
    }
    /** @param {number} n */
    function pend(n) { pending[n] = 1; dirty = true; }

    /** A fault. In HardFault or NMI already, there is nowhere left to go: the core locks up. @param {number} at address of the faulting instruction */
    function hardFault(at) {
      if (active[EXC.HARDFAULT] || active[EXC.NMI]) { lockup = true; return; }
      r[15] = at;
      pend(EXC.HARDFAULT);
    }

    /** @param {number} n */
    function enter(n) {
      const aligned = (r[13] >>> 2) & 1, sp = ((r[13] - 0x20) & ~4) >>> 0;
      const psr = ((N << 31) | (Z << 30) | (C << 29) | (V << 28) | (1 << 24) | (aligned << 9) | ipsr) >>> 0;
      let vector = 0;
      try {
        // The vector is read first, so a fault here leaves the processor's state as it was.
        vector = bus.read32((vtor + 4 * n) >>> 0);
        bus.write32(sp, r[0]); bus.write32(sp + 4, r[1]); bus.write32(sp + 8, r[2]); bus.write32(sp + 12, r[3]);
        bus.write32(sp + 16, r[12]); bus.write32(sp + 20, r[14]); bus.write32(sp + 24, r[15]); bus.write32(sp + 28, psr);
      } catch (e) {
        if (e !== RP.BUS_FAULT) throw e;
        // The frame could not be written: usually a stack that has run off the end of RAM. For an ordinary
        // exception that is a HardFault. For HardFault or NMI itself there is nowhere left to go.
        if (n === EXC.HARDFAULT || n === EXC.NMI) lockup = true; else pend(EXC.HARDFAULT);
        return;
      }
      r[13] = sp;
      r[14] = ipsr ? 0xfffffff1 : (usingPsp ? 0xfffffffd : 0xfffffff9);
      ipsr = n;
      switchSp(false);                                       // handlers run on the main stack
      active[n] = 1; pending[n] = 0; dirty = true; sleeping = false;
      current = r[15];
      r[15] = vector & ~1;
      if (!(vector & 1)) hardFault(r[15]);                   // a vector without the Thumb bit
    }
    /** @param {number} excReturn the value loaded into the PC in handler mode */
    function leave(excReturn) {
      const kind = excReturn & 0xf, was = ipsr;
      if (kind !== 0x1 && kind !== 0x9 && kind !== 0xd) { hardFault(r[15]); return; }
      active[was] = 0;
      switchSp(kind === 0xd);
      control = kind === 0xd ? control | 2 : control & ~2;
      const f = r[13];
      r[0] = bus.read32(f); r[1] = bus.read32(f + 4); r[2] = bus.read32(f + 8); r[3] = bus.read32(f + 12);
      r[12] = bus.read32(f + 16); r[14] = bus.read32(f + 20);
      const pc = bus.read32(f + 24), psr = bus.read32(f + 28);
      r[13] = ((f + 0x20) | (((psr >>> 9) & 1) << 2)) >>> 0;
      N = psr >>> 31; Z = (psr >>> 30) & 1; C = (psr >>> 29) & 1; V = (psr >>> 28) & 1;
      ipsr = psr & 0x3f;
      r[15] = pc & ~1;
      // A level-sensitive line that is still asserted pends its interrupt again.
      if (was >= EXC.IRQ0 && line[was - EXC.IRQ0]) pending[was] = 1;
      dirty = true;
      event = 1;                                             // returning from an exception is an event for WFE
    }

    /** Branch from BX, BLX or POP: an exception return in handler mode, otherwise the Thumb bit must be set. @param {number} target @param {number} at */
    function interwork(target, at) {
      if (ipsr && (target >>> 28) === 0xf) { leave(target); return RETURN_CYCLES; }
      if (!(target & 1)) { hardFault(at); return 1; }
      r[15] = target & ~1;
      return 2;
    }
    /** @param {number} v */
    function nz(v) { N = v >>> 31; Z = v === 0 ? 1 : 0; return v; }
    /** a + b + carry, setting all four flags. @param {number} a @param {number} b @param {number} carry */
    function add(a, b, carry) {
      const sum = a + b + carry, res = sum >>> 0;
      C = sum > 0xffffffff ? 1 : 0;
      V = ((~(a ^ b) & (a ^ res)) >>> 31) & 1;
      N = res >>> 31; Z = res === 0 ? 1 : 0;
      return res;
    }
    /** @param {number} a @param {number} b */
    const sub = (a, b) => add(a, (~b) >>> 0, 1);
    /** @param {number} cond */
    function test(cond) {
      switch (cond >> 1) {
        case 0: return (Z === 1) === !(cond & 1);
        case 1: return (C === 1) === !(cond & 1);
        case 2: return (N === 1) === !(cond & 1);
        case 3: return (V === 1) === !(cond & 1);
        case 4: return (C === 1 && Z === 0) === !(cond & 1);
        case 5: return (N === V) === !(cond & 1);
        case 6: return (Z === 0 && N === V) === !(cond & 1);
        default: return true;
      }
    }
    /** @param {number} sysm */
    function readSpecial(sysm) {
      if (sysm < 8) {
        let v = 0;
        if (sysm & 1) v |= ipsr;
        if (!(sysm & 4)) v |= (N << 31) | (Z << 30) | (C << 29) | (V << 28);
        return v >>> 0;                                      // the execution bits (EPSR) read as zero
      }
      if (sysm === 8) return usingPsp ? otherSp : r[13];
      if (sysm === 9) return usingPsp ? r[13] : otherSp;
      if (sysm === 16) return primask;
      if (sysm === 20) return ipsr ? control & ~2 : control;   // the stack choice reads as zero in a handler
      return 0;
    }
    /** @param {number} sysm @param {number} v */
    function writeSpecial(sysm, v) {
      if (sysm < 4) { N = v >>> 31; Z = (v >>> 30) & 1; C = (v >>> 29) & 1; V = (v >>> 28) & 1; }
      else if (sysm === 8) { if (usingPsp) otherSp = v & ~3; else r[13] = v & ~3; }
      else if (sysm === 9) { if (usingPsp) r[13] = v & ~3; else otherSp = v & ~3; }
      else if (sysm === 16) { primask = v & 1; dirty = true; }
      else if (sysm === 20) {
        control = (control & ~1) | (v & 1);
        if (!ipsr) { control = (control & ~2) | (v & 2); switchSp(!!(v & 2)); }   // the stack choice only changes in thread mode
      }
    }

    /** Execute one instruction. Returns the cycles it took. */
    function exec() {
      const at = r[15];
      current = at;
      const op = bus.read16(at);
      r[15] = at + 2;
      const pcv = (at + 4) >>> 0;                            // what the instruction sees when it reads the PC
      switch (op >>> 12) {
        case 0x0: case 0x1: {
          const kind = (op >>> 11) & 3, rd = op & 7, rm = (op >>> 3) & 7;
          if (kind < 3) {
            const imm = (op >>> 6) & 31, v = r[rm];
            if (kind === 0) {                                // LSLS, or MOVS when the shift is zero
              if (imm) { C = (v >>> (32 - imm)) & 1; r[rd] = v << imm; } else r[rd] = v;
            } else if (kind === 1) {                         // LSRS: a shift of 0 means 32
              if (imm) { C = (v >>> (imm - 1)) & 1; r[rd] = v >>> imm; } else { C = v >>> 31; r[rd] = 0; }
            } else {                                         // ASRS: a shift of 0 means 32
              if (imm) { C = (v >>> (imm - 1)) & 1; r[rd] = v >> imm; } else { C = v >>> 31; r[rd] = v >> 31; }
            }
            nz(r[rd]);
            return 1;
          }
          const rn = rm, b = op & 0x400 ? (op >>> 6) & 7 : r[(op >>> 6) & 7];
          r[rd] = op & 0x200 ? sub(r[rn], b) : add(r[rn], b, 0);
          return 1;
        }
        case 0x2: case 0x3: {
          const rd = (op >>> 8) & 7, imm = op & 0xff, kind = (op >>> 11) & 3;
          if (kind === 0) { r[rd] = imm; nz(imm); }          // MOVS
          else if (kind === 1) sub(r[rd], imm);              // CMP
          else if (kind === 2) r[rd] = add(r[rd], imm, 0);   // ADDS
          else r[rd] = sub(r[rd], imm);                      // SUBS
          return 1;
        }
        case 0x4: {
          if (!(op & 0x800)) {
            if (!(op & 0x400)) return dataProcessing(op);
            return special(op, at, pcv);
          }
          r[(op >>> 8) & 7] = bus.read32(((pcv & ~3) + (op & 0xff) * 4) >>> 0);   // LDR from a literal
          return 2;
        }
        case 0x5: {
          const addr = (r[(op >>> 3) & 7] + r[(op >>> 6) & 7]) >>> 0, rt = op & 7;
          switch ((op >>> 9) & 7) {
            case 0: bus.write32(addr, r[rt]); break;
            case 1: bus.write16(addr, r[rt] & 0xffff); break;
            case 2: bus.write8(addr, r[rt] & 0xff); break;
            case 3: r[rt] = (bus.read8(addr) << 24) >> 24; break;
            case 4: r[rt] = bus.read32(addr); break;
            case 5: r[rt] = bus.read16(addr); break;
            case 6: r[rt] = bus.read8(addr); break;
            default: r[rt] = (bus.read16(addr) << 16) >> 16;
          }
          return 2;
        }
        case 0x6: {
          const addr = (r[(op >>> 3) & 7] + ((op >>> 6) & 31) * 4) >>> 0;
          if (op & 0x800) r[op & 7] = bus.read32(addr); else bus.write32(addr, r[op & 7]);
          return 2;
        }
        case 0x7: {
          const addr = (r[(op >>> 3) & 7] + ((op >>> 6) & 31)) >>> 0;
          if (op & 0x800) r[op & 7] = bus.read8(addr); else bus.write8(addr, r[op & 7] & 0xff);
          return 2;
        }
        case 0x8: {
          const addr = (r[(op >>> 3) & 7] + ((op >>> 6) & 31) * 2) >>> 0;
          if (op & 0x800) r[op & 7] = bus.read16(addr); else bus.write16(addr, r[op & 7] & 0xffff);
          return 2;
        }
        case 0x9: {
          const addr = (r[13] + (op & 0xff) * 4) >>> 0, rt = (op >>> 8) & 7;
          if (op & 0x800) r[rt] = bus.read32(addr); else bus.write32(addr, r[rt]);
          return 2;
        }
        case 0xa:
          r[(op >>> 8) & 7] = ((op & 0x800 ? r[13] : pcv & ~3) + (op & 0xff) * 4) >>> 0;   // ADD from SP, or ADR
          return 1;
        case 0xb: return misc(op, at);
        case 0xc: {
          const rn = (op >>> 8) & 7, list = op & 0xff;
          let addr = r[rn], n = 0;
          if (!list) { hardFault(at); return 1; }
          if (op & 0x800) {                                  // LDMIA: no write-back when the base is in the list
            for (let i = 0; i < 8; i++) if (list & (1 << i)) { r[i] = bus.read32(addr); addr = (addr + 4) >>> 0; n++; }
            if (!(list & (1 << rn))) r[rn] = addr;
          } else {
            for (let i = 0; i < 8; i++) if (list & (1 << i)) { bus.write32(addr, r[i]); addr = (addr + 4) >>> 0; n++; }
            r[rn] = addr;
          }
          return 1 + n;
        }
        case 0xd: {
          const cond = (op >>> 8) & 15;
          if (cond === 14) { hardFault(at); return 1; }      // UDF
          if (cond === 15) {                                 // SVC: taken at once, or a fault if it cannot be
            if (execPriority(true) <= prio[EXC.SVCALL]) hardFault(at); else pend(EXC.SVCALL);
            return 1;
          }
          if (!test(cond)) return 1;
          r[15] = pcv + (((op & 0xff) << 24) >> 23);
          return 2;
        }
        case 0xe:
          if (op & 0x800) { hardFault(at); return 1; }       // a 32-bit prefix that ARMv6-M does not have
          r[15] = pcv + (((op & 0x7ff) << 21) >> 20);        // B
          return 2;
        default: return wide(op, at, pcv);
      }
    }

    /** @param {number} op */
    function dataProcessing(op) {
      const rd = op & 7, a = r[rd], b = r[(op >>> 3) & 7];
      switch ((op >>> 6) & 15) {
        case 0: r[rd] = nz((a & b) >>> 0); break;
        case 1: r[rd] = nz((a ^ b) >>> 0); break;
        case 2: { const n = b & 0xff; if (n) { if (n < 32) { C = (a >>> (32 - n)) & 1; r[rd] = a << n; } else { C = n === 32 ? a & 1 : 0; r[rd] = 0; } } nz(r[rd]); break; }
        case 3: { const n = b & 0xff; if (n) { if (n < 32) { C = (a >>> (n - 1)) & 1; r[rd] = a >>> n; } else { C = n === 32 ? a >>> 31 : 0; r[rd] = 0; } } nz(r[rd]); break; }
        case 4: { const n = b & 0xff; if (n) { if (n < 32) { C = (a >>> (n - 1)) & 1; r[rd] = a >> n; } else { C = a >>> 31; r[rd] = a >> 31; } } nz(r[rd]); break; }
        case 5: r[rd] = add(a, b, C); break;
        case 6: r[rd] = add(a, (~b) >>> 0, C); break;
        case 7: { const n = b & 0xff; if (n) { const s = n & 31; if (s) r[rd] = (a >>> s) | (a << (32 - s)); C = r[rd] >>> 31; } nz(r[rd]); break; }
        case 8: nz((a & b) >>> 0); break;
        case 9: r[rd] = sub(0, b); break;
        case 10: sub(a, b); break;
        case 11: add(a, b, 0); break;
        case 12: r[rd] = nz((a | b) >>> 0); break;
        case 13: r[rd] = nz(Math.imul(a, b) >>> 0); break;
        case 14: r[rd] = nz((a & ~b) >>> 0); break;
        default: r[rd] = nz((~b) >>> 0);
      }
      return 1;
    }

    /** ADD, CMP and MOV on any register, and BX / BLX. @param {number} op @param {number} at @param {number} pcv */
    function special(op, at, pcv) {
      const rm = (op >>> 3) & 15, rd = (op & 7) | ((op >>> 4) & 8), kind = (op >>> 8) & 3;
      const b = rm === 15 ? pcv : r[rm];
      if (kind === 3) {
        if (op & 0x80) r[14] = (at + 2) | 1;                 // BLX
        return interwork(b, at);
      }
      if (kind === 1) { sub(rd === 15 ? pcv : r[rd], b); return 1; }
      const v = kind === 0 ? ((rd === 15 ? pcv : r[rd]) + b) >>> 0 : b;
      if (rd === 15) { r[15] = v & ~1; return 2; }
      r[rd] = rd === 13 ? v & ~3 : v;                        // the stack pointer's low two bits are always zero
      return 1;
    }

    /** @param {number} op @param {number} at */
    function misc(op, at) {
      switch ((op >>> 8) & 15) {
        case 0x0: r[13] = op & 0x80 ? r[13] - (op & 0x7f) * 4 : r[13] + (op & 0x7f) * 4; return 1;
        case 0x2: {
          const v = r[(op >>> 3) & 7], rd = op & 7;
          switch ((op >>> 6) & 3) {
            case 0: r[rd] = (v << 16) >> 16; break;          // SXTH
            case 1: r[rd] = (v << 24) >> 24; break;          // SXTB
            case 2: r[rd] = v & 0xffff; break;               // UXTH
            default: r[rd] = v & 0xff;                       // UXTB
          }
          return 1;
        }
        case 0x4: case 0x5: {                                // PUSH
          let n = 0, list = op & 0xff;
          if (op & 0x100) list |= 0x4000;
          for (let i = 0; i < 15; i++) if (list & (1 << i)) n++;
          if (!n) { hardFault(at); return 1; }
          let addr = (r[13] - 4 * n) >>> 0;
          r[13] = addr;
          for (let i = 0; i < 15; i++) if (list & (1 << i)) { bus.write32(addr, r[i]); addr = (addr + 4) >>> 0; }
          return 1 + n;
        }
        case 0x6:
          if ((op & 0xffef) === 0xb662) { primask = (op >>> 4) & 1; dirty = true; return 1; }   // CPSIE i / CPSID i
          hardFault(at); return 1;
        case 0xa: {
          const v = r[(op >>> 3) & 7], rd = op & 7;
          switch ((op >>> 6) & 3) {
            case 0: r[rd] = ((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24); return 1;   // REV
            case 1: r[rd] = ((v & 0x00ff00ff) << 8) | ((v >>> 8) & 0x00ff00ff); return 1;                             // REV16
            case 3: r[rd] = ((((v & 0xff) << 8) | ((v >>> 8) & 0xff)) << 16) >> 16; return 1;                         // REVSH
            default: hardFault(at); return 1;
          }
        }
        case 0xc: case 0xd: {                                // POP
          let addr = r[13], n = 0;
          const list = op & 0xff;
          if (!list && !(op & 0x100)) { hardFault(at); return 1; }
          for (let i = 0; i < 8; i++) if (list & (1 << i)) { r[i] = bus.read32(addr); addr = (addr + 4) >>> 0; n++; }
          if (op & 0x100) {
            const target = bus.read32(addr);
            r[13] = addr + 4;
            return 1 + n + interwork(target, at);
          }
          r[13] = addr;
          return 1 + n;
        }
        case 0xe:                                            // BKPT: a host hook may take it, otherwise it is a fault
          if (onBreak && onBreak(op & 0xff)) return 1;
          hardFault(at); return 1;
        case 0xf:
          if (op & 0xf) { hardFault(at); return 1; }         // IT does not exist in ARMv6-M
          switch ((op >>> 4) & 15) {
            case 3: sleeping = true; break;                  // WFI
            case 2: if (event) event = 0; else sleeping = true; break;   // WFE: sleep unless an event is already waiting
            case 4: event = 1; break;                        // SEV
            default:                                         // NOP and YIELD
          }
          return 1;
        default: hardFault(at); return 1;
      }
    }

    /** The 32-bit instructions: BL, MSR, MRS, and the barriers. @param {number} op @param {number} at @param {number} pcv */
    function wide(op, at, pcv) {
      const lo = bus.read16(at + 2);
      r[15] = at + 4;
      if ((op & 0xf800) === 0xf000 && (lo & 0xd000) === 0xd000) {          // BL
        const s = (op >>> 10) & 1, i1 = 1 - (((lo >>> 13) & 1) ^ s), i2 = 1 - (((lo >>> 11) & 1) ^ s);
        const imm = (s << 24) | (i1 << 23) | (i2 << 22) | ((op & 0x3ff) << 12) | ((lo & 0x7ff) << 1);
        r[14] = (at + 4) | 1;
        r[15] = pcv + ((imm << 7) >> 7);
        return 3;
      }
      if ((op & 0xfff0) === 0xf380 && (lo & 0xff00) === 0x8800) { writeSpecial(lo & 0xff, r[op & 15]); return 3; }   // MSR
      if (op === 0xf3ef && (lo & 0xf000) === 0x8000) { r[(lo >>> 8) & 15] = readSpecial(lo & 0xff); return 3; }      // MRS
      if (op === 0xf3bf && (lo & 0xff00) === 0x8f00) return 3;             // DSB, DMB, ISB: nothing to wait for
      hardFault(at);
      return 1;
    }

    const cpu = {
      /** r[0..12], r[13] the active stack pointer, r[14] the link register, r[15] the address of the next instruction. */
      r: r, EXC: EXC,
      /** Cycles run since reset. */
      cycles: 0,
      /** Start as the hardware does: stack pointer and entry point from the vector table. @param {number} [vectorTable] */
      reset(vectorTable) {
        resetState();
        cpu.cycles = 0;
        vtor = (vectorTable || 0) >>> 0;
        r[13] = bus.read32(vtor) & ~3;
        const entry = bus.read32(vtor + 4);
        r[15] = entry & ~1;
        r[14] = 0xffffffff;
        if (!(entry & 1)) lockup = true;                     // a reset vector without the Thumb bit cannot run
      },
      /** Run until the cycle counter reaches a limit. Sleep (WFI) skips ahead to the next clock event. @param {number} limit */
      run(limit) {
        halted = false;
        while (cpu.cycles < limit && !lockup && !halted) {
          if (cpu.cycles >= clock.next) clock.fire(cpu.cycles);
          if (dirty) scan();
          try {
            if (nextExc) { enter(nextExc); cpu.cycles += ENTRY_CYCLES; continue; }
            if (sleeping) {
              if (wake) sleeping = false;
              else { cpu.cycles = Math.min(limit, clock.next > cpu.cycles ? clock.next : limit); continue; }
            }
            cpu.cycles += exec();
          } catch (e) {
            if (e !== RP.BUS_FAULT) throw e;
            hardFault(current);
            cpu.cycles += 1;
          }
        }
        return cpu.cycles;
      },
      /** Make run() return before the next instruction. */
      halt() { halted = true; },
      /** Execute exactly one instruction, or take one exception. For tests and single-stepping. */
      step() {
        if (lockup) return 0;
        if (dirty) scan();
        try {
          if (nextExc) { enter(nextExc); cpu.cycles += ENTRY_CYCLES; return ENTRY_CYCLES; }
          const n = exec();
          cpu.cycles += n;
          return n;
        } catch (e) {
          if (e !== RP.BUS_FAULT) throw e;
          hardFault(current);
          return 1;
        }
      },
      /** Drive an interrupt line. The lines are level-sensitive. @param {number} irq 0..31 @param {boolean} on */
      setIrq(irq, on) { line[irq] = on ? 1 : 0; if (on && !pending[EXC.IRQ0 + irq]) pend(EXC.IRQ0 + irq); },
      /** @param {number} n exception number */
      pend: pend,
      /** @param {number} n */
      unpend(n) { pending[n] = 0; dirty = true; },
      /** @param {number} n */
      isPending: (n) => !!pending[n],
      /** @param {number} n */
      isActive: (n) => !!active[n],
      /** @param {number} n @param {boolean} on */
      enable(n, on) { enabled[n] = on ? 1 : 0; dirty = true; },
      /** @param {number} n */
      isEnabled: (n) => !!enabled[n],
      /** @param {number} n @param {number} level 0 (highest) to 3 */
      setPriority(n, level) { if (n > EXC.HARDFAULT) { prio[n] = level & 3; dirty = true; } },
      /** @param {number} n */
      priority: (n) => prio[n],
      /** The pending exception that would be taken next, for ICSR.VECTPENDING. */
      highestPending() { let best = 0, p = 99; for (let n = 2; n < EXC_COUNT; n++) if (pending[n] && enabled[n] && prio[n] < p) { p = prio[n]; best = n; } return best; },
      get vtor() { return vtor; }, set vtor(v) { vtor = v >>> 0; },
      get ipsr() { return ipsr; },
      get primask() { return primask; },
      get control() { return control; },
      get sleeping() { return sleeping; },
      get lockup() { return lockup; },
      get msp() { return usingPsp ? otherSp : r[13]; },
      get psp() { return usingPsp ? r[13] : otherSp; },
      flags: () => ({ n: N, z: Z, c: C, v: V }),
      /** For tests: set the flags directly. @param {number} n @param {number} z @param {number} c @param {number} v */
      setFlags(n, z, c, v) { N = n; Z = z; C = c; V = v; },
      /** A host hook for BKPT. Return true to swallow the breakpoint. @param {((imm: number) => boolean) | null} fn */
      onBreak(fn) { onBreak = fn; },
      /** Run a BX to this address, as a host routine returning to its caller does. @param {number} target */
      branch(target) { return interwork(target, r[15]); },
    };
    resetState();
    return cpu;
  }

  RP.createCpu = createCpu;
  RP.EXC = EXC;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
