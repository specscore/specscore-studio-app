import {
  Component,
  OnDestroy,
  ViewEncapsulation,
  computed,
  inject,
  signal,
  effect,
  untracked,
} from '@angular/core';
import type { Subscription } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { AuthService } from '@/app/core/services/auth.service';
import {
  GitHubService,
  GitHubApiError,
} from '@/app/core/services/github.service';
import { UrlSchemeCoordinatesService } from '@/app/core/routing/url-scheme.guard';
import { inferRefFromReferrer } from '@/app/core/routing/referer-ref-inference';
import {
  PublicRepoError,
  PublicRepoService,
} from '@/app/core/public-repo/public-repo.service';
import type { RepoArchive } from '@/app/core/public-repo/tar';
import { RulePage, type PublicFile } from './rule-page';

type PageState =
  | 'loading'
  | 'loaded'
  | 'public'
  | 'unsupported_forge'
  | 'no_readme'
  | 'not_authenticated'
  | 'error'
  | 'handle_unresolved';

/** Treat a path as a file (not a directory) iff its last segment contains a
 *  dot — heuristic for "has a file extension". Bare paths (no segment) and
 *  extensionless segments are treated as directories. */
function isFilePath(path: string): boolean {
  if (!path) return false;
  const lastSegment = path.split('/').pop() ?? '';
  return lastSegment.includes('.');
}

