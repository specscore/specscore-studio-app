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

/** Every block that points to this feature, keyed `req:slug` or `ac:slug`. */
export function sourceBlocks(
  files: ReadonlyMap<string, Uint8Array>,
  feature: string,
): Map<string, SourceBlock[]> {
  const blocks = new Map<string, SourceBlock[]>();
  const decoder = new TextDecoder();
  for (const [path, bytes] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const language = LANGUAGES[path.split('.').pop() ?? ''];
    if (!language || !path.includes('.')) continue;
    const content = decoder.decode(bytes);
    if (!content.includes('specscore:')) continue;
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const marks = lines.map((line) => REFERENCE.exec(line));
    for (let i = 0; i < lines.length; i++) {
      const mark = marks[i];
      if (!mark || mark[2] !== feature) continue;
      // Neighbouring comments describe the same block.
      let body = i + 1;
      while (body < lines.length && marks[body]) body++;
      let end = body;
      while (end < lines.length && !marks[end]) end++;
      while (end > body && lines[end - 1].trim() === '') end--;
      const key = `${mark[3]}:${mark[4]}`;
      const block: SourceBlock = {
        kind: mark[1] as SourceKind,
        path,
        language,
        from: i + 1,
        to: end,
        code: lines.slice(body, end).join('\n'),
      };
      blocks.set(key, [...(blocks.get(key) ?? []), block]);
    }
  }
  return blocks;
}

export function parseFeature(
  markdown: string,
  blocks: ReadonlyMap<string, readonly SourceBlock[]>,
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
  for (const { level, title, body } of all) {
    if (level < 2) continue;
    const req = /^REQ:\s*([a-z0-9-]+)/.exec(title);
    const ac = /^AC:\s*([a-z0-9-]+)(.*)$/.exec(title);
    if (req) requirements.push({ slug: req[1], markdown: body });
    else if (ac)
      criteria.push({
        slug: ac[1],
        markdown: body,
        verifies: [...ac[2].matchAll(/REQ:([a-z0-9-]+)/g)].map((m) => m[1]),
      });
    else if (title === 'Summary') summary = body;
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
  const placed = new Set<string>();
  const criterion = (c: (typeof criteria)[number]): Criterion => {
    placed.add(c.slug);
    return {
      slug: c.slug,
      markdown: c.markdown,
      tests: of(`ac:${c.slug}`, 'verifies'),
    };
  };
  // An example that covers several requirements appears under the first.
  const home = (c: (typeof criteria)[number]) =>
    c.verifies.length
      ? c.verifies.find((v) => known.has(v))
      : known.has(c.slug)
        ? c.slug
        : undefined;
  const joined = requirements.map((r): Requirement => ({
    ...r,
    code: of(`req:${r.slug}`, 'implements'),
    models: of(`req:${r.slug}`, 'formalizes'),
    tests: of(`req:${r.slug}`, 'verifies'),
    examples: criteria.filter((c) => home(c) === r.slug).map(criterion),
  }));
  return {
    title: (top?.title ?? '').replace(/^Feature:\s*/, ''),
    status,
    summary,
    problem,
    requirements: joined,
    moreExamples: criteria.filter((c) => !placed.has(c.slug)).map(criterion),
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
