// Splits a SpecsCore feature into requirements and examples, and finds the
// code, model and tests whose comments point to them.
// specscore:implements feature/public-rule-page#req:linked-sources
// specscore:implements feature/public-rule-page#req:examples-with-requirement

export type SourceKind = 'implements' | 'formalizes' | 'verifies';

export interface SourceBlock {
  readonly kind: SourceKind;
  readonly path: string;
  readonly language: string;
  readonly from: number;
  /** Line of the first line of `code`. */
  readonly start: number;
  readonly to: number;
  readonly code: string;
}

export interface Criterion {
  readonly slug: string;
  readonly markdown: string;
  readonly tests: readonly SourceBlock[];
}

export interface Requirement {
  readonly slug: string;
  readonly markdown: string;
  readonly code: readonly SourceBlock[];
  readonly models: readonly SourceBlock[];
  readonly tests: readonly SourceBlock[];
  readonly examples: readonly Criterion[];
}

export interface FeatureDocument {
  readonly title: string;
  readonly status: string;
  readonly summary: string;
  readonly problem: string;
  readonly requirements: readonly Requirement[];
  readonly moreExamples: readonly Criterion[];
  /** Sections without a place of their own, in their original order. */
  readonly rest: string;
}

interface Section {
  readonly level: number;
  readonly title: string;
  readonly body: string;
}

const LANGUAGES: Readonly<Record<string, string>> = {
  star: 'Starlark',
  bzl: 'Starlark',
  lean: 'Lean',
  go: 'Go',
  ts: 'TypeScript',
  js: 'JavaScript',
  mjs: 'JavaScript',
  py: 'Python',
  rs: 'Rust',
  java: 'Java',
  kt: 'Kotlin',
  cs: 'C#',
  rb: 'Ruby',
  sh: 'Shell',
  sql: 'SQL',
  css: 'CSS',
  scss: 'CSS',
};

const REFERENCE =
  /specscore:(implements|formalizes|verifies)\s+feature\/([a-z0-9][a-z0-9/-]*)#(req|ac):([a-z0-9][a-z0-9-]*)/;

/** Headings outside code fences, each with the text up to the next heading. */
export function sections(markdown: string): Section[] {
  const found: { level: number; title: string; lines: string[] }[] = [
    { level: 0, title: '', lines: [] },
  ];
  let fence = '';
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (
      mark &&
      mark[0] === fence[0] &&
      mark.length >= fence.length &&
      line.trim() === mark
    )
      fence = '';
    const heading = fence || mark ? null : /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (heading)
      found.push({ level: heading[1].length, title: heading[2], lines: [] });
    else found[found.length - 1].lines.push(line);
  }
  return found.map(({ level, title, lines }) => ({
    level,
    title,
    body: lines.join('\n').trim(),
  }));
}

/** Generated files could point to one requirement thousands of times. The
 *  limit is for each kind, so that tests can never hide the code. */
const MOST_BLOCKS = 40;

/** Every block that points to this feature, keyed `req:slug` or `ac:slug`. */
export function sourceBlocks(
  files: ReadonlyMap<string, Uint8Array>,
  feature: string,
): Map<string, SourceBlock[]> {
  const blocks = new Map<string, SourceBlock[]>();
  const decoder = new TextDecoder();
  for (const [path, bytes] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const language = path.includes('.')
      ? LANGUAGES[path.split('.').pop() ?? '']
      : undefined;
    if (!language) continue;
    const content = decoder.decode(bytes);
    if (!content.includes('specscore:')) continue;
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const marks = lines.map((line) => REFERENCE.exec(line));
    for (let i = 0; i < lines.length;) {
      if (!marks[i]) {
        i++;
        continue;
      }
      // Neighbouring comments describe the same block. Each line is read once.
      let body = i;
      while (body < lines.length && marks[body]) body++;
      let next = body;
      while (next < lines.length && !marks[next]) next++;
      let end = next;
      while (end > body && lines[end - 1].trim() === '') end--;
      let code: string | undefined;
      for (let line = i; line < body; line++) {
        const mark = marks[line];
        if (mark?.[2] !== feature) continue;
        const key = `${mark[3]}:${mark[4]}`;
        const list = blocks.get(key) ?? [];
        if (!list.length) blocks.set(key, list);
        if (
          list.length >= MOST_BLOCKS &&
          list.filter((block) => block.kind === mark[1]).length >= MOST_BLOCKS
        )
          continue;
        code ??= lines.slice(body, end).join('\n');
        list.push({
          kind: mark[1] as SourceKind,
          path,
          language,
          from: line + 1,
          start: body + 1,
          to: end,
          code,
        });
      }
      i = next;
    }
  }
  return blocks;
}

