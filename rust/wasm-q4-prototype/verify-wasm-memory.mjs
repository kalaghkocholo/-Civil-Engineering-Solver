import { readFile } from "node:fs/promises";

const filePath = process.argv[2];
if (!filePath) {
  throw new Error("Usage: node verify-wasm-memory.mjs <module.wasm>");
}

const bytes = new Uint8Array(await readFile(filePath));
const magic = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
if (bytes.length < magic.length || magic.some((value, index) => bytes[index] !== value)) {
  throw new Error("Input is not a valid WebAssembly v1 module.");
}

let offset = 8;
let memoryCount = 0;
const expectedMaximumPages = 8_192; // 512 MiB / 64 KiB per WASM page

function readU32Leb(limit) {
  let value = 0;
  let shift = 0;
  while (offset < limit && shift <= 28) {
    const byte = bytes[offset++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return value >>> 0;
    shift += 7;
  }
  throw new Error("Malformed or unsupported WebAssembly LEB128 integer.");
}

while (offset < bytes.length) {
  const sectionId = bytes[offset++];
  const sectionSize = readU32Leb(bytes.length);
  const sectionEnd = offset + sectionSize;
  if (sectionEnd > bytes.length) throw new Error("WebAssembly section exceeds the file boundary.");

  if (sectionId === 5) {
    const count = readU32Leb(sectionEnd);
    memoryCount += count;
    for (let index = 0; index < count; index++) {
      const flags = readU32Leb(sectionEnd);
      if ((flags & 0x04) !== 0) throw new Error("WASM memory64 is not supported by this Q4 build.");
      const initialPages = readU32Leb(sectionEnd);
      const maximumPages = (flags & 0x01) !== 0 ? readU32Leb(sectionEnd) : null;
      if (maximumPages !== expectedMaximumPages) {
        throw new Error(`Expected a 512 MiB WASM memory maximum (8192 pages), found ${maximumPages ?? "no maximum"}.`);
      }
      if (initialPages > maximumPages) {
        throw new Error("WASM initial memory exceeds its configured maximum.");
      }
    }
    if (offset !== sectionEnd) throw new Error("Unexpected trailing bytes in the WASM memory section.");
  }
  offset = sectionEnd;
}

if (memoryCount !== 1) {
  throw new Error(`Expected exactly one defined WASM memory, found ${memoryCount}.`);
}

console.log("Verified Rust Q4 WASM linear-memory maximum: 512 MiB (8192 pages).");
