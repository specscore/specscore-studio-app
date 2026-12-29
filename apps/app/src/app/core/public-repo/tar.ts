// Reads the regular files of a GitHub archive in memory. Nothing is written
// or run. Names, sizes and entry types come from strangers.
// specscore:implements feature/public-rule-page#req:archive-reading

export interface ArchiveLimits {
  readonly unpacked: number;
  readonly entries: number;
  readonly file: number;
}

export const ARCHIVE_LIMITS: ArchiveLimits = {
  unpacked: 60 * 1024 * 1024,
  entries: 20_000,
  file: 256 * 1024,
};

export class ArchiveTooLarge extends Error {
  override message = 'archive too large';
}

export interface RepoArchive {
  /** Full commit ID recorded by GitHub in the archive. */
  readonly commit: string;
  /** Text files by repository path. */
  readonly files: ReadonlyMap<string, Uint8Array>;
  /** Files that exist but are too large to keep. */
  readonly skipped: ReadonlySet<string>;
}

const BLOCK = 512;
const text = new TextDecoder();
const broken = () => new Error('broken archive');

function field(block: Uint8Array, start: number, length: number): string {
  const raw = block.subarray(start, start + length);
  const end = raw.indexOf(0);
  return text.decode(end < 0 ? raw : raw.subarray(0, end));
}

function octal(block: Uint8Array, start: number, length: number): number {
  const digits = field(block, start, length).trim();
  if (!/^[0-7]+$/.test(digits)) throw broken();
  return parseInt(digits, 8);
}

/** Sum of the header bytes, counting the checksum field itself as spaces. */
function checksum(header: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : header[i];
  return sum;
}

/** Records of a pax header: `{length} {key}={value}\n`, length in bytes. */
function pax(data: Uint8Array): Map<string, string> {
  const records = new Map<string, string>();
  for (let at = 0; at < data.length;) {
    const space = data.indexOf(32, at);
    if (space < 0) throw broken();
    const digits = text.decode(data.subarray(at, space));
    const size = /^[1-9][0-9]{0,6}$/.test(digits) ? Number(digits) : 0;
    if (
      size <= space - at ||
      at + size > data.length ||
      data[at + size - 1] !== 10
    )
      throw broken();
    const record = text.decode(data.subarray(space + 1, at + size - 1));
    const equals = record.indexOf('=');
    if (equals < 1) throw broken();
    records.set(record.slice(0, equals), record.slice(equals + 1));
    at += size;
  }
  // Another size would make the rest of the archive mean something else.
  if (records.has('size')) throw broken();
  return records;
}

/** Repository path without the archive's own top folder, or '' if unsafe. */
function repositoryPath(name: string): string {
  if (name.includes('\\') || name.includes('\0')) return '';
  const parts = name.split('/');
  return parts.length < 2 ||
    parts.some((part) => part === '' || part === '.' || part === '..')
    ? ''
    : parts.slice(1).join('/');
}

/** Pictures and programs are never shown, so they are not kept. */
const isText = (body: Uint8Array) => !body.subarray(0, 8000).includes(0);

export function readTar(
  data: Uint8Array,
  limits: ArchiveLimits = ARCHIVE_LIMITS,
): RepoArchive {
  const files = new Map<string, Uint8Array>();
  const skipped = new Set<string>();
  let commit = '';
  let longName = '';
  let entries = 0;
  let at = 0;
  for (;;) {
    const header = data.subarray(at, at + BLOCK);
    // A complete archive ends with two empty blocks. A cut one does not.
    if (header.length < BLOCK) throw broken();
    if (header.every((byte) => byte === 0)) {
      const last = data.subarray(at + BLOCK, at + 2 * BLOCK);
      if (last.length < BLOCK || last.some((byte) => byte !== 0))
        throw broken();
      break;
    }
    if (++entries > limits.entries) throw new Error('too many archive entries');
    if (octal(header, 148, 8) !== checksum(header)) throw broken();
    const size = octal(header, 124, 12);
    const start = at + BLOCK;
    const next = start + Math.ceil(size / BLOCK) * BLOCK;
    if (next > data.length) throw broken();
    const body = data.subarray(start, start + size);
    const type = String.fromCharCode(header[156] || 48);
    if (type === 'g') {
      commit = pax(body).get('comment') ?? commit;
    } else if (type === 'x') {
      longName = pax(body).get('path') ?? '';
    } else {
      const prefix = field(header, 345, 155);
      const name =
        longName || (prefix ? `${prefix}/` : '') + field(header, 0, 100);
      longName = '';
      const path = type === '0' ? repositoryPath(name) : '';
      if (path && !files.has(path) && !skipped.has(path)) {
        if (size > limits.file) skipped.add(path);
        // A copy, so that a small file does not keep the whole archive alive.
        else if (isText(body)) files.set(path, body.slice());
      }
    }
    at = next;
  }
  if (!/^[0-9a-f]{40,64}$/.test(commit))
    throw new Error('archive names no commit');
  return { commit, files, skipped };
}

/** Unpack gzip bytes, stopping as soon as the limit is passed. */
export async function gunzip(
  body: ReadableStream<Uint8Array>,
  limit = ARCHIVE_LIMITS.unpacked,
): Promise<Uint8Array> {
  const reader = body
    .pipeThrough(
      new DecompressionStream('gzip') as unknown as ReadableWritablePair<
        Uint8Array,
        Uint8Array
      >,
    )
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new ArchiveTooLarge();
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
