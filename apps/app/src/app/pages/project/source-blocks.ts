import { Component, computed, input, signal } from '@angular/core';
import type { SourceBlock } from '@/app/core/public-repo/spec-document';

const SHORT = 14;

/** Blocks of one kind: code, formal model or tests. */
@Component({
  selector: 'app-source-blocks',
  standalone: true,
  template: `
    <section class="min-w-0">
      <h3 class="rule-label">{{ label() }}</h3>
      @if (note()) {
        <p class="text-sm text-muted-color mt-1 mb-0">{{ note() }}</p>
      }
      @for (block of blocks(); track block.path + block.from) {
        <figure class="mx-0 mt-2 mb-3">
          <figcaption class="text-sm mb-1 break-all">
            <a
              class="text-primary underline"
              target="_blank"
              rel="noopener"
              [href]="address(block)"
              >{{ block.path }}</a
            >
            @if (block.language !== label()) {
              <span class="text-muted-color"> · {{ block.language }}</span>
            }
          </figcaption>
          @if (block.start > block.to) {
            <p class="text-muted-color m-0">No lines follow this comment.</p>
          } @else {
            <div class="rule-pane">
              <pre class="rule-lines" aria-hidden="true">{{
                numbers(block)
              }}</pre>
              <pre
                class="rule-code"
                tabindex="0"
                role="region"
                [attr.aria-label]="
                  label() + ' in ' + block.path + ', ' + range(block)
                "
              ><code>{{ shown(block) }}</code></pre>
            </div>
          }
          @if (length(block) > short) {
            <button
              type="button"
              class="text-primary underline bg-transparent border-0 px-0 py-2 cursor-pointer text-sm"
              [attr.aria-expanded]="open().has(block)"
              (click)="toggle(block)"
            >
              {{
                open().has(block)
                  ? 'Show less'
                  : 'Show all ' + length(block) + ' lines'
              }}
            </button>
          }
        </figure>
      }
    </section>
  `,
  styles: [
    `
      .rule-pane {
        display: flex;
        max-width: 100%;
        background: var(--surface-ground);
        border: 1px solid var(--surface-border);
        border-radius: 6px;
        overflow: hidden;
      }
      .rule-pane pre {
        margin: 0;
        padding: 0.75rem;
        font-size: 0.8125rem;
        line-height: 1.5;
        white-space: pre;
      }
      .rule-pane .rule-lines {
        padding-right: 0;
        text-align: right;
        color: var(--text-color-secondary);
        user-select: none;
      }
      .rule-pane .rule-code {
        flex: 1;
        min-width: 0;
        overflow-x: auto;
        color: var(--text-color);
      }
    `,
  ],
})
export class SourceBlocksComponent {
  readonly label = input.required<string>();
  readonly note = input('');
  readonly blocks = input.required<readonly SourceBlock[]>();
  /** `https://github.com/{owner}/{repo}/blob/{commit}/` */
  readonly base = input.required<string>();

  readonly short = SHORT;
  readonly open = signal<ReadonlySet<SourceBlock>>(new Set());
  private readonly lines = computed(
    () => new Map(this.blocks().map((b) => [b, b.code.split('\n')])),
  );

  length(block: SourceBlock): number {
    return this.lines().get(block)?.length ?? 0;
  }

  shown(block: SourceBlock): string {
    const lines = this.lines().get(block) ?? [];
    return (this.open().has(block) ? lines : lines.slice(0, SHORT)).join('\n');
  }

  toggle(block: SourceBlock): void {
    const next = new Set(this.open());
    if (!next.delete(block)) next.add(block);
    this.open.set(next);
  }

  /** Real line numbers of the lines on screen. */
  numbers(block: SourceBlock): string {
    const count = this.shown(block).split('\n').length;
    return Array.from({ length: count }, (_, i) => block.start + i).join('\n');
  }

  /** The lines on screen in words, because their numbers are decoration. */
  range(block: SourceBlock): string {
    const last = block.start + this.shown(block).split('\n').length - 1;
    return last > block.start
      ? `lines ${block.start} to ${last}`
      : `line ${block.start}`;
  }

  address(block: SourceBlock): string {
    const path = block.path.split('/').map(encodeURIComponent).join('/');
    return `${this.base()}${path}#L${block.from}-L${block.to}`;
  }
}
