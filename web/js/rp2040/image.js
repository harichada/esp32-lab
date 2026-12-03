/* RP2040 emulator: reading a firmware image.
 *
 * Two forms are accepted. A raw binary is the contents of flash from its first byte. A UF2 file is
 * the form the Pico's USB drive takes, and the form MicroPython is published in: a run of 512-byte
 * blocks, each naming the flash address its payload belongs at. The UF2 layout is from the
 * published UF2 specification (Microsoft, "USB Flashing Format"). */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const RP = root.RP2040 || (root.RP2040 = {});

  const UF2_BLOCK = 512, UF2_DATA_AT = 32, UF2_MAX_PAYLOAD = 476;
  const UF2_MAGIC_0 = 0x0a324655, UF2_MAGIC_1 = 0x9e5d5157, UF2_MAGIC_END = 0x0ab16f30;
  const UF2_FLAG_NOT_MAIN_FLASH = 0x1, UF2_FLAG_FAMILY = 0x2000;
  const FAMILY_RP2040 = 0xe48bff56;
  const FLASH_BASE = 0x10000000;

  /** @param {Uint8Array} bytes */
  function isUf2(bytes) {
    if (bytes.length < UF2_BLOCK || bytes.length % UF2_BLOCK) return false;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return v.getUint32(0, true) === UF2_MAGIC_0 && v.getUint32(4, true) === UF2_MAGIC_1;
  }

  /**
   * Turn a firmware file into the bytes of flash. Throws with a plain reason when the file is not one
   * this board can run. @param {Uint8Array} bytes @param {{ flashSize?: number }} [o]
   * @returns {{ flash: Uint8Array, used: number, format: 'uf2' | 'bin' }} used: one past the last byte written
   */
  function readImage(bytes, o) {
    const flashSize = (o && o.flashSize) || 2 * 1024 * 1024;
    if (!bytes || !bytes.length) throw new Error('The firmware file is empty.');
    if (!isUf2(bytes)) {
      if (bytes.length > flashSize) throw new Error('The firmware is larger than the board’s ' + (flashSize >> 20) + ' MB of flash.');
      return { flash: bytes, used: bytes.length, format: 'bin' };
    }
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const flash = new Uint8Array(flashSize).fill(0xff);
    let used = 0, blocks = 0;
    for (let at = 0; at < bytes.length; at += UF2_BLOCK) {
      if (v.getUint32(at, true) !== UF2_MAGIC_0 || v.getUint32(at + 4, true) !== UF2_MAGIC_1 || v.getUint32(at + UF2_BLOCK - 4, true) !== UF2_MAGIC_END) {
        throw new Error('The UF2 file is damaged: block ' + at / UF2_BLOCK + ' has the wrong markers.');
      }
      const flags = v.getUint32(at + 8, true), addr = v.getUint32(at + 12, true), size = v.getUint32(at + 16, true), family = v.getUint32(at + 28, true);
      if (flags & UF2_FLAG_NOT_MAIN_FLASH) continue;         // a comment block: not for the flash
      if ((flags & UF2_FLAG_FAMILY) && family !== FAMILY_RP2040) throw new Error('This UF2 file was built for a different chip, not the RP2040.');
      if (size > UF2_MAX_PAYLOAD) throw new Error('The UF2 file is damaged: block ' + at / UF2_BLOCK + ' claims more data than a block holds.');
      const off = addr - FLASH_BASE;
      if (addr < FLASH_BASE || off + size > flashSize) throw new Error('The UF2 file writes outside the board’s ' + (flashSize >> 20) + ' MB of flash.');
      flash.set(bytes.subarray(at + UF2_DATA_AT, at + UF2_DATA_AT + size), off);
      used = Math.max(used, off + size);
      blocks++;
    }
    if (!blocks) throw new Error('The UF2 file holds nothing for the flash.');
    return { flash: flash.subarray(0, used), used: used, format: 'uf2' };
  }

  RP.readImage = readImage;
  RP.isUf2 = isUf2;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = RP;
})(typeof window !== 'undefined' ? window : globalThis);
