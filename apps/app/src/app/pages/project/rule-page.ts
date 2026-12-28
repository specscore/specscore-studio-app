import {
  Component,
  computed,
  input,
  linkedSignal,
  ViewEncapsulation,
} from '@angular/core';
import {
  renderMarkdown,
  type MarkdownPlace,
} from '@/app/core/public-repo/markdown';
import {
  parseFeature,
  readable,
  sourceBlocks,
} from '@/app/core/public-repo/spec-document';
import { SourceBlocksComponent } from './source-blocks';

export interface PublicFile {
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly markdown: string;
  /** Exact commit, or '' when only this file could be loaded. */
  readonly commit: string;
  /** Version asked for in the link. */
  readonly ref?: string;
  readonly files: ReadonlyMap<string, Uint8Array>;
}

export interface GitHubAction {
  readonly op: string;
  readonly label: string;
  readonly hint: string;
  readonly href: string;
}

/** Slug of `spec/features/{slug}/README.md`, or '' for any other file. */
export function featureSlug(path: string): string {
  return /^spec\/features\/(.+)\/README\.md$/.exec(path)?.[1] ?? '';
}

/** The file on GitHub at the version being shown. */
export function fileUrl(file: PublicFile): string {
  const part = (value: string) =>
    value.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${file.owner}/${file.repo}/blob/${part(file.commit || file.ref || 'HEAD')}/${part(file.path)}`;
}

/** What a visitor can do with this file on GitHub.
 *  specscore:implements feature/public-rule-page#req:honest-actions */
export function githubActions(
  file: PublicFile,
  title: string,
  page: string,
  op = '',
): GitHubAction[] {
  const repo = `https://github.com/${file.owner}/${file.repo}`;
  // A question must keep pointing to the text it is about.
  const link =
    file.commit || file.ref
      ? `${page}?ref=${encodeURIComponent(file.commit || file.ref || '')}`
      : page;
  const issue = (kind: string) =>
    `${repo}/issues/new?title=${encodeURIComponent(`${kind}: ${title}`)}&body=${encodeURIComponent(`\n\nAbout ${link}`)}`;
  const path = file.path.split('/').map(encodeURIComponent).join('/');
  const edit = file.ref
    ? {
        label: 'View on GitHub',
        hint: 'Opens this version of the file. Edit it from a branch.',
        href: fileUrl(file),
      }
    : {
        label: 'Edit on GitHub',
        hint: 'Opens the newest file. Use the pencil there to edit it.',
        href: `${repo}/blob/HEAD/${path}`,
      };
  const actions: GitHubAction[] = [
    {
      op: 'ask',
      label: 'Ask a question',
      hint: 'Opens a new issue on GitHub.',
      href: issue('Question'),
    },
    {
      op: 'request-change',
      label: 'Request a change',
      hint: 'Opens a new issue on GitHub.',
      href: issue('Change'),
    },
    { op: 'edit', ...edit },
  ];
  return actions.sort((a, b) => Number(b.op === op) - Number(a.op === op));
}

