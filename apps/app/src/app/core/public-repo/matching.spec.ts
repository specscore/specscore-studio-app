// specscore:verifies feature/public-rule-page#ac:matching-steps
import { matchRows, pieces } from './matching';
import type { SourceBlock } from './spec-document';

const block = (code: string, start = 10): SourceBlock => ({
  kind: 'implements',
  path: 'a.star',
  language: 'Starlark',
  from: start - 1,
  start,
  to: start + code.split('\n').length - 1,
  code,
});
const RULE =
  'Ports close after a seven.\n\n1. A seven closes ports.\n2. Four for one still works.\n\nThat is all.';

describe('pieces', () => {
  it('cuts at step comments and keeps real lines', () => {
    const cut = pieces(
      block(
        'def permit(s, m):\n\n    # step 1\n    a = 1\n\n    # step 2, 3: together\n    b = 2\n    # Step end\n    return a',
      ),
    );
    expect(
      cut.map((p) => [p.steps, p.block.start, p.block.to, p.block.code.trim()]),
    ).toEqual([
      [[], 10, 10, 'def permit(s, m):'],
      [[1], 13, 13, 'a = 1'],
      [[2, 3], 16, 16, 'b = 2'],
      [[], 18, 18, 'return a'],
    ]);
  });

  it('reads the comment styles of Lean and Go, and nothing else', () => {
    expect(pieces(block('-- step 4\nx')).map((p) => p.steps)).toEqual([[4]]);
    expect(pieces(block('// step 5\nx')).map((p) => p.steps)).toEqual([[5]]);
    for (const code of [
      '# steps 1\nx',
      '# step one\nx',
      'step 1\nx',
      'x = 1 # step 1',
    ])
      expect(pieces(block(code))[0].steps, code).toEqual([]);
  });
});

describe('matchRows', () => {
  it('makes one row for each step and one for the rest', () => {
    const rows = matchRows({
      markdown: RULE,
      models: [block('-- step 2\ntheorem four', 50)],
      code: [block('def permit(s, m):\n# step 1\nclosed\n# step 2\nopen')],
    });
    expect(
      rows.map((r) => [
        r.step,
        r.markdown,
        r.models.map((b) => b.code),
        r.code.map((b) => b.code),
      ]),
    ).toEqual([
      [
        null,
        'Ports close after a seven.\n\nThat is all.',
        [],
        ['def permit(s, m):'],
      ],
      [1, 'A seven closes ports.', [], ['closed']],
      [2, 'Four for one still works.', ['theorem four'], ['open']],
    ]);
  });

  it('keeps one row when the author marked nothing, or listed nothing', () => {
    const plain = { markdown: RULE, models: [], code: [block('x')] };
    expect(matchRows(plain)).toEqual([{ step: null, ...plain }]);
    const unlisted = {
      markdown: 'No list. - 1. not one',
      models: [],
      code: [block('# step 1\nx')],
    };
    expect(matchRows(unlisted)).toHaveLength(1);
  });

  it('shows a step that the specification does not list', () => {
    const rows = matchRows({
      markdown: '3. Three.',
      models: [],
      code: [block('# step 9\nx')],
    });
    expect(rows.map((r) => [r.step, r.markdown, r.code.length])).toEqual([
      [3, 'Three.', 0],
      [9, '', 1],
    ]);
  });
});
