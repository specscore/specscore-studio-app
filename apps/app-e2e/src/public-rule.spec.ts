import { expect, test } from '@playwright/test';
import { gzipSync } from 'node:zlib';

/** Kept apart, so that tools do not take the samples for real references. */
const MARK = 'specscore';

const COMMIT = 'c'.repeat(40);
const LONG =
  'a-very-long-requirement-name-without-any-natural-place-to-break-a-line';

function entry(name: string, body: string, type = '0'): Buffer {
  const data = Buffer.from(body);
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
  header.write('        ', 148);
  header.write(type, 156);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return Buffer.concat([
    header,
    data,
    Buffer.alloc((512 - (data.length % 512)) % 512),
  ]);
}

const archive = gzipSync(
  Buffer.concat([
    entry('pax_global_header', `52 comment=${COMMIT}\n`, 'g'),
    entry(
      'farm-HEAD/spec/features/farm/README.md',
      `# Feature: Farm${'x'.repeat(60)}\n\n**Status:** Implementing\n\n## Summary\n\nEarn one extra resource.\n\n#### REQ: ${LONG}\n\nPay one wood.\n\n### AC: pays (verifies REQ:${LONG})\n\n**Given** a farm\n`,
    ),
    entry(
      'farm-HEAD/pack/farm.star',
      `# ${MARK}:implements feature/farm#req:${LONG}\nCOST = "${'wood '.repeat(60)}"\n`,
    ),
    entry(
      'farm-HEAD/farm_test.go',
      `// ${MARK}:verifies feature/farm#req:${LONG}\nfunc TestPays() {}\n`,
    ),
    entry(
      'farm-HEAD/pack/Farm.lean',
      `-- ${MARK}:formalizes feature/farm#req:${LONG}\ntheorem pays : True := trivial\n`,
    ),
    Buffer.alloc(1024),
  ]),
);

// specscore:verifies feature/public-rule-page#ac:farm-signed-out
// specscore:verifies feature/public-rule-page#ac:phone
test('a signed-out visitor reads a rule on a small phone', async ({ page }) => {
  const hosts = new Set<string>();
  page.on('request', (request) => hosts.add(new URL(request.url()).host));
  await page.route('**/app/api/archive/ana/farm', (route) =>
    route.fulfill({ body: archive }),
  );
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/app/github.com/ana/farm/spec/features/farm');

  const rule = page.locator(`[data-requirement="${LONG}"]`);
  await expect(rule.getByRole('heading', { name: 'Starlark' })).toBeVisible();
  await expect(rule.locator('[data-example=pays]')).toContainText('a farm');
  await rule.getByRole('button', { name: 'Show the proof' }).click();
  await expect(rule.getByRole('heading', { name: 'Lean' })).toBeVisible();
  await rule.locator('summary').click();
  await expect(rule.getByText('Checks that run the code')).toBeVisible();
  await expect(page.getByTestId('commit')).toHaveText(COMMIT.slice(0, 7));

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  const code = rule.getByRole('region').first();
  expect(
    await code.evaluate((pane) => pane.scrollWidth > pane.clientWidth),
  ).toBe(true);
  expect([...hosts]).not.toContain('api.github.com');
});

// specscore:verifies feature/public-rule-page#ac:three-columns
test('a pressed button adds the proof as a third column', async ({ page }) => {
  await page.route('**/app/api/archive/ana/farm', (route) =>
    route.fulfill({ body: archive }),
  );
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/app/github.com/ana/farm/spec/features/farm');
  const rule = page.locator(`[data-requirement="${LONG}"]`);
  const place = (column: string) =>
    rule
      .locator(`[data-column=${column}]`)
      .evaluate((cell) => cell.getBoundingClientRect().toJSON());
  const lean = rule.getByRole('heading', { name: 'Lean' });
  await expect(rule.getByRole('heading', { name: 'Starlark' })).toBeVisible();
  await expect(lean).toHaveCount(0);
  const closed = [await place('spec'), await place('code')];
  expect(closed[0].top).toBe(closed[1].top);
  expect(closed[0].right).toBeLessThanOrEqual(closed[1].left);

  await rule.getByRole('button', { name: 'Show the proof' }).click();
  await expect(lean).toBeVisible();
  const open = [await place('spec'), await place('code'), await place('model')];
  expect(new Set(open.map((cell) => cell.top)).size).toBe(1);
  expect(open[1].right).toBeLessThanOrEqual(open[2].left);

  await page.setViewportSize({ width: 320, height: 700 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320);
  expect((await place('model')).top).toBeGreaterThan(
    (await place('code')).bottom - 1,
  );
  await rule.getByRole('button', { name: 'Hide the proof' }).click();
  await expect(lean).toHaveCount(0);
});
