import { TestBed } from '@angular/core/testing';
import {
  RulePage,
  featureSlug,
  githubActions,
  type PublicFile,
} from './rule-page';
import {
  parseFeature,
  readable,
  sections,
  sourceBlocks,
} from '@/app/core/public-repo/spec-document';
import { resolveLink } from '@/app/core/public-repo/markdown';

/** Kept apart, so that tools do not take the samples for real references. */
const MARK = 'specscore';

const SPEC = `---
status: Implementing
---

# Feature: Farm production

> [SpecsCore.**Studio**](https://specscore.studio): | [Explore](https://specscore.studio/x) |
**Status:** Implementing
**Source Ideas:** —

## Summary

Build beside your city.

## Behavior

#### REQ: build

Pay one wood. See [the pack](../../../pack/farm.star).

\`\`\`md
#### REQ: not-real
\`\`\`

#### REQ: city-link

Farms need a city.

#### REQ: unwritten

Nothing yet.

## Acceptance Criteria

### AC: build

**Given** a city

### AC: fall (verifies REQ:city-link, REQ:build)

**Given** a fallen city

### AC: stray

**Given** something else

## Open Questions

None at this time.

---
*This document follows the https://specscore.org/feature-specification*
`;

const STAR = `# ${MARK}:implements feature/farm#req:build
# ${MARK}:implements feature/farm#req:city-link
def propose():
    return "built"

# ${MARK}:implements feature/other#req:build
def other():
    pass
`;
const file = (over: Partial<PublicFile> = {}): PublicFile => ({
  owner: 'ana',
  repo: 'rule',
  path: 'spec/features/farm/README.md',
  markdown: SPEC,
  commit: 'b'.repeat(40),
  files: new Map(
    Object.entries({
      'pack/farm.star': STAR,
      'pack/Farm.lean': `-- ${MARK}:formalizes feature/farm#req:build\ntheorem once : True := trivial\n`,
      'farm_test.go': `// ${MARK}:verifies feature/farm#ac:build\nfunc TestBuild() {\n${'\tstep()\n'.repeat(30)}}\n`,
      'README.md': `${MARK}:implements feature/farm#req:build`,
      Makefile: `${MARK}:implements feature/farm#req:build`,
    }).map(([path, text]) => [path, new TextEncoder().encode(text)]),
  ),
  ...over,
});