/** Show files other than Markdown as code. */
function asMarkdown(path: string, text: string): string {
  if (/\.(md|markdown)$/i.test(path)) return text;
  const longest = Math.max(
    2,
    ...(text.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = '`'.repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

@Component({
  selector: 'app-project-page',
  standalone: true,
  imports: [ButtonModule, RulePage],
  encapsulation: ViewEncapsulation.None,
  // data-op exposes the Studio operation mode in a way that's observable from
  // Playwright/CSS without coupling to internal state — see
  // REQ:op-query-param and AC:op-routes-to-operation. Default 'read' when
  // ?op is absent.
  host: {
    '[attr.data-op]': 'op()',
    '[attr.data-page]': 'page()',
  },
  template: `
    @switch (state()) {
      @case ('not_authenticated') {
        <div class="card">
          <div class="flex flex-col items-center gap-4 p-8 text-center">
            <i class="pi pi-github text-4xl text-muted-color"></i>
            <p class="text-xl font-semibold m-0">
              <button
                type="button"
                class="text-primary cursor-pointer underline bg-transparent border-0 p-0"
                (click)="signInWithGitHub()"
              >
                Sign in with GitHub
              </button>
              to look further
            </p>
            <p class="text-muted-color m-0">
              We could not find this publicly. It may be private, misspelled or
              missing.
            </p>
            @if (signedInOtherwise()) {
              <p class="text-muted-color m-0">
                You are signed in, but not with GitHub in this tab.
              </p>
            }
            @if (signInError()) {
              <p role="alert" class="m-0">{{ signInError() }}</p>
            }
          </div>
        </div>
      }
      @case ('unsupported_forge') {
        <div class="card" data-testid="unsupported-forge">
          <div class="flex flex-col items-center gap-4 p-8 text-center">
            <p class="text-xl font-semibold m-0">
              Studio can read GitHub repositories only
            </p>
            <p class="m-0">
              <a class="underline text-primary break-all" [href]="forgeUrl()">{{
                forgeUrl()
              }}</a>
            </p>
          </div>
        </div>
      }
      @case ('public') {
        @if (publicFile(); as file) {
          <app-rule-page [file]="file" [op]="op()" />
        }
      }
      @case ('loading') {
        <div class="card">
          <div class="flex items-center justify-center p-8">
            <i class="pi pi-spin pi-spinner text-4xl text-muted-color"></i>
          </div>
        </div>
      }
      @case ('error') {
        <div class="card">
          <div class="flex flex-col items-center gap-4 p-8 text-center">
            <i class="pi pi-exclamation-triangle text-4xl text-orange-500"></i>
            <p class="text-xl font-semibold m-0">{{ errorMessage() }}</p>
            <p-button label="Try again" (onClick)="refreshReadme()" />
          </div>
        </div>
      }
      @case ('no_readme') {
        <div class="card">
          <div class="flex flex-col items-center gap-4 p-8 text-center">
            <i class="pi pi-file text-4xl text-muted-color"></i>
            <p class="text-xl font-semibold m-0">
              {{ displayPath() || 'README' }}
            </p>
            <p class="text-muted-color m-0">
              @if (needsAccount()) {
                Your GitHub account cannot open this, or it does not exist.
                Studio asks GitHub only for your public profile, so a private
                repository can stay hidden.
              } @else {
                Nothing was found at this location.
              }
            </p>
          </div>
        </div>
      }
      @case ('loaded') {
        <div class="card p-6">
          <div class="flex items-center justify-between mb-4">
            <span class="text-xl font-semibold">{{
              displayPath() || 'README'
            }}</span>
            <p-button
              icon="pi pi-refresh"
              [text]="true"
              severity="secondary"
              size="small"
              (onClick)="refreshReadme()"
              [loading]="refreshing()"
            />
          </div>
          <div class="markdown-body" [innerHTML]="readmeHtml()"></div>
        </div>
      }
      @case ('handle_unresolved') {
        <div class="card" data-testid="handle-unresolved">
          <div class="flex flex-col items-center gap-4 p-8 text-center">
            <i class="pi pi-at text-4xl text-muted-color"></i>
            <p class="text-xl font-semibold m-0">{{ handleLabel() }}</p>
            <p class="text-muted-color m-0">
              Handle resolution is coming soon. The handle namespace is reserved
              in the URL contract; mapping handles to forge repositories will
              arrive in a follow-up feature.
            </p>
          </div>
        </div>
      }
    }
  `,
  styles: [
    `
      @import 'github-markdown-css/github-markdown-light.css';

      app-project-page {
        display: block;
      }
      app-project-page .markdown-body {
        background: transparent;
        color: inherit;
      }
    `,
  ],
})
export class ProjectPage implements OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly githubService = inject(GitHubService);
  private readonly publicRepos = inject(PublicRepoService);
  private readonly urlScheme = inject(UrlSchemeCoordinatesService);

  state = signal<PageState>('loading');
  readmeHtml = signal('');
  publicFile = signal<PublicFile | null>(null);
  errorMessage = signal('');
  signInError = signal('');
  refreshing = signal(false);
  handleLabel = signal('');
  /** Address of the project on a forge that Studio cannot read yet. */
  forgeUrl = signal('');
  /** Current operation mode (e.g. 'read', 'explore', 'edit'). Exposed on
   *  the host element as data-op for observable mode-switching per AC. */
  op = signal<string>('read');
  /** Current `#page=` view selector (e.g. 'features', 'plans'). Default
   *  empty string when no `#page=` hash is present. Exposed on the host
   *  element as data-page so AC:page-hash-selects-view is observable. */
  page = signal<string>('');
  /** The artifact path being rendered, for display in the card header. */
  displayPath = signal<string>('');
  /** The visitor is signed in, but not with GitHub. */
  readonly signedInOtherwise = computed(() =>
    this.authService.isAuthenticated(),
  );

  private owner = '';
  private repo = '';
  private path = '';
  private ref: string | undefined;
  /** Set once GitHub reports that the content is not public. */
  readonly needsAccount = signal(false);
  /** Cache key for the most-recent successful coordinate apply, so the
   *  reactive effect can skip re-fetching when only ?op/#page changed
   *  (same underlying content). */
  private lastLoadKey: string | null = null;
  /** Only the newest load may change the page. */
  private generation = 0;
  private privateLoad: Subscription | undefined;

  constructor() {
    // Reactive effect: re-runs whenever the UrlSchemeCoordinatesService
    // signal updates. The guard updates that signal on every URL change
    // (canonical routes use runGuardsAndResolvers:'always'), so navigating
    // between paths within the same project URL re-fetches content even
    // though Angular reuses this ProjectPage instance.
    effect(() => {
      const coords = this.urlScheme.coordinates();
      untracked(() => this.applyCoordinates(coords));
    });
    // Public content never waits for the sign-in state. Private content
    // follows the GitHub credential, and disappears with it.
    effect(() => {
      if (!this.needsAccount() || !this.authService.authReady()) return;
      const credential = this.authService.githubCredential();
      untracked(() => {
        this.readmeHtml.set('');
        if (credential) {
          this.loadContent(false);
          return;
        }
        this.begin();
        this.refreshing.set(false);
        this.state.set('not_authenticated');
      });
    });
  }

  ngOnDestroy(): void {
    this.begin();
  }

  /** specscore:implements feature/public-rule-page#req:private-stays-private
   *  Start a load. Everything still on its way for an older one is ignored. */
  private begin(): () => boolean {
    const generation = ++this.generation;
    this.privateLoad?.unsubscribe();
    return () => generation === this.generation;
  }

  private applyCoordinates(
    coords: ReturnType<UrlSchemeCoordinatesService['coordinates']>,
  ) {
    // ProjectPage consumes parsed coordinates produced by urlSchemeGuard
    // (plan studio-url-scheme). The canonical URL contract is the only
    // supported input — no legacy `?id=` fallback exists.
    if (!coords) {
      this.begin();
      this.state.set('error');
      this.errorMessage.set(
        'This page must be opened from a canonical project URL.',
      );
      return;
    }

    // Reflect ?op and #page= on the host element so AC:op-routes-to-operation
    // and AC:page-hash-selects-view are observable from Playwright/CSS
    // regardless of which URL shape the route took. These update on every
    // coords change without triggering a content re-fetch.
    this.op.set(coords.op ?? 'read');
    this.page.set(this.readPageHash());

    if (coords.kind === 'path') {
      // De-dupe key includes path + ref so a ?ref change does refetch but a
      // ?op or #page change doesn't (same underlying README at same revision).
      const loadKey = `path:${coords.git_host}/${coords.org}/${coords.repo}/${coords.path}@${coords.ref ?? ''}`;
      if (loadKey === this.lastLoadKey) return;
      this.lastLoadKey = loadKey;
      this.owner = coords.org;
      this.repo = coords.repo;
      this.path = coords.path;
      this.displayPath.set(coords.path);
      this.ref = coords.ref;
      if (!this.ref) {
        const inferred = this.inferAndPersistRef();
        if (inferred) {
          // The sidebar reads the same coordinates, so it keeps the version.
          this.lastLoadKey = null;
          this.urlScheme.set({ ...coords, ref: inferred });
          return;
        }
      }
      this.needsAccount.set(false);
      this.signInError.set('');
      this.readmeHtml.set('');
      this.publicFile.set(null);
      if (coords.git_host === 'github.com') {
        this.state.set('loading');
        void this.loadPublic(false);
        return;
      }
      // specscore:implements feature/public-rule-page#req:github-only
      // The same owner and repository on GitHub would be another project.
      this.begin();
      this.forgeUrl.set(
        `https://${coords.git_host}/${encodeURIComponent(coords.org)}/${encodeURIComponent(coords.repo)}`,
      );
      this.state.set('unsupported_forge');
      return;
    }

    // Handle shape: route shape reserved per REQ:handle-canonical-route but
    // resolution to a concrete forge repository is deferred to a future
    // Feature. No error chrome for the parsed shape itself.
    const handleKey = `handle:${coords.handle}/${coords.path}`;
    if (handleKey === this.lastLoadKey) return;
    this.lastLoadKey = handleKey;
    this.begin();
    this.needsAccount.set(false);
    this.handleLabel.set(
      `~${coords.handle}${coords.path ? '/' + coords.path : ''}`,
    );
    this.state.set('handle_unresolved');
  }

  refreshReadme() {
    this.refreshing.set(true);
    if (this.needsAccount()) this.loadContent(true);
    else void this.loadPublic(true);
  }

  async signInWithGitHub() {
    this.signInError.set('');
    try {
      // The credential effect loads private content once this has finished.
      await this.authService.signInWithGitHub();
    } catch (error) {
      console.error(error);
      this.signInError.set('Signing in did not finish. Please try again.');
    }
  }

  /**
   * Read `#page=` from the URL fragment per REQ:page-view-hash. Returns the
   * view selector ('features' | 'plans' | 'architecture' | 'tests' | …) or
   * empty string when the hash is absent or malformed. Hash is client-only
   * so this is read directly from window.location, not from the router.
   */
  private readPageHash(): string {
    if (typeof window === 'undefined') return '';
    const hash = window.location.hash; // includes the leading '#' or is ''
    if (!hash) return '';
    const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
    const params = new URLSearchParams(trimmed);
    return params.get('page') ?? '';
  }

  /**
   * Run Referer-based ref inference (REQ:ref-inference-client-side) once on
   * bootstrap when the route had no explicit ?ref. On success, push the
   * inferred ref into the URL via history.replaceState so a refresh or
   * share preserves the resolved revision. Best-effort — returns undefined
   * (and does NOT touch the URL) when the referrer is absent, opaque, or
   * from an unrecognized forge.
   */
  private inferAndPersistRef(): string | undefined {
    if (typeof document === 'undefined' || typeof window === 'undefined')
      return undefined;
    const inferred = inferRefFromReferrer(document.referrer);
    if (!inferred) return undefined;
    const url = new URL(window.location.href);
    url.searchParams.set('ref', inferred);
    window.history.replaceState(window.history.state, '', url.toString());
    return inferred;
  }

  /** Files that can answer for this path, best first. */
  private candidates(): string[] {
    if (!this.path) return ['README.md', 'readme.md', 'Readme.md'];
    return isFilePath(this.path) ? [this.path] : [`${this.path}/README.md`];
  }

  /**
   * Read the page without an account. Ask for one only when GitHub says the
   * content is not public.
   * specscore:implements feature/public-rule-page#req:exact-version
   */
  private async loadPublic(fresh: boolean): Promise<void> {
    const current = this.begin();
    const { owner, repo, ref } = this;
    const candidates = this.candidates();
    const show = (path: string, text: string, archive?: RepoArchive) => {
      this.publicFile.set({
        owner,
        repo,
        path,
        markdown: asMarkdown(path, text),
        commit: archive?.commit ?? '',
        ref,
        files: archive?.files ?? new Map(),
      });
      this.state.set('public');
    };
    try {
      let archive: RepoArchive | undefined;
      try {
        archive = await this.publicRepos.load(owner, repo, ref, fresh);
      } catch (error) {
        if (
          !(error instanceof PublicRepoError) ||
          error.code === 'not_found' ||
          error.code === 'invalid'
        )
          throw error;
      }
      if (!current()) return;
      // Without the archive, every possible name has to be tried.
      const paths = archive
        ? candidates
            .filter(
              (name) => archive.files.has(name) || archive.skipped.has(name),
            )
            .slice(0, 1)
        : candidates;
      for (const path of paths) {
        const bytes = archive?.files.get(path);
        try {
          const text = bytes
            ? new TextDecoder().decode(bytes)
            : await this.publicRepos.loadFile(
                owner,
                repo,
                path,
                archive?.commit ?? ref,
              );
          if (current()) show(path, text, archive);
          return;
        } catch (error) {
          if (!(error instanceof PublicRepoError) || error.code !== 'not_found')
            throw error;
          if (!current()) return;
        }
      }
      // The repository is public. Only this file is missing.
      this.state.set('no_readme');
    } catch (error) {
      if (!current()) return;
      const code =
        error instanceof PublicRepoError ? error.code : 'unavailable';
      if (code === 'not_found') {
        this.needsAccount.set(true);
        return;
      }
      console.error(error);
      this.errorMessage.set(
        code === 'invalid'
          ? 'This link names a version that cannot exist.'
          : code === 'too_large'
            ? 'This file is too large to show here.'
            : 'Could not load this page from GitHub.',
      );
      this.state.set('error');
    } finally {
      if (current()) this.refreshing.set(false);
    }
  }

  /**
   * Load private content with the visitor's GitHub credential:
   *   - Empty path → fetch the repository's root README (GitHub /readme endpoint).
   *   - Path looks like a file (last segment has a dot) → fetch the file directly.
   *   - Otherwise (path looks like a directory) → fetch `{path}/README.md`.
   */
  private loadContent(skipCache: boolean) {
    const current = this.begin();
    if (!skipCache) this.state.set('loading');
    const path = this.candidates()[0];
    const content = this.path
      ? this.githubService.fetchFileHtml(
          this.owner,
          this.repo,
          path,
          skipCache,
          this.ref,
        )
      : this.githubService.fetchReadmeHtml(
          this.owner,
          this.repo,
          skipCache,
          this.ref,
        );

    this.privateLoad = content.subscribe({
      next: (html) => {
        if (!current()) return;
        this.readmeHtml.set(html);
        this.state.set('loaded');
        this.refreshing.set(false);
      },
      error: (err) => {
        if (!current()) return;
        this.refreshing.set(false);
        if (err instanceof GitHubApiError && err.code === 'not_found') {
          this.state.set('no_readme');
          return;
        }
        console.error(err);
        this.errorMessage.set(
          err instanceof GitHubApiError
            ? err.message
            : 'Failed to load README.',
        );
        this.state.set('error');
      },
    });
  }
}
