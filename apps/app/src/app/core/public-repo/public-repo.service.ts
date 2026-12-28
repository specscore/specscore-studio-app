// Reads public GitHub repositories without a sign-in or GitHub's API.
// specscore:implements feature/public-rule-page#req:public-without-sign-in
// specscore:implements feature/public-rule-page#req:large-repositories
import { Injectable } from '@angular/core';
import { gunzip, readTar, type RepoArchive } from './tar';

export type PublicRepoProblem = 'not_found' | 'too_large' | 'unavailable';

export class PublicRepoError extends Error {
  constructor(public readonly code: PublicRepoProblem) {
    super(code);
  }
}

const TTL = 5 * 60 * 1000;

@Injectable({ providedIn: 'root' })
export class PublicRepoService {
  private readonly loads = new Map<
    string,
    { at: number; archive: Promise<RepoArchive> }
  >();

  /** One download is shared by every reader of a repository and version. */
  load(
    owner: string,
    repo: string,
    ref?: string,
    fresh = false,
  ): Promise<RepoArchive> {
    const key = `${owner}/${repo}@${ref ?? ''}`;
    const known = this.loads.get(key);
    if (known && !fresh && Date.now() - known.at < TTL) return known.archive;
    const archive = this.download(owner, repo, ref);
    this.loads.set(key, { at: Date.now(), archive });
    // A failed download may succeed next time.
    archive.catch(() => {
      if (this.loads.get(key)?.archive === archive) this.loads.delete(key);
    });
    return archive;
  }

  private async download(
    owner: string,
    repo: string,
    ref?: string,
  ): Promise<RepoArchive> {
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
    if (response.status === 413) throw new PublicRepoError('too_large');
    if (!response.ok || !response.body)
      throw new PublicRepoError('unavailable');
    try {
      return readTar(await gunzip(response.body));
    } catch (error) {
      console.error(error);
      throw new PublicRepoError('too_large');
    }
  }

  /** One public file by itself, for repositories too large to download. */
  async loadFile(
    owner: string,
    repo: string,
    path: string,
    ref = 'HEAD',
  ): Promise<string> {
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
    if (!response.ok) throw new PublicRepoError('unavailable');
    return response.text();
  }
}
