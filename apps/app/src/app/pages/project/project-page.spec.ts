import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ProjectPage } from './project-page';
import { AuthService } from '@/app/core/services/auth.service';
import {
  GitHubApiError,
  GitHubService,
} from '@/app/core/services/github.service';
import { UrlSchemeCoordinatesService } from '@/app/core/routing/url-scheme.guard';
import {
  PublicRepoError,
  PublicRepoService,
} from '@/app/core/public-repo/public-repo.service';
import type { RepoArchive } from '@/app/core/public-repo/tar';

const archive = (text: string, commit = 'c'.repeat(40)): RepoArchive => ({
  commit,
  files: new Map([['README.md', new TextEncoder().encode(text)]]),
  skipped: new Set(),
});

function setup() {
  const user = signal(false);
  const token = signal<string | null>(null);
  const auth = {
    authReady: signal(true),
    isAuthenticated: user,
    githubAccessToken: token,
    githubCredential: computed(() => (user() ? token() : null)),
    signInWithGitHub: vi.fn(),
  };
  const coords = signal<unknown>(null);
  const loads: {
    ref?: string;
    resolve: (a: RepoArchive) => void;
    reject: (e: unknown) => void;
  }[] = [];
  const repos = {
    load: vi.fn(
      (_o: string, _r: string, ref?: string) =>
        new Promise<RepoArchive>((resolve, reject) =>
          loads.push({ ref, resolve, reject }),
        ),
    ),
    loadFile: vi.fn(),
  };
  const github = { fetchReadmeHtml: vi.fn(), fetchFileHtml: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: auth },
      { provide: GitHubService, useValue: github },
      { provide: PublicRepoService, useValue: repos },
      {
        provide: UrlSchemeCoordinatesService,
        useValue: { coordinates: coords, set: (c: unknown) => coords.set(c) },
      },
    ],
  });
  const go = (over: object = {}) =>
    coords.set({
      kind: 'path',
      git_host: 'github.com',
      org: 'ana',
      repo: 'rule',
      path: '',
      ...over,
    });
  go();
  const fixture = TestBed.createComponent(ProjectPage);
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((done) => setTimeout(done));
    fixture.detectChanges();
  };
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  return { fixture, user, token, auth, go, loads, repos, github, settle, text };
}

