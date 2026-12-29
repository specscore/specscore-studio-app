import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from './auth.service';
import { GitHubService } from './github.service';
import {
  PublicRepoError,
  PublicRepoService,
} from '../public-repo/public-repo.service';

describe('GitHubService', () => {
  const credential = signal<string | null>('alice');
  const answers = vi.fn();
  const load = vi.fn();
  let service: GitHubService;

  beforeEach(() => {
    credential.set('alice');
    answers.mockReset();
    load.mockReset().mockRejectedValue(new PublicRepoError('not_found'));
    vi.stubGlobal('fetch', answers);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { githubCredential: credential } },
        { provide: PublicRepoService, useValue: { load } },
      ],
    });
    service = TestBed.inject(GitHubService);
  });
  afterEach(() => vi.unstubAllGlobals());

  const file = (ref?: string) =>
    firstValueFrom(service.fetchFileHtml('ana', 'secret', 'a.md', false, ref));
  const folders = () =>
    firstValueFrom(service.fetchDirectoryContents('ana', 'secret', 'spec'));

  it('never gives one visitor the private content of another', async () => {
    answers.mockImplementation(async (url: string) =>
      url.endsWith('/spec')
        ? Response.json([{ type: 'dir', name: 'plans', path: 'spec/plans' }])
        : new Response('Alice'),
    );
    expect(await file()).toBe('Alice');
    expect((await folders()).map((f) => f.name)).toEqual(['plans']);
    await file();
    expect(answers).toHaveBeenCalledTimes(2);
    credential.set('bob');
    answers.mockImplementation(async () => new Response(null, { status: 404 }));
    await expect(file()).rejects.toMatchObject({ code: 'not_found' });
    expect(await folders()).toEqual([]);
    expect(answers.mock.calls[3][1].headers.Authorization).toBe('Bearer bob');
  });

  it('does not store an answer that arrives after an account switch', async () => {
    let answer: (r: Response) => void = () => undefined;
    answers.mockReturnValueOnce(
      new Promise<Response>((resolve) => (answer = resolve)),
    );
    const late = file();
    credential.set('bob');
    answer(new Response('Alice'));
    await late;
    answers.mockResolvedValueOnce(new Response('Bob'));
    expect(await file()).toBe('Bob');
  });

  it('asks for the version in the link', async () => {
    answers.mockImplementation(async () => new Response('x'));
    await file('feature/x');
    expect(answers.mock.calls[0][0]).toContain(
      '/contents/a.md?ref=feature%2Fx',
    );
  });

  it('lists public folders from the archive', async () => {
    load.mockResolvedValue({
      files: new Map(
        [
          'spec/b/README.md',
          'spec/a/x/y.md',
          'spec/README.md',
          'other/z.md',
        ].map((p) => [p, new Uint8Array()]),
      ),
    });
    expect((await folders()).map((f) => f.path)).toEqual(['spec/a', 'spec/b']);
    expect(answers).not.toHaveBeenCalled();
  });
});
