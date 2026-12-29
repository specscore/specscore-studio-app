// specscore:verifies feature/public-rule-page#ac:archive-guards
import { gunzip, readTar } from './tar';
import { PublicRepoError, PublicRepoService } from './public-repo.service';
import { validRef } from './version';
import { vi } from 'vitest';

const COMMIT = 'a'.repeat(40);
const encode = (value: string) => new TextEncoder().encode(value);

interface Entry {
  name: string;
  body?: string;
  type?: string;
  prefix?: string;
  size?: string;
  checksum?: string;
}

/** A tar archive as GitHub writes it. */
export function tar(
  entries: Entry[],
  commit: string | null = COMMIT,
): Uint8Array {
  const blocks: Uint8Array[] = [];
  const add = ({
    name,
    body = '',
    type = '0',
    prefix = '',
    size,
    checksum,
  }: Entry) => {
    const header = new Uint8Array(512);
    const data = encode(body);
    header.set(encode(name), 0);
    header.set(encode(size ?? data.length.toString(8).padStart(11, '0')), 124);
    header.set(encode(type), 156);
    header.set(encode(prefix), 345);
    header.fill(32, 148, 156);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.set(
      encode(checksum ?? `${sum.toString(8).padStart(6, '0')}\0 `),
      148,
    );
    const padded = new Uint8Array(Math.ceil(data.length / 512) * 512);
    padded.set(data);
    blocks.push(header, padded);
  };
  if (commit !== null)
    add({
      name: 'pax_global_header',
      type: 'g',
      body: `52 comment=${commit}\n`,
    });
  entries.forEach(add);
  blocks.push(new Uint8Array(1024));
  const all = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0));
  blocks.reduce((at, b) => (all.set(b, at), at + b.length), 0);
  return all;
}

const stream = (data: Uint8Array) =>
  new Response(data as BodyInit).body as ReadableStream<Uint8Array>;
const zip = async (data: Uint8Array) =>
  new Uint8Array(
    await new Response(
      stream(data).pipeThrough(new CompressionStream('gzip') as never),
    ).arrayBuffer(),
  );

describe('readTar', () => {
  it('reads files and the exact commit', () => {
    const { commit, files } = readTar(
      tar([
        { name: 'rule-HEAD/', type: '5' },
        { name: 'rule-HEAD/pack/a.star', body: 'x = 1' },
      ]),
    );
    expect(commit).toBe(COMMIT);
    expect([...files.keys()]).toEqual(['pack/a.star']);
    expect(new TextDecoder().decode(files.get('pack/a.star'))).toBe('x = 1');
  });

  it('joins split names and applies long names once', () => {
    const { files } = readTar(
      tar([
        { name: 'b.md', prefix: 'rule-HEAD/docs' },
        {
          name: 'x',
          type: 'x',
          body: '29 path=rule-HEAD/long/name.md\n'.replace('29', '31'),
        },
        { name: 'rule-HEAD/short', body: '1' },
        { name: 'rule-HEAD/next', body: '2' },
      ]),
    );
    expect([...files.keys()]).toEqual(['docs/b.md', 'long/name.md', 'next']);
  });

  it('ignores links, unsafe paths, duplicates and large files', () => {
    const { files } = readTar(
      tar([
        { name: 'r/ok', body: 'first' },
        { name: 'r/ok', body: 'second' },
        { name: 'r/link', type: '2' },
        { name: 'r/hard', type: '1' },
        { name: 'r/../../etc/passwd' },
        { name: '/r/abs' },
        { name: 'r//twice' },
        { name: 'r\\win' },
        { name: 'r/big', body: 'x'.repeat(11) },
      ]),
      { unpacked: 9999, entries: 99, file: 10 },
    );
    expect([...files.keys()]).toEqual(['ok']);
    expect(new TextDecoder().decode(files.get('ok'))).toBe('first');
  });

  it('refuses broken, endless and unidentified archives', () => {
    const one = { name: 'r/a', body: 'x' };
    for (const size of ['77777777777', 'zzz', '12x'])
      expect(() => readTar(tar([{ ...one, size }])), size).toThrow('broken');
    expect(() => readTar(tar([{ ...one, checksum: '0000001\0' }]))).toThrow(
      'broken',
    );
    for (const body of [
      'junk',
      '12 path=abctail',
      '11 path=abc\ntail',
      '9 a=b\n',
      '12 size=99\n'.replace('12', '11'),
    ])
      expect(
        () => readTar(tar([{ name: 'x', type: 'x', body }, one])),
        body,
      ).toThrow('broken');
    const cut = tar([one, { name: 'r/b', body: 'y'.repeat(600) }]);
    for (const end of [cut.length - 512, cut.length - 1024, cut.length - 1536])
      expect(() => readTar(cut.subarray(0, end))).toThrow('broken');
    expect(() =>
      readTar(tar([{ name: 'r/a' }, { name: 'r/b' }]), {
        unpacked: 1,
        entries: 2,
        file: 1,
      }),
    ).toThrow('too many');
    expect(() => readTar(tar([one], null))).toThrow('no commit');
  });

  it('remembers large files, drops binary ones and copies the rest', () => {
    const data = tar([
      { name: 'r/large.md', body: 'x'.repeat(11) },
      { name: 'r/image.png', body: 'a\0b' },
      { name: '../up.md', body: 'x' },
      { name: 'r/ok.md', body: 'ok' },
    ]);
    const { files, skipped } = readTar(data, {
      unpacked: 9999,
      entries: 99,
      file: 10,
    });
    expect([[...files.keys()], [...skipped]]).toEqual([
      ['ok.md'],
      ['large.md'],
    ]);
    expect(files.get('ok.md')?.buffer.byteLength).toBe(2);
  });
});

