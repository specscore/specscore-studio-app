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
  await expect(rule.getByRole('heading', { name: 'Lean' })).toBeVisible();
  await expect(rule.locator('[data-example=pays]')).toContainText('a farm');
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

const storm = gzipSync(
  Buffer.concat([
    entry('pax_global_header', `52 comment=${COMMIT}\n`, 'g'),
    entry(
      'storm-HEAD/spec/features/storm-ports/README.md',
      `# Feature: Storm Ports

**Status:** Implementing

## Summary

When a seven is rolled, ports close for the rest of that turn.

#### REQ: closed-ports

1. After a seven, a trade at a port price is refused, with a reason.
2. The normal four-for-one trade still works.
3. Ports open again on the next turn.
`,
    ),
    entry(
      'storm-HEAD/pack/storm.star',
      `# ${MARK}:implements feature/storm-ports#req:closed-ports
def permit(view, move):
    if move.kind != "bank-trade":
        return allow()

    # step 2
    if move.give == 4:
        return allow()

    # step 1
    if view.stormy:
        return refuse("Closed this turn")
    return allow()

# step 3
def turn_started(view):
    return remember(stormy = False)
`,
    ),
    entry(
      'storm-HEAD/pack/Storm.lean',
      `-- ${MARK}:formalizes feature/storm-ports#req:closed-ports
def permit (stormy : Bool) (give : Nat) : Bool :=
  give == 4 || !stormy

-- step 1
theorem portsClose (give : Nat) (h : give ≠ 4) :
    permit true give = false := by
  simp [permit, h]

-- step 2
theorem fourForOne (stormy : Bool) :
    permit stormy 4 = true := by
  simp [permit]

-- step 3
theorem calmAgain (give : Nat) :
    permit false give = true := by
  simp [permit]
`,
    ),
    Buffer.alloc(1024),
  ]),
);

// specscore:verifies feature/public-rule-page#ac:three-columns
test('each step stands beside its model and its code', async ({ page }) => {
  await page.route('**/app/api/archive/ana/storm', (route) =>
    route.fulfill({ body: storm }),
  );
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/app/github.com/ana/storm/spec/features/storm-ports');
  const rows = page.locator('[data-requirement=closed-ports] .rule-row');
  await expect(rows).toHaveCount(4);
  const second = rows.nth(2);
  await expect(second.locator('.rule-spec')).toContainText(
    'four-for-one trade still works',
  );
  await expect(second.locator('[data-column=model]')).toContainText(
    'theorem fourForOne',
  );
  await expect(second.locator('[data-column=code]')).toContainText(
    'move.give == 4',
  );
  const place = async (part: string) =>
    second
      .locator(part)
      .evaluate((cell) => cell.getBoundingClientRect().toJSON());
  const [spec, model, code] = [
    await place('.rule-spec'),
    await place('[data-column=model]'),
    await place('[data-column=code]'),
  ];
  expect(new Set([spec.top, model.top, code.top]).size).toBe(1);
  expect(spec.right <= model.left && model.right <= code.left).toBe(true);
  if (process.env['SCREENSHOTS']) await page.waitForTimeout(1500);
  if (process.env['SCREENSHOTS'])
    await page.screenshot({
      path: `${process.env['SCREENSHOTS']}/storm-ports.png`,
      fullPage: true,
    });

  await page.setViewportSize({ width: 320, height: 700 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320);
  expect((await place('[data-column=model]')).top).toBeGreaterThan(
    (await place('.rule-spec')).top,
  );
});
