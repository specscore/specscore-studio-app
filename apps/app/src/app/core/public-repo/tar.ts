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

export interface RepoArchive {
  /** Full commit ID recorded by GitHub in the archive. */
  readonly commit: string;
  /** File contents by repository path. */
  readonly files: ReadonlyMap<string, Uint8Array>;
}

const BLOCK = 512;
const text = new TextDecoder();

function field(block: Uint8Array, start: number, length: number): string {
  const raw = block.subarray(start, start + length);
  const end = raw.indexOf(0);
  return text.decode(end < 0 ? raw : raw.subarray(0, end));
}

/** Records of a pax header: `{length} {key}={value}\n`, length in bytes. */
function pax(data: Uint8Array): Map<string, string> {
  const records = new Map<string, string>();
  for (let at = 0; at < data.length;) {
    const space = data.indexOf(32, at);
    const size =
      space < 0 ? NaN : Number(text.decode(data.subarray(at, space)));
    if (
      !Number.isInteger(size) ||
      size <= space - at ||
      at + size > data.length
    )
      break;
    const record = text.decode(data.subarray(space + 1, at + size - 1));
    const equals = record.indexOf('=');
    if (equals > 0)
      records.set(record.slice(0, equals), record.slice(equals + 1));
    at += size;
  }
  return records;
}

/** Repository path without the archive's own top folder, or '' if unsafe. */
function repositoryPath(name: string): string {
  if (name.startsWith('/') || name.includes('\\') || name.includes('\0'))
    return '';
  const parts = name.split('/').slice(1);
  return parts.some((part) => part === '' || part === '.' || part === '..')
    ? ''
    : parts.join('/');
}

export function readTar(
  data: Uint8Array,
  limits: ArchiveLimits = ARCHIVE_LIMITS,
): RepoArchive {
  const files = new Map<string, Uint8Array>();
  let commit = '';
  let longName = '';
  let entries = 0;
  for (let at = 0; at + BLOCK <= data.length;) {
    const header = data.subarray(at, at + BLOCK);
    if (header[0] === 0) break;
    if (++entries > limits.entries) throw new Error('too many archive entries');
    const size = parseInt(field(header, 124, 12).trim() || '0', 8);
    const start = at + BLOCK;
    if (!Number.isInteger(size) || size < 0 || start + size > data.length)
      throw new Error('broken archive');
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
      if (path && size <= limits.file && !files.has(path))
        files.set(path, body);
    }
    at = start + Math.ceil(size / BLOCK) * BLOCK;
  }
  if (!/^[0-9a-f]{40,64}$/.test(commit))
    throw new Error('archive names no commit');
  return { commit, files };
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
      throw new Error('archive too large');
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