describe('gunzip', () => {
  it('unpacks, and stops at the limit', async () => {
    const zipped = await zip(encode('hello'));
    expect(new TextDecoder().decode(await gunzip(stream(zipped)))).toBe(
      'hello',
    );
    await expect(gunzip(stream(zipped), 4)).rejects.toThrow('too large');
  });
});

describe('PublicRepoService', () => {
  let service: PublicRepoService;
  const answers = vi.fn();
  beforeEach(() => {
    answers.mockReset();
    vi.stubGlobal('fetch', answers);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    service = new PublicRepoService();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shares one download per version and never calls the GitHub API', async () => {
    const zipped = await zip(tar([{ name: 'r/README.md', body: '# Hi' }]));
    answers.mockImplementation(async () => new Response(zipped));
    const [a, b] = await Promise.all([
      service.load('ana', 'rule'),
      service.load('ana', 'rule'),
    ]);
    expect(a).toBe(b);
    await service.load('ana', 'rule', 'feature/x');
    await service.load('ana', 'rule', undefined, true);
    expect(answers.mock.calls.map(([url]) => url)).toEqual([
      '/app/api/archive/ana/rule',
      '/app/api/archive/ana/rule?ref=feature%2Fx',
      '/app/api/archive/ana/rule',
    ]);
  });

  it('names the problem and tries again after a failure', async () => {
    for (const [status, code] of [
      [404, 'not_found'],
      [413, 'too_large'],
      [502, 'unavailable'],
    ] as const) {
      answers.mockResolvedValueOnce(new Response(null, { status }));
      await expect(service.load('ana', 'rule')).rejects.toEqual(
        new PublicRepoError(code),
      );
    }
    answers.mockRejectedValueOnce(new Error('offline'));
    await expect(service.load('ana', 'rule')).rejects.toMatchObject({
      code: 'unavailable',
    });
    answers.mockResolvedValueOnce(new Response('not gzip'));
    await expect(service.load('ana', 'rule')).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(answers).toHaveBeenCalledTimes(5);
  });

  it('loads one file from the fixed public host', async () => {
    answers.mockResolvedValueOnce(new Response('# Hi'));
    expect(
      await service.loadFile('ana', 'rule', 'spec/a b.md', 'feature/x'),
    ).toBe('# Hi');
    expect(answers).toHaveBeenCalledWith(
      'https://raw.githubusercontent.com/ana/rule/feature/x/spec/a%20b.md',
    );
    answers.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(service.loadFile('ana', 'rule', 'x')).rejects.toMatchObject({
      code: 'not_found',
    });
    answers.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(service.loadFile('ana', 'rule', 'x')).rejects.toMatchObject({
      code: 'unavailable',
    });
    answers.mockRejectedValueOnce(new Error('offline'));
    await expect(service.loadFile('ana', 'rule', 'x')).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('refuses impossible versions before any request', async () => {
    for (const ref of ['.', '..', 'a..b', 'a.lock', '', 'a b']) {
      expect(validRef(ref), ref).toBe(false);
      await expect(service.load('ana', 'rule', ref)).rejects.toMatchObject({
        code: 'invalid',
      });
      await expect(
        service.loadFile('ana', 'rule', 'x', ref),
      ).rejects.toMatchObject({ code: 'invalid' });
    }
    expect(
      validRef('foo./bar') &&
        validRef('feature/x') &&
        validRef('v1.2.0') &&
        validRef(COMMIT),
    ).toBe(true);
    expect(answers).not.toHaveBeenCalled();
  });

  it('keeps only the newest archives', async () => {
    const zipped = await zip(tar([{ name: 'r/README.md', body: '# Hi' }]));
    answers.mockImplementation(async () => new Response(zipped));
    for (const ref of ['a', 'b', 'c', 'd', 'e'])
      await service.load('ana', 'rule', ref);
    await service.load('ana', 'rule', 'e');
    expect(answers).toHaveBeenCalledTimes(5);
    await service.load('ana', 'rule', 'a');
    expect(answers).toHaveBeenCalledTimes(6);
  });

  it('stops reading a file that is too large', async () => {
    answers.mockResolvedValueOnce(new Response('x'.repeat(1024 * 1024 + 1)));
    await expect(service.loadFile('ana', 'rule', 'x')).rejects.toMatchObject({
      code: 'too_large',
    });
  });
});
