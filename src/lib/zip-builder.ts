const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeU16(buf: Uint8Array, offset: number, val: number) {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
}

function writeU32(buf: Uint8Array, offset: number, val: number) {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
  buf[offset + 2] = (val >>> 16) & 0xff;
  buf[offset + 3] = (val >>> 24) & 0xff;
}

function deduplicateZipName(rawName: string, seen: Set<string>): string {
  const clean = (rawName || 'file.pdf')
    .replace(/^\/+/, '')
    .replace(/\.\./g, '_')
    .trim() || 'file.pdf';

  const dotIdx = clean.lastIndexOf('.');
  const stem = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  const extension = dotIdx > 0 ? clean.slice(dotIdx) : '';
  let name = clean;
  for (let suffix = 2; seen.has(name.toLowerCase()); suffix++) {
    name = `${stem}_${suffix}${extension}`;
  }
  seen.add(name.toLowerCase());
  return name;
}

export function buildZipBytes(
  entries: Array<{ name: string; data: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const seenNames = new Set<string>();

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const filename = deduplicateZipName(entry.name, seenNames);
    const nameBytes = encoder.encode(filename);
    const dataBytes = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
    const crc = crc32(dataBytes);
    const size = dataBytes.length >>> 0;

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    writeU32(localHeader, 0, 0x04034b50);
    writeU16(localHeader, 4, 20); // version needed to extract (2.0)
    writeU16(localHeader, 6, 0x0800); // UTF-8 filename flag
    writeU16(localHeader, 8, 0); // Store (no compression)
    writeU16(localHeader, 10, dosTime);
    writeU16(localHeader, 12, dosDate);
    writeU32(localHeader, 14, crc);
    writeU32(localHeader, 18, size);
    writeU32(localHeader, 22, size);
    writeU16(localHeader, 26, nameBytes.length);
    writeU16(localHeader, 28, 0);
    localHeader.set(nameBytes, 30);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    writeU32(centralHeader, 0, 0x02014b50);
    writeU16(centralHeader, 4, 20); // version made by
    writeU16(centralHeader, 6, 20); // version needed
    writeU16(centralHeader, 8, 0x0800); // UTF-8 flag
    writeU16(centralHeader, 10, 0); // Store
    writeU16(centralHeader, 12, dosTime);
    writeU16(centralHeader, 14, dosDate);
    writeU32(centralHeader, 16, crc);
    writeU32(centralHeader, 20, size);
    writeU32(centralHeader, 24, size);
    writeU16(centralHeader, 28, nameBytes.length);
    writeU16(centralHeader, 30, 0); // extra field len
    writeU16(centralHeader, 32, 0); // file comment len
    writeU16(centralHeader, 34, 0); // disk number start
    writeU16(centralHeader, 36, 0); // internal attrs
    writeU32(centralHeader, 38, 0); // external attrs
    writeU32(centralHeader, 42, offset); // relative offset of local header
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralDirOffset = offset;
  let centralDirSize = 0;
  for (const part of centralParts) {
    centralDirSize += part.length;
  }

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 4, 0); // number of this disk
  writeU16(eocd, 6, 0); // disk where central dir starts
  writeU16(eocd, 8, centralParts.length);
  writeU16(eocd, 10, centralParts.length);
  writeU32(eocd, 12, centralDirSize);
  writeU32(eocd, 16, centralDirOffset);
  writeU16(eocd, 20, 0); // comment length

  const totalLen = centralDirOffset + centralDirSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of localParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  out.set(eocd, cursor);
  return out;
}
