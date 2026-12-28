import { Component, ViewEncapsulation, computed, input } from '@angular/core';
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
        @for (r of f.requirements; track r.slug; let first = $first) {
          <section
            class="rule-requirement"
            [id]="'req-' + r.slug"
            [attr.data-requirement]="r.slug"
          >
            <h2 class="text-xl font-semibold mt-0 mb-2">{{ name(r.slug) }}</h2>
            <div class="rule-columns">
              <div class="min-w-0">
                <div class="markdown-body" [innerHTML]="html(r.markdown)"></div>
                @for (c of r.examples; track c.slug) {
                  <div class="rule-example" [attr.data-example]="c.slug">
                    <h3 class="text-base font-semibold mt-0 mb-1">Example</h3>
                    <div
                      class="markdown-body"
                      [innerHTML]="html(c.markdown)"
                    ></div>
                  </div>
                }
              </div>
              <div class="min-w-0">
                @if (r.code.length) {
                  <app-source-blocks
                    label="Code"
                    [note]="firstWith('code') === r.slug ? codeNote : ''"
                    [blocks]="r.code"
                    [base]="blobUrl()"
                  />
                }
                @if (r.models.length) {
                  <app-source-blocks
                    label="Formal model"
                    [note]="firstWith('models') === r.slug ? modelNote : ''"
                    [blocks]="r.models"
                    [base]="blobUrl()"
                  />
                }
                @if (testsOf(r).length) {
                  <app-source-blocks
                    label="Tests"
                    [note]="firstTested() === r.slug ? testNote : ''"
                    [blocks]="testsOf(r)"
                    [base]="blobUrl()"
                  />
                }
                @if (file().commit && !r.code.length) {
                  <p class="text-muted-color m-0">
                    No code points to this requirement.
                  </p>
                }
              </div>
            </div>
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
      app-rule-page .rule-columns {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 1.5rem;
      }
      app-rule-page .rule-example {
        border-left: 3px solid var(--primary-color);
        padding-left: 1rem;
        margin-top: 1rem;
      }
      @media (min-width: 1200px) {
        app-rule-page .rule-columns {
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 2.5rem;
        }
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
    'The same rule described a second time, so that a computer can prove statements about it. The proof is about this model. A separate comparison checks that the code agrees with it.';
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
  readonly firstTested = computed(
    () =>
      this.feature()?.requirements.find((r) => this.testsOf(r).length)?.slug,
  );

  firstWith(kind: 'code' | 'models'): string | undefined {
    return this.feature()?.requirements.find((r) => r[kind].length)?.slug;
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