describe('ProjectPage', () => {
  beforeEach(
    () => void vi.spyOn(console, 'error').mockImplementation(() => undefined),
  );
  afterEach(() => void vi.restoreAllMocks());

  it('shows public content without waiting for a sign-in', async () => {
    const t = setup();
    t.auth.authReady.set(false);
    await t.settle();
    t.loads[0].resolve(archive('Public text'));
    await t.settle();
    expect(t.text()).toContain('Public text');
    expect(t.github.fetchReadmeHtml).not.toHaveBeenCalled();
  });

  // specscore:verifies feature/public-rule-page#ac:pinned
  it('ignores an older version that arrives last', async () => {
    const t = setup();
    await t.settle();
    t.go({ ref: 'v2' });
    await t.settle();
    t.loads[1].resolve(archive('Second'));
    await t.settle();
    t.loads[0].resolve(archive('First'));
    await t.settle();
    expect(t.loads.map((l) => l.ref)).toEqual([undefined, 'v2']);
    expect(t.text()).toContain('Second');
    expect(t.text()).not.toContain('First');
  });

  // specscore:verifies feature/public-rule-page#ac:private-or-missing
  it('asks for GitHub, not just any account, and reports a failed sign-in', async () => {
    const t = setup();
    await t.settle();
    t.loads[0].reject(new PublicRepoError('not_found'));
    await t.settle();
    expect(t.text()).toContain('It may be private, misspelled or missing.');
    t.user.set(true);
    await t.settle();
    expect(t.text()).toContain('not with GitHub');
    expect(t.github.fetchReadmeHtml).not.toHaveBeenCalled();
    t.auth.signInWithGitHub.mockRejectedValueOnce(new Error('closed'));
    await t.fixture.componentInstance.signInWithGitHub();
    await t.settle();
    expect(t.text()).toContain('Signing in did not finish.');
  });

  // specscore:verifies feature/public-rule-page#ac:account-switch
  it('removes private content at sign-out, also when it arrives late', async () => {
    const t = setup();
    const answers = [new Subject<string>(), new Subject<string>()];
    t.github.fetchReadmeHtml
      .mockReturnValueOnce(answers[0])
      .mockReturnValueOnce(answers[1]);
    t.user.set(true);
    t.token.set('alice');
    await t.settle();
    t.loads[0].reject(new PublicRepoError('not_found'));
    await t.settle();
    answers[0].next('<p>Alice private</p>');
    await t.settle();
    expect(t.text()).toContain('Alice private');
    t.token.set('bob');
    await t.settle();
    expect(t.text()).not.toContain('Alice private');
    t.user.set(false);
    await t.settle();
    answers[1].next('<p>Bob private</p>');
    await t.settle();
    expect(t.text()).not.toContain('private</p>');
    expect(t.text()).not.toContain('Bob');
    expect(t.text()).toContain('Sign in with GitHub');
  });

  // specscore:verifies feature/public-rule-page#ac:other-forge
  it('does not show a GitHub project for another forge', async () => {
    const t = setup();
    t.go({ git_host: 'gitlab.com' });
    await t.settle();
    expect(t.repos.load).not.toHaveBeenCalled();
    expect(t.text()).toContain('https://gitlab.com/ana/rule');
  });

  it('falls back to one file, at the exact commit when it is known', async () => {
    const t = setup();
    t.repos.loadFile.mockResolvedValue('Large file');
    await t.settle();
    t.loads[0].resolve({
      ...archive(''),
      files: new Map(),
      skipped: new Set(['README.md']),
    });
    await t.settle();
    expect(t.repos.loadFile).toHaveBeenLastCalledWith(
      'ana',
      'rule',
      'README.md',
      'c'.repeat(40),
    );
    expect(t.text()).toContain('Large file');
    t.go({ ref: 'v1' });
    await t.settle();
    t.loads[1].reject(new PublicRepoError('too_large'));
    await t.settle();
    expect(t.repos.loadFile).toHaveBeenLastCalledWith(
      'ana',
      'rule',
      'README.md',
      'v1',
    );
  });

  it('explains missing files, impossible versions and outages', async () => {
    const t = setup();
    await t.settle();
    t.loads[0].resolve({ ...archive(''), files: new Map() });
    await t.settle();
    expect(t.text()).toContain('Nothing was found at this location.');
    t.go({ ref: 'a..b' });
    await t.settle();
    t.loads[1].reject(new PublicRepoError('invalid'));
    await t.settle();
    expect(t.text()).toContain('version that cannot exist');
    t.go({ ref: 'v3' });
    await t.settle();
    t.repos.loadFile.mockRejectedValue(new PublicRepoError('unavailable'));
    t.loads[2].reject(new PublicRepoError('unavailable'));
    await t.settle();
    expect(t.text()).toContain('Could not load this page from GitHub.');
  });

  it('shares an inferred version with the sidebar', async () => {
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(
      'https://github.com/ana/rule/blob/v7/README.md',
    );
    const t = setup();
    await t.settle();
    expect(t.loads.map((l) => l.ref)).toEqual(['v7']);
    expect(
      (
        TestBed.inject(UrlSchemeCoordinatesService).coordinates() as {
          ref?: string;
        }
      ).ref,
    ).toBe('v7');
  });

  it('tells a missing file from a hidden repository', async () => {
    const t = setup();
    t.repos.loadFile.mockRejectedValue(new PublicRepoError('not_found'));
    await t.settle();
    t.loads[0].reject(new PublicRepoError('too_large'));
    await t.settle();
    expect(t.text()).toContain('Nothing was found at this location.');
    expect(t.text()).not.toContain('Sign in');
  });

  it('explains what a connected GitHub account cannot open', async () => {
    const t = setup();
    t.github.fetchReadmeHtml.mockReturnValue(
      throwError(() => new GitHubApiError('not_found', 'x')),
    );
    t.user.set(true);
    t.token.set('alice');
    await t.settle();
    t.loads[0].reject(new PublicRepoError('not_found'));
    await t.settle();
    expect(t.text()).toContain('Your GitHub account cannot open this');
  });

  it('tries every README name when the archive is too large', async () => {
    const t = setup();
    t.repos.loadFile.mockImplementation(
      async (_o: string, _r: string, path: string) => {
        if (path === 'readme.md') return 'Small letters';
        throw new PublicRepoError('not_found');
      },
    );
    await t.settle();
    t.loads[0].reject(new PublicRepoError('too_large'));
    await t.settle();
    expect(t.text()).toContain('Small letters');
  });
});