function render(over: Partial<PublicFile> = {}, op = ''): HTMLElement {
  const fixture = TestBed.createComponent(RulePage);
  fixture.componentRef.setInput('file', file(over));
  fixture.componentRef.setInput('op', op);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('spec documents', () => {
  it('ignores headings inside code fences', () => {
    expect(
      sections('# A\n~~~\n# no\n```\n~~~\n## B').map((s) => s.title),
    ).toEqual(['', 'A', 'B']);
  });

  it('joins requirements with sources and examples', () => {
    const f = parseFeature(SPEC, sourceBlocks(file().files, 'farm'));
    expect([f.title, f.status, f.summary, f.rest]).toEqual([
      'Farm production',
      'Implementing',
      'Build beside your city.',
      '',
    ]);
    expect(
      f.requirements.map((r) => [
        r.slug,
        r.code.length,
        r.models.length,
        r.examples.map((c) => c.slug),
      ]),
    ).toEqual([
      ['build', 1, 1, ['build']],
      ['city-link', 1, 0, ['fall']],
      ['unwritten', 0, 0, []],
    ]);
    expect(f.moreExamples.map((c) => c.slug)).toEqual(['stray']);
    expect(f.requirements[1].code[0]).toMatchObject({
      path: 'pack/farm.star',
      from: 2,
      to: 4,
      language: 'Starlark',
      code: 'def propose():\n    return "built"',
    });
  });

  it('names slugs and finds feature files', () => {
    expect(readable('city-link')).toBe('City link');
    expect([
      featureSlug('spec/features/a/b/README.md'),
      featureSlug('README.md'),
      featureSlug('spec/features/README.md'),
    ]).toEqual(['a/b', '', '']);
  });
});

describe('links', () => {
  const place = {
    owner: 'ana',
    repo: 'rule',
    ref: 'c1',
    path: 'spec/features/farm/README.md',
  };
  it('resolves repository links at the shown version', () => {
    expect(resolveLink('../x.md#y', place)).toBe(
      'https://github.com/ana/rule/blob/c1/spec/features/x.md#y',
    );
    expect(resolveLink('/a.md', place)).toBe(
      'https://github.com/ana/rule/blob/c1/a.md',
    );
    expect(resolveLink('p.png', place, true)).toBe(
      'https://github.com/ana/rule/raw/c1/spec/features/farm/p.png',
    );
    expect(resolveLink('#here', place)).toBe(
      'https://github.com/ana/rule/blob/c1/spec/features/farm/README.md#here',
    );
    expect(resolveLink('../../../../../../other/repo', place)).toBe(
      'https://github.com/ana/rule/blob/c1/other/repo',
    );
    expect(resolveLink('mailto:a@example.com', place)).toBe(
      'mailto:a@example.com',
    );
  });
  it('drops other schemes', () => {
    for (const bad of [
      'javascript:alert(1)',
      ' JaVaScRiPt:alert(1)',
      'data:text/html,x',
      'vbscript:x',
      'https://[',
    ])
      expect(resolveLink(bad, place), bad).toBe('');
    expect(resolveLink('mailto:a@example.com', place, true)).toBe('');
  });
});

// specscore:verifies feature/public-rule-page#ac:farm-signed-out
describe('RulePage', () => {
  it('shows each requirement beside its code, model, tests and example', () => {
    const page = render();
    const build = page.querySelector('[data-requirement=build]') as HTMLElement;
    expect(
      [...build.querySelectorAll('app-source-blocks h3')].map((h) =>
        h.textContent?.trim(),
      ),
    ).toEqual(['Starlark', 'Tests']);
    expect(
      build.querySelector('[data-column=code] .rule-code')?.textContent,
    ).toContain('def propose');
    expect(
      build
        .querySelector('[data-column=code] figcaption a')
        ?.getAttribute('href'),
    ).toBe(
      `https://github.com/ana/rule/blob/${'b'.repeat(40)}/pack/farm.star#L1-L4`,
    );
    expect(
      page.querySelector('[data-requirement=city-link]')?.textContent,
    ).not.toContain('What actually runs.');
    expect(
      page.querySelector('[data-requirement=unwritten]')?.textContent,
    ).toContain('No code points to this requirement.');
    expect(page.querySelector('[data-testid=commit]')?.textContent).toBe(
      'bbbbbbb',
    );
    expect(page.textContent).not.toContain('Explore');
  });

  it('shortens long blocks and opens them', () => {
    const fixture = TestBed.createComponent(RulePage);
    fixture.componentRef.setInput('file', file());
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const button = page.querySelector(
      'app-source-blocks button',
    ) as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Show all 32 lines');
    button.click();
    fixture.detectChanges();
    expect(button.textContent?.trim()).toBe('Show less');
    expect(
      button
        .closest('figure')
        ?.querySelector('.rule-code')
        ?.textContent?.split('\n').length,
    ).toBe(32);
    button.click();
    fixture.detectChanges();
    expect(button.textContent?.trim()).toBe('Show all 32 lines');
  });

  // specscore:verifies feature/public-rule-page#ac:too-large
  it('says when linked code could not be loaded', () => {
    const page = render({ commit: '', files: new Map() });
    expect(page.querySelector('[data-testid=no-linked-code]')).toBeTruthy();
    expect(page.textContent).toContain('Pay one wood');
    expect(page.textContent).not.toContain('No code points');
  });

  // specscore:verifies feature/public-rule-page#ac:hostile-text
  it('runs nothing from a hostile specification', () => {
    const evil = SPEC.replace(
      'Pay one wood.',
      '<script>x()</script><img src="x" onerror="x()"><a href="javascript:x()">raw</a> [md](javascript:x()) <iframe src="https://evil.example"></iframe>',
    );
    const page = render({ markdown: evil });
    expect(page.querySelector('script, iframe, [onerror]')).toBeNull();
    for (const a of page.querySelectorAll('a'))
      expect(a.getAttribute('href') ?? '').not.toMatch(/^\s*javascript:/i);
  });

  // specscore:verifies feature/public-rule-page#ac:actions
  it('puts the requested action first and links to GitHub', () => {
    const actions = githubActions(
      file({ ref: 'v1' }),
      'Farm',
      'https://specscore.studio/app/x',
      'edit',
    );
    expect(actions.map((a) => a.op)).toEqual(['edit', 'ask', 'request-change']);
    expect(actions[0].label).toBe('View on GitHub');
    expect(actions[0].href).toBe(
      `https://github.com/ana/rule/blob/${'b'.repeat(40)}/spec/features/farm/README.md`,
    );
    expect(new URL(actions[1].href).searchParams.get('title')).toBe(
      'Question: Farm',
    );
    expect(new URL(actions[1].href).searchParams.get('body')).toContain(
      `https://specscore.studio/app/x?ref=${'b'.repeat(40)}`,
    );
    expect(
      githubActions(file(), 'Farm', 'x').find((a) => a.op === 'edit'),
    ).toMatchObject({
      label: 'Edit on GitHub',
      href: 'https://github.com/ana/rule/blob/HEAD/spec/features/farm/README.md',
    });
    expect(
      render({}, 'request-change').querySelector('[data-testid=chosen-action]')
        ?.textContent,
    ).toContain('Request a change');
    expect(
      render({}, 'explore').querySelector('[data-testid=chosen-action]'),
    ).toBeNull();
  });

  it('shows an ordinary file', () => {
    const page = render({
      path: 'README.md',
      markdown: '# Hello\n\n<img src="a.png" alt="A">',
    });
    expect(
      page.querySelector('[data-testid=public-file] h1')?.textContent,
    ).toBe('Hello');
    expect(page.querySelector('img')?.getAttribute('src')).toBe(
      `https://github.com/ana/rule/raw/${'b'.repeat(40)}/a.png`,
    );
  });

  it('links an ordinary file to itself whatever the action', () => {
    const page = render({ path: 'README.md', markdown: 'Hi' }, 'edit');
    const link = [...page.querySelectorAll('a')].find(
      (a) => a.textContent === 'GitHub',
    );
    expect(link?.getAttribute('href')).toBe(
      `https://github.com/ana/rule/blob/${'b'.repeat(40)}/README.md`,
    );
  });

  it('applies one link rule to Markdown and HTML', () => {
    const page = render({
      path: 'docs/a.md',
      markdown:
        '<a href="tel:1">t</a> <a href="../b.md">b</a> [c](../c.md) <img src="p.png" srcset="https://evil.example/x 2x">',
    });
    const links = [...page.querySelectorAll('.markdown-body a')].map((a) =>
      a.getAttribute('href'),
    );
    const base = `https://github.com/ana/rule/blob/${'b'.repeat(40)}`;
    expect(links).toEqual([null, `${base}/b.md`, `${base}/c.md`]);
    expect(page.querySelector('[srcset]')).toBeNull();
  });
});

describe('real SpecsCore forms', () => {
  it('reads a Requirements line and keeps deeper headings with their requirement', () => {
    const f = parseFeature(
      '# Feature: Todo\n\n#### REQ: title-required\n\nNeeded.\n\n##### Notes\n\nMore.\n\n### AC: item-validation\n\n**Requirements:** todo-item/manage#req:title-required, todo-item/manage#req:other\n\nRejected.',
      new Map(),
      'todo-item/manage',
    );
    expect(f.requirements[0].markdown).toContain('##### Notes');
    expect(f.requirements[0].examples.map((c) => c.slug)).toEqual([
      'item-validation',
    ]);
    expect([f.moreExamples, f.rest]).toEqual([[], '']);
  });

  it('reads a large generated file in one pass', () => {
    const lines = [
      ...Array(4000).fill(`# ${MARK}:implements feature/farm#req:build`),
      ...Array(20000).fill('x = 1'),
    ];
    const started = performance.now();
    const blocks = sourceBlocks(
      new Map([['a.star', new TextEncoder().encode(lines.join('\n'))]]),
      'farm',
    ).get('req:build');
    expect(blocks).toHaveLength(40);
    expect(blocks?.[0].code).toBe(blocks?.[39].code);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('never lets tests hide the code', () => {
    const files = new Map([
      [
        'a_test.go',
        new TextEncoder().encode(
          `// ${MARK}:verifies feature/farm#req:build\nx\n`.repeat(50),
        ),
      ],
      [
        'z.star',
        new TextEncoder().encode(
          `# ${MARK}:implements feature/farm#req:build\nrule = 1\n`,
        ),
      ],
    ]);
    const kinds = sourceBlocks(files, 'farm')
      .get('req:build')
      ?.map((b) => b.kind);
    expect(kinds).toHaveLength(41);
    expect(kinds).toContain('implements');
  });

  it('leaves examples of other features outside', () => {
    const text = (path: string) =>
      `# Feature: F\n\n#### REQ: example\n\nA.\n\n### AC: case\n\n**Requirements:** ${path}#req:example\n\nB.`;
    const placed = (path: string) =>
      parseFeature(text(path), new Map(), 'farm').requirements[0].examples
        .length;
    expect(
      ['farm', 'feature/farm', '', 'parent', 'parent/farm'].map(placed),
    ).toEqual([1, 1, 1, 0, 0]);
  });

  it('reads a plain name in a Requirements line', () => {
    const f = parseFeature(
      '# Feature: F\n\n#### REQ: example\n\nA.\n\n#### REQ: other\n\nB.\n\n### AC: example\n\n**Requirements:** REQ:other\n\nC.',
      new Map(),
      'farm',
    );
    expect(f.requirements.map((r) => r.examples.length)).toEqual([0, 1]);
  });

  it('follows the target of a linked requirement, not its label', () => {
    const local = (reference: string) =>
      parseFeature(
        `# Feature: F\n\n#### REQ: other\n\nA.\n\n### AC: case\n\n**Requirements:** ${reference}\n\nB.`,
        new Map(),
        'farm',
      ).requirements[0].examples.length;
    expect(
      [
        '[REQ:other](#req:other)',
        '[REQ:other](farm#req:other)',
        '[REQ:other](#req-other)',
        '[REQ:other](#req:other)-related',
        '[REQ:other](./README.md#req:other)',
        'REQ:[other](#req-other)',
        'REQ:[`other`](#req-other)',
        'REQ:[other](<#req-other>)',
        'REQ:[other]( #req-other )',
        '[#req:other](#req-other)',
        'REQ:other[details](./notes.md)',
        'REQ:other, see [notes](./notes.md)',
        '[REQ:other](parent#req:other)',
        '[REQ:other](../parent/README.md#req-other)',
        '[REQ:other](../parent/README.md#req:other)',
        'REQ:[other](../parent/README.md#req-other)',
        'REQ:[other](#req-build)',
      ].map(local),
    ).toEqual([...Array(12).fill(1), ...Array(5).fill(0)]);
  });

  // specscore:verifies feature/public-rule-page#ac:three-columns
  it('shows a proof only while its button is pressed', () => {
    const fixture = TestBed.createComponent(RulePage);
    fixture.componentRef.setInput('file', file());
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const build = page.querySelector('[data-requirement=build]') as HTMLElement;
    const button = build.querySelector(
      '[aria-controls=proof-build]',
    ) as HTMLButtonElement;
    const press = () => {
      button.click();
      fixture.detectChanges();
    };
    expect(page.textContent).not.toContain('Lean');
    expect(button.textContent).toContain('Show the proof');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    press();
    const proof = build.querySelector('#proof-build') as HTMLElement;
    expect(proof.hidden).toBe(false);
    expect(proof.querySelector('h3')?.textContent).toBe('Lean');
    expect(proof.textContent).toContain('Studio shows it but does not run it.');
    expect(button.textContent).toContain('Hide the proof');
    expect(
      page.querySelectorAll('[data-column=model]:not([hidden])'),
    ).toHaveLength(1);
    press();
    expect(proof.hidden).toBe(true);
    expect(page.textContent).not.toContain('Lean');
    press();
    fixture.componentRef.setInput('file', file());
    fixture.detectChanges();
    expect(page.textContent).not.toContain('Lean');
  });
});
