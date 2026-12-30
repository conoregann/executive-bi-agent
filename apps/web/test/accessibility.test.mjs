import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import AxeBuilder from '@axe-core/playwright';
import { askEverything, openAnswer, signIn, startApp } from './helpers/app.mjs';

// WCAG 2.2 AA on every screen: the automated rules, and checks they leave out.
const RULES = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
  'best-practice',
];
// What WCAG 1.4.12 lets a reader change without losing text.
const TEXT_SPACING = `* {
  line-height: 1.5 !important;
  letter-spacing: 0.12em !important;
  word-spacing: 0.16em !important;
}
p { margin-bottom: 2em !important; }`;

let app;
before(async () => {
  // Its proposals are shown, and none is accepted, so the answer stays the same.
  app = await startApp(
    {},
    {
      complete: async (phase, { approvedTools }) =>
        phase === 'plan'
          ? { tools: approvedTools }
          : {
              hypotheses: [
                {
                  kind: 'usage',
                  supportingEvidenceIds: ['invented_1'],
                  contradictoryEvidenceIds: [],
                },
              ],
            },
    },
  );
});
after(() => app?.close());

async function open(t, width) {
  const context = await app.browser.newContext({
    viewport: { width, height: 900 },
    reducedMotion: 'reduce',
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(app.url);
  return page;
}

async function audit(page, screen) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(RULES)
    .analyze();
  assert.deepEqual(
    violations.map((item) => [
      item.id,
      item.help,
      ...item.nodes.map((node) => node.target.join(' ')),
    ]),
    [],
    screen,
  );
  const overflows = () =>
    page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(await overflows(), false, `${screen} scrolls sideways`);
  const spacing = await page.addStyleTag({ content: TEXT_SPACING });
  assert.equal(await overflows(), false, `${screen} with wider text spacing`);
  await spacing.evaluate((element) => element.remove());
}

// 320 px is also a 1280 px window at 400% zoom.
for (const width of [1440, 390, 320])
  test(`every screen meets WCAG 2.2 AA rules at ${width} px`, async (t) => {
    const page = await open(t, width);
    await audit(page, 'sign-in');
    await signIn(page);
    await page.getByRole('button', { name: 'Investigate' }).waitFor();
    await audit(page, 'start');
    await page.getByRole('button', { name: /^Customers: / }).click();
    await audit(page, 'customer picker');
    await page.keyboard.press('Escape');
    const box = page.getByLabel('Your question');
    await box.fill('Which segment drove the MRR decline in August?');
    await box.press('Enter');
    const choice = page.getByRole('button', { name: 'Which countries did' });
    await choice.waitFor();
    await audit(page, 'question to clarify');
    await choice.click();
    const then = page.getByRole('checkbox', { name: /^Then: / });
    await then.waitFor();
    await audit(page, 'question as read');
    await then.click();
    await openAnswer(page);
    await audit(page, 'answer');
    await page.locator('.headline .figure').click();
    await page.locator('#trail').getByText('Technical details').waitFor();
    await page.locator('#trail details').evaluateAll((items) => {
      for (const item of items) item.open = true;
    });
    await audit(page, 'evidence trail');
    await page.locator('.trail-close').click();
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await audit(page, 'share');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Past investigations' }).click();
    await page.locator('.history-panel a').first().waitFor();
    await audit(page, 'past investigations');
    await page.keyboard.press('Escape');
    await askEverything(page);
    await page.locator('.model-review').waitFor();
    await page.locator('details').evaluateAll((items) => {
      for (const item of items) item.open = true;
    });
    await audit(page, 'follow-ups, all open');
  });

test('every control is reached by keyboard, in view, with a visible focus ring', async (t) => {
  for (const width of [1440, 320]) {
    const page = await open(t, width);
    await signIn(page);
    await page.getByRole('button', { name: 'Investigate' }).waitFor();
    await openAnswer(page);
    await askEverything(page);
    await page.evaluate(() => {
      window.reached = new Set();
      document.querySelector('.question-bar input').focus();
      window.reached.add(document.activeElement);
    });
    for (let stop = 0; stop < 200; stop += 1) {
      const problem = await page.evaluate(() => {
        const element = document.activeElement;
        const { outlineStyle, outlineWidth } = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        const x = Math.min(Math.max(box.x + box.width / 2, 0), innerWidth - 1);
        const y = Math.min(
          Math.max(box.y + box.height / 2, 0),
          innerHeight - 1,
        );
        const top = document.elementFromPoint(x, y);
        const ring = outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2;
        const seen = top && (element.contains(top) || top.contains(element));
        return ring && seen ? '' : element.outerHTML.slice(0, 120);
      });
      assert.equal(problem, '', `${width} px, stop ${stop}`);
      await page.keyboard.press('Tab');
      const more = await page.evaluate(() => {
        const element = document.activeElement;
        const isNew = element !== document.body && !window.reached.has(element);
        if (isNew) window.reached.add(element);
        return isNew;
      });
      if (!more) break;
    }
    const missed = await page
      .locator('button:enabled, a[href], input:enabled, select, summary')
      .evaluateAll((items) =>
        items
          .filter((item) => item.checkVisibility() && !window.reached.has(item))
          .map((item) => item.outerHTML.slice(0, 120)),
      );
    assert.ok((await page.evaluate(() => window.reached.size)) > 30);
    assert.deepEqual(missed, [], `${width} px`);
  }
});

test('colors keep the contrast that automated rules do not measure', async (t) => {
  const page = await open(t, 1440);
  await signIn(page);
  await page.getByRole('button', { name: /^Customers: / }).click();
  const ratios = await page.evaluate(() => {
    const luminance = (color) => {
      const [red, green, blue] = color
        .match(/[\d.]+/gu)
        .slice(0, 3)
        .map((value) => value / 255)
        .map((value) =>
          value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
        );
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const onWhite = (color) => 1.05 / (luminance(color) + 0.05);
    const search = document.querySelector('.popover-panel input');
    const pick = document.querySelector('.pick');
    const probe = (variable) => {
      const element = document.createElement('i');
      element.style.color = `var(${variable})`;
      document.body.append(element);
      const { color } = getComputedStyle(element);
      element.remove();
      return onWhite(color);
    };
    return {
      placeholder: onWhite(getComputedStyle(search, '::placeholder').color),
      inputBorder: onWhite(getComputedStyle(search).borderTopColor),
      controlBorder: onWhite(getComputedStyle(pick).borderTopColor),
      loss: probe('--loss'),
      gain: probe('--gain'),
    };
  });
  for (const [name, minimum] of [
    ['placeholder', 4.5],
    ['loss', 4.5],
    ['gain', 4.5],
    ['inputBorder', 3],
    ['controlBorder', 3],
  ])
    assert.ok(ratios[name] >= minimum, `${name}: ${ratios[name]}`);
});

test('the demo sign-in screen meets the same rules', async (t) => {
  const demo = await startApp({}, undefined, true);
  t.after(() => demo.close());
  const context = await demo.browser.newContext();
  const page = await context.newPage();
  await page.goto(demo.url);
  await page.getByRole('button', { name: 'Try the demo' }).waitFor();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await audit(page, `demo sign-in at ${width} px`);
  }
});