@Component({
  selector: 'app-rule-page',
  standalone: true,
  imports: [SourceBlocksComponent],
  encapsulation: ViewEncapsulation.None,
  template: `
    @if (feature(); as f) {
      <article class="card p-4 md:p-6" data-testid="rule-page">
        <header>
          <h1 class="text-3xl font-semibold mt-0 mb-2">{{ f.title }}</h1>
          <p class="text-sm text-muted-color m-0">
            {{ f.status }}
            @if (f.status) {
              ·
            }
            <a
              class="underline"
              target="_blank"
              rel="noopener"
              [href]="repoUrl()"
              >{{ file().owner }}/{{ file().repo }}</a
            >
            @if (file().commit) {
              · version
              <a
                class="underline"
                target="_blank"
                rel="noopener"
                data-testid="commit"
                [href]="repoUrl() + '/commit/' + file().commit"
                >{{ file().commit.slice(0, 7) }}</a
              >
            }
          </p>
        </header>
        <div
          class="markdown-body mt-4 text-lg"
          [innerHTML]="html(f.summary)"
        ></div>
        <nav
          class="flex flex-wrap gap-x-5 gap-y-1 mt-3 mb-2"
          aria-label="Take part"
        >
          @for (action of actions(); track action.op) {
            <a
              class="underline text-primary py-2"
              target="_blank"
              rel="noopener"
              [class.font-bold]="action.op === op()"
              [attr.data-op-link]="action.op"
              [title]="action.hint"
              [href]="action.href"
              >{{ action.label }}</a
            >
          }
        </nav>
        @if (chosen(); as action) {
          <p class="m-0 mb-3" data-testid="chosen-action">
            {{ action.label }}: {{ action.hint }}
          </p>
        }
        @if (!file().commit) {
          <p
            role="status"
            class="border-l-4 border-orange-400 pl-3"
            data-testid="no-linked-code"
          >
            This repository could not be downloaded as a whole, so its linked
            code and exact version are not shown.
          </p>
        }
        @if (f.problem) {
          <h2 class="text-xl font-semibold mt-6 mb-2">Why it exists</h2>
          <div class="markdown-body" [innerHTML]="html(f.problem)"></div>
        }
        @for (r of f.requirements; track r.slug) {
          <section
            class="rule-requirement"
            [id]="'req-' + r.slug"
            [attr.data-requirement]="r.slug"
          >
            <h2 class="text-xl font-semibold mt-0 mb-2">{{ name(r.slug) }}</h2>
            <div class="rule-row" [class.rule-row-proof]="proofs().has(r.slug)">
              <div class="min-w-0" data-column="spec">
                <h3 class="rule-label">Specification</h3>
                <div class="markdown-body" [innerHTML]="html(r.markdown)"></div>
              </div>
              <div class="min-w-0" data-column="code">
                @if (r.code.length) {
                  <app-source-blocks
                    [label]="codeLabel()"
                    [note]="firstCoded() === r.slug ? codeNote : ''"
                    [blocks]="r.code"
                    [base]="blobUrl()"
                  />
                } @else if (file().commit) {
                  <h3 class="rule-label">{{ codeLabel() }}</h3>
                  <p class="text-muted-color m-0">
                    No code points to this requirement.
                  </p>
                }
                @if (r.models.length) {
                  <button
                    type="button"
                    class="text-primary underline bg-transparent border-0 px-0 py-2 cursor-pointer"
                    [attr.aria-expanded]="proofs().has(r.slug)"
                    [attr.aria-controls]="'proof-' + r.slug"
                    (click)="toggleProof(r.slug)"
                  >
                    {{
                      proofs().has(r.slug)
                        ? 'Hide the proof'
                        : 'Show the proof'
                    }}<span class="sr-only"> for {{ name(r.slug) }}</span>
                  </button>
                }
              </div>
              @if (r.models.length) {
                <div
                  class="min-w-0"
                  data-column="model"
                  [id]="'proof-' + r.slug"
                  [hidden]="!proofs().has(r.slug)"
                >
                  @if (proofs().has(r.slug)) {
                    <app-source-blocks
                      [label]="modelLabel()"
                      [note]="modelNote"
                      [blocks]="r.models"
                      [base]="blobUrl()"
                    />
                  }
                </div>
              }
            </div>
            @for (c of r.examples; track c.slug) {
              <div class="rule-example" [attr.data-example]="c.slug">
                <h3 class="text-base font-semibold mt-0 mb-1">Example</h3>
                <div class="markdown-body" [innerHTML]="html(c.markdown)"></div>
              </div>
            }
            @if (testsOf(r); as tests) {
              @if (tests.length) {
                <details class="mt-4" data-testid="tests">
                  <summary class="cursor-pointer py-2">
                    Tests ({{ tests.length }})
                  </summary>
                  <app-source-blocks
                    label="Tests"
                    [note]="firstTested() === r.slug ? testNote : ''"
                    [blocks]="tests"
                    [base]="blobUrl()"
                  />
                </details>
              }
            }
          </section>
        }
        @if (f.moreExamples.length) {
          <h2 class="text-xl font-semibold mt-8 mb-2">More examples</h2>
          @for (c of f.moreExamples; track c.slug) {
            <div class="rule-example" [attr.data-example]="c.slug">
              <h3 class="text-base font-semibold mt-0 mb-1">
                {{ name(c.slug) }}
              </h3>
              <div class="markdown-body" [innerHTML]="html(c.markdown)"></div>
              @if (c.tests.length) {
                <app-source-blocks
                  label="Tests"
                  [blocks]="c.tests"
                  [base]="blobUrl()"
                />
              }
            </div>
          }
        }
        @if (f.rest) {
          <div class="markdown-body mt-8" [innerHTML]="html(f.rest)"></div>
        }
      </article>
    } @else {
      <article class="card p-4 md:p-6" data-testid="public-file">
        <p class="text-sm text-muted-color mt-0 break-all">
          {{ file().path }}
          @if (file().commit) {
            · version
            <a
              class="underline"
              target="_blank"
              rel="noopener"
              data-testid="commit"
              [href]="repoUrl() + '/commit/' + file().commit"
              >{{ file().commit.slice(0, 7) }}</a
            >
          } @else {
            · version not known
          }
          ·
          <a class="underline" target="_blank" rel="noopener" [href]="address()"
            >GitHub</a
          >
        </p>
        <div class="markdown-body" [innerHTML]="html(file().markdown)"></div>
      </article>
    }
  `,
  styles: [
    `
      app-rule-page {
        display: block;
        overflow-wrap: anywhere;
      }
      app-rule-page article > header h1 {
        font-size: 1.75rem;
        line-height: 1.2;
        margin: 0 0 0.5rem;
      }
      app-rule-page article h2 {
        font-size: 1.375rem;
        line-height: 1.3;
      }
      app-rule-page article h3 {
        font-size: 1rem;
        line-height: 1.4;
      }
      app-rule-page header + .markdown-body {
        margin-top: 1rem;
      }
      app-rule-page .markdown-body {
        overflow-wrap: anywhere;
      }
      app-rule-page .markdown-body table {
        display: block;
        overflow-x: auto;
      }
      app-rule-page .rule-requirement {
        border-top: 1px solid var(--surface-border);
        margin-top: 2rem;
        padding-top: 1.5rem;
      }
      app-rule-page article {
        container-type: inline-size;
      }
      app-rule-page .rule-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 1rem 1.5rem;
        padding: 0.75rem 0;
      }
      app-rule-page .rule-label {
        margin: 0 0 0.5rem;
        font-weight: 600;
      }
      @container (min-width: 640px) {
        app-rule-page .rule-row {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        app-rule-page .rule-row-proof [data-column='model'] {
          grid-column: 1 / -1;
        }
      }
      @container (min-width: 960px) {
        app-rule-page .rule-row-proof {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        app-rule-page .rule-row-proof [data-column='model'] {
          grid-column: auto;
        }
      }
      app-rule-page .rule-example {
        border-left: 3px solid var(--primary-color);
        padding-left: 1rem;
        margin-top: 1rem;
      }
    `,
  ],
})
export class RulePage {
  readonly file = input.required<PublicFile>();
  readonly op = input('');