/** `feature` is the slug that references in this file may name. */
export function parseFeature(
  markdown: string,
  blocks: ReadonlyMap<string, readonly SourceBlock[]>,
  feature = '',
): FeatureDocument {
  const all = sections(markdown.replace(/^---\n[\s\S]*?\n---\n/, ''));
  const top = all.find((s) => s.level === 1);
  const status =
    /^\*\*Status:\*\*\s*(.+)$/m.exec(top?.body ?? '')?.[1].trim() ?? '';
  const requirements: { slug: string; markdown: string }[] = [];
  const criteria: { slug: string; markdown: string; verifies: string[] }[] = [];
  const rest: string[] = [];
  let summary = '';
  let problem = '';
  // The requirement or example that deeper headings still belong to.
  let open: { level: number; part: { markdown: string } } | undefined;
  for (const { level, title, body } of all) {
    if (level < 2) continue;
    if (open && level > open.level) {
      open.part.markdown += `\n\n${'#'.repeat(level)} ${title}\n\n${body}`;
      continue;
    }
    open = undefined;
    const req = /^REQ:\s*([a-z0-9-]+)/.exec(title);
    const ac = /^AC:\s*([a-z0-9-]+)(.*)$/.exec(title);
    if (req) {
      const part = { slug: req[1], markdown: body };
      requirements.push(part);
      open = { level, part };
    } else if (ac) {
      // Both documented forms: in the heading, or a Requirements line.
      const line = /^\*\*Requirements:\*\*(.*)$/m.exec(body)?.[1] ?? '';
      // A link says where its requirement is. Its label only names it. `REQ:`
      // may stand inside the link or just before it.
      const plain = line.replace(
        /(REQ:)?\[([^\]]*)\]\(([^)]*)\)/g,
        (_, prefix = '', label: string, target: string) => {
          const place = target
            .replace(/^\s*<?|>?\s*$/g, '')
            .replace(/^(?:\.\/)?README\.md(?=#)/, '')
            // GitHub's own anchor for the heading `REQ: name`.
            .replace(/^#req-/, '#req:');
          if (place.includes('#req:')) return ` ${place} `;
          const name = prefix + label.replaceAll('`', '');
          if (!/req:/i.test(name)) return ' ';
          return place.startsWith('#') ? ` ${name} ` : ' another/#req:feature ';
        },
      );
      const verifies = [
        ...[...`${ac[2]} ${plain}`.matchAll(/REQ:([a-z0-9-]+)/g)].map(
          (m) => m[1],
        ),
        // Another feature may have a requirement with the same name. Such an
        // example is known to belong elsewhere, so it keeps an empty name.
        ...[...plain.matchAll(/([a-z0-9/-]*)#req:([a-z0-9-]+)/g)].map(
          ([, path, slug]) =>
            [
              '',
              feature,
              `feature/${feature}`,
              `spec/features/${feature}`,
            ].includes(path)
              ? slug
              : '',
        ),
      ];
      const part = { slug: ac[1], markdown: body, verifies };
      criteria.push(part);
      open = { level, part };
    } else if (title === 'Summary') summary = body;
    else if (title === 'Problem') problem = body;
    // Containers such as Behavior carry no text of their own.
    else if (body)
      rest.push(
        `${'#'.repeat(level)} ${title}\n\n${body.replace(/\n?---\n\*This document follows [^\n]*\*\s*$/, '')}`,
      );
  }
  const of = (key: string, kind: SourceKind) =>
    (blocks.get(key) ?? []).filter((b) => b.kind === kind);
  const known = new Set(requirements.map((r) => r.slug));
  const examples = new Map<string, Criterion[]>();
  const moreExamples: Criterion[] = [];
  for (const { slug, markdown: text, verifies } of criteria) {
    // An example that covers several requirements appears under the first.
    const home = verifies.length
      ? verifies.find((v) => known.has(v))
      : known.has(slug)
        ? slug
        : undefined;
    const list = home === undefined ? moreExamples : (examples.get(home) ?? []);
    if (home !== undefined && !list.length) examples.set(home, list);
    list.push({ slug, markdown: text, tests: of(`ac:${slug}`, 'verifies') });
  }
  return {
    title: (top?.title ?? '').replace(/^Feature:\s*/, ''),
    status,
    summary,
    problem,
    requirements: requirements.map((r) => ({
      ...r,
      code: of(`req:${r.slug}`, 'implements'),
      models: of(`req:${r.slug}`, 'formalizes'),
      tests: of(`req:${r.slug}`, 'verifies'),
      examples: examples.get(r.slug) ?? [],
    })),
    moreExamples,
    rest: rest
      .filter((part) => !/\n\nNone at this time\.$/.test(part.trimEnd()))
      .join('\n\n'),
  };
}

/** `city-link` → `City link` */
export function readable(slug: string): string {
  const words = slug.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
