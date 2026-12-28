// Reads public GitHub repositories without a sign-in or GitHub's API.
// specscore:implements feature/public-rule-page#req:public-without-sign-in
// specscore:implements feature/public-rule-page#req:large-repositories
import { Injectable } from '@angular/core';
import {
  ARCHIVE_LIMITS,
  ArchiveTooLarge,
  gunzip,
  readTar,
  type RepoArchive,
} from './tar';
import { validRef } from './version';

export type PublicRepoProblem =
  'not_found' | 'invalid' | 'too_large' | 'unavailable';

export class PublicRepoError extends Error {
  constructor(public readonly code: PublicRepoProblem) {
    super(code);
  }
}

const TTL = 5 * 60 * 1000;
const KEPT_ARCHIVES = 4;
/** As much as one archive may unpack to. */
const KEPT_BYTES = ARCHIVE_LIMITS.unpacked;
const FILE_LIMIT = 1024 * 1024;

interface Load {
  readonly at: number;
  readonly archive: Promise<RepoArchive>;
  /** Unknown until the download has finished. */
  bytes?: number;
}

@Injectable({ providedIn: 'root' })
export class PublicRepoService {
  private readonly loads = new Map<string, Load>();

  /** One download is shared by every reader of a repository and version. */
  load(
    owner: string,
    repo: string,
    ref?: string,
    fresh = false,
  ): Promise<RepoArchive> {
    this.forget();
    const key = `${owner}/${repo}@${ref ?? ''}`;
    const known = this.loads.get(key);
    if (known && !fresh && Date.now() - known.at < TTL) return known.archive;
    const load: Load = {
      at: Date.now(),
      archive: this.download(owner, repo, ref),
    };
    this.loads.delete(key);
    this.loads.set(key, load);
    load.archive.then(
      ({ files }) => {
        load.bytes = [...files.values()].reduce(
          (sum, file) => sum + file.length,
          0,
        );
        this.forget();
      },
      // A failed download may succeed next time.
      () => {
        if (this.loads.get(key) === load) this.loads.delete(key);
      },
    );
    return load.archive;
  }

  /** Drop finished archives that are old or no longer fit, oldest first. */
  private forget(): void {
    const done = [...this.loads].filter(([, load]) => load.bytes !== undefined);
    let count = done.length;
    let bytes = done.reduce((sum, [, load]) => sum + (load.bytes ?? 0), 0);
    for (const [key, load] of done) {
      const fits = count <= KEPT_ARCHIVES && bytes <= KEPT_BYTES;
      if (fits && Date.now() - load.at < TTL) continue;
      this.loads.delete(key);
      count--;
      bytes -= load.bytes ?? 0;
    }
  }

  private async download(
    owner: string,
    repo: string,
    ref?: string,
  ): Promise<RepoArchive> {
    if (ref !== undefined && !validRef(ref))
      throw new PublicRepoError('invalid');
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    let response: Response;
    try {
      response = await fetch(
        `/app/api/archive/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${query}`,
      );
    } catch {
      throw new PublicRepoError('unavailable');
    }
    if (response.status === 404) throw new PublicRepoError('not_found');
    if (response.status === 400) throw new PublicRepoError('invalid');
    if (response.status === 413) throw new PublicRepoError('too_large');
    if (!response.ok || !response.body)
      throw new PublicRepoError('unavailable');
    try {
      return readTar(await gunzip(response.body));
    } catch (error) {
      console.error(error);
      // The route also cuts a download that passes its limit, which looks the
      // same here as a lost connection. Neither is reported as a size problem.
      throw new PublicRepoError(
        error instanceof ArchiveTooLarge ? 'too_large' : 'unavailable',
      );
    }
  }

  /** One public file by itself, when the archive cannot provide it. */
  async loadFile(
    owner: string,
    repo: string,
    path: string,
    ref = 'HEAD',
  ): Promise<string> {
    if (!validRef(ref)) throw new PublicRepoError('invalid');
    const part = (value: string) =>
      value.split('/').map(encodeURIComponent).join('/');
    let response: Response;
    try {
      response = await fetch(
        `https://raw.githubusercontent.com/${part(owner)}/${part(repo)}/${part(ref)}/${part(path)}`,
      );
    } catch {
      throw new PublicRepoError('unavailable');
    }
    if (response.status === 404) throw new PublicRepoError('not_found');
    if (!response.ok || !response.body)
      throw new PublicRepoError('unavailable');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        size += value.length;
        if (size > FILE_LIMIT) {
          await reader.cancel();
          throw new PublicRepoError('too_large');
        }
        text += decoder.decode(value, { stream: true });
      }
    } catch (error) {
      throw error instanceof PublicRepoError
        ? error
        : new PublicRepoError('unavailable');
    }
  }
}
