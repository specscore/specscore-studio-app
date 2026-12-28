// Lines up a requirement with its formal model and its code.
// specscore:implements feature/public-rule-page#req:matching-steps
import { lexer, type Token, type Tokens } from 'marked';
import type { Requirement, SourceBlock } from './spec-document';

export interface MatchRow {
  /** Number in the requirement's list, or null for the part around it. */
  readonly step: number | null;
  readonly markdown: string;
  readonly models: readonly SourceBlock[];
  readonly code: readonly SourceBlock[];
}

/** A comment such as `# step 2`, `-- step 2, 3` or `// step end`. */
const STEP = /^\s*(?:#|--|\/\/)\s*step\s+(end|\d{1,3}(?:\s*,\s*\d{1,3})*)\b/i;

interface Piece {
  readonly steps: readonly number[];
  readonly block: SourceBlock;
}

/** Cut a block at its step comments. Every piece keeps its real lines. */
export function pieces(block: SourceBlock): Piece[] {
  const lines = block.code.split('\n');
  const found: Piece[] = [];
  let steps: readonly number[] = [];
  let first = 0;
  const close = (end: number) => {
    let from = first;
    let to = end;
    while (from < to && !lines[from].trim()) from++;
    while (to > from && !lines[to - 1].trim()) to--;
    if (from === to) return;
    const start = block.start + from;
    found.push({
      steps,
      block: {
        ...block,
        from: start,
        start,
        to: block.start + to - 1,
        code: lines.slice(from, to).join('\n'),
      },
    });
  };
  lines.forEach((line, i) => {
    const mark = STEP.exec(line)?.[1];
    if (!mark) return;
    close(i);
    steps = /^end$/i.test(mark) ? [] : mark.split(',').map(Number);
    first = i + 1;
  });
  close(lines.length);
  return found;
}

/** The first numbered list of a requirement, and the text around it. */
function numbered(
  markdown: string,
): { around: string; items: Map<number, string> } | null {
  const tokens: Token[] = lexer(markdown);
  const at = tokens.findIndex(
    (token) => token.type === 'list' && (token as Tokens.List).ordered,
  );
  if (at < 0) return null;
  const list = tokens[at] as Tokens.List;
  const first = Number(list.start) || 1;
  const items = list.items.map((item, i): [number, string] => [
    first + i,
    item.text,
  ]);
  const text = (part: Token[]) => part.map((token) => token.raw).join('');
  return {
    around: `${text(tokens.slice(0, at))}\n\n${text(tokens.slice(at + 1))}`
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    items: new Map(items),
  };
}

/**
 * One row for the whole requirement, or one for each numbered step when the
 * author marked the same steps in the model or the code. Nothing is guessed
 * from names or order.
 */
export function matchRows(
  requirement: Pick<Requirement, 'markdown' | 'models' | 'code'>,
): MatchRow[] {
  const { markdown, models, code } = requirement;
  const list = numbered(markdown);
  const parts = { models: models.flatMap(pieces), code: code.flatMap(pieces) };
  const marked = new Set(
    [...parts.models, ...parts.code].flatMap((piece) => piece.steps),
  );
  if (!list || !marked.size) return [{ step: null, markdown, models, code }];
  const row = (step: number | null, text: string): MatchRow => {
    const belongs = ({ steps }: Piece) =>
      step === null ? !steps.length : steps.includes(step);
    return {
      step,
      markdown: text,
      models: parts.models.filter(belongs).map((piece) => piece.block),
      code: parts.code.filter(belongs).map((piece) => piece.block),
    };
  };
  const around = row(null, list.around);
  const steps = [...new Set([...list.items.keys(), ...marked])].sort(
    (a, b) => a - b,
  );
  return [
    ...(around.markdown || around.models.length || around.code.length
      ? [around]
      : []),
    ...steps.map((step) => row(step, list.items.get(step) ?? '')),
  ];
}