  // specscore:implements feature/public-rule-page#req:explain-in-place
  readonly codeNote = 'What actually runs.';
  readonly modelNote =
    'The same rule described a second time, so that a computer can prove statements about it. The proof is about this description, not about the code itself. Studio shows it but does not run it.';
  readonly testNote = 'Checks that run the code on chosen cases.';
  readonly name = readable;
  readonly address = computed(() => fileUrl(this.file()));

  readonly repoUrl = computed(
    () => `https://github.com/${this.file().owner}/${this.file().repo}`,
  );
  readonly blobUrl = computed(
    () => `${this.repoUrl()}/blob/${this.file().commit || 'HEAD'}/`,
  );
  private readonly place = computed<MarkdownPlace>(() => {
    const { owner, repo, path, commit, ref } = this.file();
    return { owner, repo, path, ref: commit || ref || 'HEAD' };
  });
  readonly feature = computed(() => {
    const file = this.file();
    const slug = featureSlug(file.path);
    return slug
      ? parseFeature(file.markdown, sourceBlocks(file.files, slug), slug)
      : null;
  });
  readonly actions = computed(() =>
    githubActions(
      this.file(),
      this.feature()?.title || this.file().path,
      window.location.href.split(/[?#]/)[0],
      this.op(),
    ),
  );
  readonly chosen = computed(() =>
    this.actions().find((a) => a.op === this.op()),
  );
  // specscore:implements feature/public-rule-page#req:three-columns
  /** Requirements whose proof is open. Another file starts with none. */
  readonly proofs = linkedSignal<PublicFile, ReadonlySet<string>>({
    source: this.file,
    computation: () => new Set<string>(),
  });
  readonly modelLabel = computed(() => this.language('models', 'Formal model'));
  readonly codeLabel = computed(() => this.language('code', 'Code'));
  readonly firstCoded = computed(
    () => this.feature()?.requirements.find((r) => r.code.length)?.slug,
  );
  readonly firstTested = computed(
    () =>
      this.feature()?.requirements.find((r) => this.testsOf(r).length)?.slug,
  );

  /** Name a column after its language when it has only one. */
  private language(kind: 'code' | 'models', otherwise: string): string {
    const names = new Set(
      this.feature()?.requirements.flatMap((r) =>
        r[kind].map((block) => block.language),
      ),
    );
    return names.size === 1 ? [...names][0] : otherwise;
  }

  toggleProof(slug: string): void {
    const next = new Set(this.proofs());
    if (!next.delete(slug)) next.add(slug);
    this.proofs.set(next);
  }

  /** Tests of the requirement and of its examples, each once. */
  testsOf(
    r: NonNullable<ReturnType<typeof this.feature>>['requirements'][number],
  ) {
    const seen = new Set<string>();
    return [...r.tests, ...r.examples.flatMap((c) => c.tests)].filter((b) => {
      const key = `${b.path}:${b.to}`;
      return !seen.has(key) && seen.add(key);
    });
  }

  html(markdown: string): string {
    return renderMarkdown(markdown, this.place());
  }
}
