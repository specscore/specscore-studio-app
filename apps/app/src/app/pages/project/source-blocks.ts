import { Component, computed, input, signal } from '@angular/core';
import type { SourceBlock } from '@/app/core/public-repo/spec-document';

const SHORT = 14;

/** Blocks of one kind: code, formal model or tests. */
@Component({
  selector: 'app-source-blocks',
  standalone: true,
  template: `
    <section class="min-w-0">
      <h3 class="text-base font-semibold m-0">{{ label() }}</h3>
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
            <span class="text-muted-color">
              · {{ block.language }} · lines {{ block.from }}–{{
                block.to
              }}</span
            >
          </figcaption>
          <pre
            class="rule-code"
            tabindex="0"
            role="region"
            [attr.aria-label]="
              label() + ' in ' + block.path + ', line ' + block.from
            "
          ><code>{{ shown(block) }}</code></pre>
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
      .rule-code {
        margin: 0;
        padding: 0.75rem;
        overflow-x: auto;
        max-width: 100%;
        font-size: 0.8125rem;
        line-height: 1.5;
        white-space: pre;
        background: var(--surface-ground);
        color: var(--text-color);
        border: 1px solid var(--surface-border);
        border-radius: 6px;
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

  address(block: SourceBlock): string {
    const path = block.path.split('/').map(encodeURIComponent).join('/');
    return `${this.base()}${path}#L${block.from}-L${block.to}`;
  }
}
