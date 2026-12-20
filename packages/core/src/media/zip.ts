// The zip container of a collection package (ADR 030), written and read by core itself so that
// neither needs the whole package in memory: the writer hands out one entry at a time, and the
// reader asks for byte ranges of the file. Entries are stored or deflated; there is no zip64, no
// encryption and no data descriptor in what is written, which is what every tool reads.
import { deflateSync, inflateSync } from 'fflate';

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_BYTES = 22;
/** What a field of 32 or 16 bits holds when the real value is in a zip64 record. */
const MAX_32 = 0xffffffff;
const MAX_16 = 0xffff;
const STORED = 0;
const DEFLATED = 8;
/** Bit 11: names are UTF-8. Bit 0: the entry is encrypted. */
const FLAG_UTF8 = 0x0800;
const FLAG_ENCRYPTED = 0x0001;
/** 1980-01-01 00:00, the first date the format can say. Packages do not carry file times. */
const DOS_DATE = 0x0021;

/** The file is not a zip this code reads. `reason` is for logs and tests, not for the user. */
export class ZipFormatError extends Error {
  constructor(reason: string) {
    super(`Not a readable zip file: ${reason}`);
    this.name = 'ZipFormatError';
  }
}

/** The package would need zip64: more than 4 GB, or more than 65,534 entries. */
export class ZipTooLargeError extends Error {
  constructor() {
    super('The zip file would be too large.');
    this.name = 'ZipTooLargeError';
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

interface Written {
  name: Uint8Array;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
}

function header(length: number): { bytes: Uint8Array; view: DataView } {
  const bytes = new Uint8Array(length);
  return { bytes, view: new DataView(bytes.buffer) };
}

export interface ZipWriter {
  /** Adds one entry. `compress` deflates it; leave it off for data that is compressed already. */
  add: (name: string, bytes: Uint8Array, options?: { compress?: boolean }) => Promise<void>;
  /** Writes the directory. Nothing can be added after it. */
  end: () => Promise<void>;
}

/** Writes a zip to `sink`, in order, one piece at a time. */
export function createZipWriter(sink: (chunk: Uint8Array) => Promise<void>): ZipWriter {
  const entries: Written[] = [];
  const names = new Set<string>();
  let ended = false;
  let offset = 0;
  const write = async (chunk: Uint8Array) => {
    offset += chunk.length;
    await sink(chunk);
  };
  return {
    add: async (name, bytes, options = {}) => {
      // Two entries of one name read differently in different tools; that is a bug of the caller.
      if (ended) throw new Error('the zip is ended');
      if (names.has(name)) throw new Error(`the zip has an entry named ${name} already`);
      names.add(name);
      const data = options.compress ? deflateSync(bytes) : bytes;
      const method = options.compress ? DEFLATED : STORED;
      const nameBytes = new TextEncoder().encode(name);
      // The directory comes after every entry, so the room it needs is counted too.
      const directoryBytes = entries.reduce(
        (sum, entry) => sum + CENTRAL_HEADER_BYTES + entry.name.length,
        CENTRAL_HEADER_BYTES + nameBytes.length + END_BYTES,
      );
      const end = offset + LOCAL_HEADER_BYTES + nameBytes.length + data.length;
      if (end + directoryBytes >= MAX_32 || entries.length + 1 >= MAX_16) {
        throw new ZipTooLargeError();
      }
      const entry: Written = {
        name: nameBytes,
        method,
        crc: crc32(bytes),
        compressedSize: data.length,
        size: bytes.length,
        offset,
      };
      const local = header(LOCAL_HEADER_BYTES);
      local.view.setUint32(0, LOCAL_HEADER, true);
      local.view.setUint16(4, 20, true);
      local.view.setUint16(6, FLAG_UTF8, true);
      local.view.setUint16(8, method, true);
      local.view.setUint16(10, 0, true);
      local.view.setUint16(12, DOS_DATE, true);
      local.view.setUint32(14, entry.crc, true);
      local.view.setUint32(18, entry.compressedSize, true);
      local.view.setUint32(22, entry.size, true);
      local.view.setUint16(26, nameBytes.length, true);
      local.view.setUint16(28, 0, true);
      await write(local.bytes);
      await write(nameBytes);
      await write(data);
      entries.push(entry);
    },
    end: async () => {
      if (ended) throw new Error('the zip is ended');
      ended = true;
      const start = offset;
      for (const entry of entries) {
        const central = header(CENTRAL_HEADER_BYTES);
        central.view.setUint32(0, CENTRAL_HEADER, true);
        central.view.setUint16(4, 20, true);
        central.view.setUint16(6, 20, true);
        central.view.setUint16(8, FLAG_UTF8, true);
        central.view.setUint16(10, entry.method, true);
        central.view.setUint16(12, 0, true);
        central.view.setUint16(14, DOS_DATE, true);
        central.view.setUint32(16, entry.crc, true);
        central.view.setUint32(20, entry.compressedSize, true);
        central.view.setUint32(24, entry.size, true);
        central.view.setUint16(28, entry.name.length, true);
        // No extra field, no comment, disk 0, no attributes.
        central.view.setUint32(42, entry.offset, true);
        await write(central.bytes);
        await write(entry.name);
      }
      const size = offset - start;
      const last = header(END_BYTES);
      last.view.setUint32(0, END_OF_DIRECTORY, true);
      last.view.setUint16(8, entries.length, true);
      last.view.setUint16(10, entries.length, true);
      last.view.setUint32(12, size, true);
      last.view.setUint32(16, start, true);
      await write(last.bytes);
    },
  };
}

/** A file read by ranges: the whole package is never in memory. */
export interface ZipSource {
  size: number;
  /** `length` bytes from `offset`. Fewer only at the end of the file. */
  read: (offset: number, length: number) => Promise<Uint8Array>;
}

export interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  /** Where the local header of the entry starts. */
  offset: number;
}

/**
 * UTF-8 to text. Written here because Hermes, the engine of the Android app, does not promise a
 * `TextDecoder`. A sequence that is not valid UTF-8 becomes U+FFFD, as a decoder does.
 */
export function utf8Decode(bytes: Uint8Array): string {
  const parts: string[] = [];
  let chunk: number[] = [];
  let index = 0;
  const flush = () => {
    parts.push(String.fromCodePoint(...chunk));
    chunk = [];
  };
  while (index < bytes.length) {
    const first = bytes[index] ?? 0;
    const length = first < 0x80 ? 1 : first >= 0xf0 ? 4 : first >= 0xe0 ? 3 : first >= 0xc0 ? 2 : 0;
    let point = length === 1 ? first : first & (0xff >> (length + 1));
    let valid = length > 0 && index + length <= bytes.length;
    for (let offset = 1; valid && offset < length; offset += 1) {
      const next = bytes[index + offset] ?? 0;
      if ((next & 0xc0) !== 0x80) valid = false;
      point = (point << 6) | (next & 0x3f);
    }
    // Overlong forms, surrogates and values past the last code point are not text.
    const smallest = [0, 0, 0x80, 0x800, 0x10000][length] ?? 0;
    if (valid && (point < smallest || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff))) {
      valid = false;
    }
    chunk.push(valid ? point : 0xfffd);
    index += valid ? length : 1;
    if (chunk.length >= 8192) flush();
  }
  flush();
  return parts.join('');
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** The most entries a directory may list: a package has one file a side of a card at most. */
const MAX_ENTRIES = 20_000;

/**
 * The most bytes a directory may take. The file says how long its directory is, and the reader
 * holds it whole: a package of the app needs about 120 bytes an entry, so this is room to spare,
 * and a file that claims more is refused before anything is read.
 */
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;

/** The entries of a zip, from its directory at the end of the file. */
export async function readZipDirectory(source: ZipSource): Promise<ZipEntry[]> {
  if (source.size < END_BYTES) throw new ZipFormatError('too short');
  // The end record is the last thing in the file, unless a comment follows it.
  const tailLength = Math.min(source.size, END_BYTES + MAX_16);
  const tail = await source.read(source.size - tailLength, tailLength);
  const tailView = viewOf(tail);
  let at = tail.length - END_BYTES;
  while (at >= 0 && tailView.getUint32(at, true) !== END_OF_DIRECTORY) at -= 1;
  if (at < 0) throw new ZipFormatError('no end of directory');
  const count = tailView.getUint16(at + 10, true);
  const directorySize = tailView.getUint32(at + 12, true);
  const directoryOffset = tailView.getUint32(at + 16, true);
  if (count === MAX_16 || directorySize === MAX_32 || directoryOffset === MAX_32) {
    throw new ZipFormatError('zip64');
  }
  if (count > MAX_ENTRIES) throw new ZipFormatError('too many entries');
  if (directorySize > MAX_DIRECTORY_BYTES) throw new ZipFormatError('directory too large');
  if (directoryOffset + directorySize > source.size) throw new ZipFormatError('directory range');

  const directory = await source.read(directoryOffset, directorySize);
  if (directory.length !== directorySize) throw new ZipFormatError('directory cut short');
  const view = viewOf(directory);
  const entries: ZipEntry[] = [];
  let position = 0;
  for (let index = 0; index < count; index += 1) {
    if (position + CENTRAL_HEADER_BYTES > directory.length) throw new ZipFormatError('entry');
    if (view.getUint32(position, true) !== CENTRAL_HEADER) throw new ZipFormatError('entry');
    const flags = view.getUint16(position + 8, true);
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    const nameEnd = position + CENTRAL_HEADER_BYTES + nameLength;
    if (nameEnd > directory.length) throw new ZipFormatError('entry name');
    const entry: ZipEntry = {
      name: utf8Decode(directory.subarray(position + CENTRAL_HEADER_BYTES, nameEnd)),
      method: view.getUint16(position + 10, true),
      crc: view.getUint32(position + 16, true),
      compressedSize: view.getUint32(position + 20, true),
      size: view.getUint32(position + 24, true),
      offset: view.getUint32(position + 42, true),
    };
    if (entry.compressedSize === MAX_32 || entry.size === MAX_32 || entry.offset === MAX_32) {
      throw new ZipFormatError('zip64');
    }
    // An encrypted entry cannot be read; it is listed with a method no reader here accepts.
    entries.push((flags & FLAG_ENCRYPTED) === 0 ? entry : { ...entry, method: -1 });
    position = nameEnd + extraLength + commentLength;
  }
  return entries;
}

/**
 * The bytes of one entry, checked against the size and the checksum its directory gives. An
 * entry larger than `maxBytes` is refused before anything is read, and what is inflated can
 * never be larger than the size the directory states.
 */
export async function readZipEntry(
  source: ZipSource,
  entry: ZipEntry,
  maxBytes: number,
): Promise<Uint8Array> {
  if (entry.method !== STORED && entry.method !== DEFLATED) throw new ZipFormatError('method');
  if (entry.size > maxBytes || entry.compressedSize > maxBytes + 1024) {
    throw new ZipFormatError('entry too large');
  }
  const local = await source.read(entry.offset, LOCAL_HEADER_BYTES);
  if (local.length !== LOCAL_HEADER_BYTES || viewOf(local).getUint32(0, true) !== LOCAL_HEADER) {
    throw new ZipFormatError('local header');
  }
  // The local header has its own name and extra field, which may differ from the directory's.
  const start =
    entry.offset +
    LOCAL_HEADER_BYTES +
    viewOf(local).getUint16(26, true) +
    viewOf(local).getUint16(28, true);
  const data = await source.read(start, entry.compressedSize);
  if (data.length !== entry.compressedSize) throw new ZipFormatError('entry cut short');
  let bytes: Uint8Array;
  if (entry.method === STORED) {
    bytes = data;
  } else {
    try {
      bytes = inflateSync(data, { out: new Uint8Array(entry.size) });
    } catch {
      throw new ZipFormatError('entry data');
    }
  }
  if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) {
    throw new ZipFormatError('entry checksum');
  }
  return bytes;
}
