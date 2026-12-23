import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { askEverything, openAnswer, signIn, startApp } from './helpers/app.mjs';

// Compares key screens with the reviewed pictures in `visual/`. Systems draw
// letters differently, so pictures are compared as a grid of small blocks: moved,
// missing, or recolored content fails, and smoother letters do not. After a
// reviewed change, replace the pictures with
// `pnpm --filter @executive-bi/web test:update-visuals`.
const update = process.env.UPDATE_VISUALS === '1';
const pictures = new URL('visual/', import.meta.url);
const failures = join(tmpdir(), 'executive-bi-visual');
const BLOCK = 8;
/** How far a block's average color may move, out of 255. */
const TOLERANCE = 28;
/** How many blocks may move further. A thin chart line crosses about 100. */
const ALLOWED = 60;

let app, comparer;
before(async () => {
  app = await startApp({
    // Letters keep the same widths on macOS and Linux.
    args: ['--font-render-hinting=none', '--disable-lcd-text'],
  });
  comparer = await app.browser.newPage();
});
after(() => app?.close());

/** How many blocks differ, or every block when the sizes do. */
function difference(expected, actual) {
  return comparer.evaluate(
    async ([block, tolerance, ...sources]) => {
      const [left, right] = await Promise.all(
        sources.map(async (source) => {
          const image = new Image();
          image.src = `data:image/png;base64,${source}`;
          await image.decode();
          return image;
        }),
      );
      const width = Math.ceil(left.width / block);
      const height = Math.ceil(left.height / block);
      if (
        left.width !== right.width ||
        Math.abs(left.height - right.height) > block
      )
        return width * height;
      const [before, after] = [left, right].map((image) => {
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, image.width, image.height);
        const sums = new Float64Array(width * height * 3);
        const counts = new Uint32Array(width * height);
        for (let y = 0; y < Math.min(image.height, left.height); y += 1)
          for (let x = 0; x < image.width; x += 1) {
            const cell = Math.floor(y / block) * width + Math.floor(x / block);
            const pixel = (y * image.width + x) * 4;
            counts[cell] += 1;
            for (let part = 0; part < 3; part += 1)
              sums[cell * 3 + part] += data[pixel + part];
          }
        return sums.map((sum, index) => sum / counts[Math.floor(index / 3)]);
      });
      let changed = 0;
      for (let cell = 0; cell < width * height; cell += 1)
        if (
          [0, 1, 2].some(
            (part) =>
              Math.abs(before[cell * 3 + part] - after[cell * 3 + part]) >
              tolerance,
          )
        )
          changed += 1;
      return changed;
    },
    [BLOCK, TOLERANCE, expected.toString('base64'), actual.toString('base64')],
  );
}

/** Returns what is wrong, so one run reports every screen. */
async function compare(page, name, options = {}) {
  await page.mouse.move(0, 0);
  const actual = await page.screenshot({ animations: 'disabled', ...options });
  const file = new URL(`${name}.png`, pictures);
  if (update) {
    await mkdir(pictures, { recursive: true });
    await writeFile(file, actual);
    return [];
  }
  const changed = await difference(await readFile(file), actual);
  if (changed <= ALLOWED) return [];
  await mkdir(failures, { recursive: true });
  const saved = join(failures, `${name}.png`);
  await writeFile(saved, actual);
  return [`${name}: ${changed} blocks changed. See ${saved}`];
}

for (const [size, width, height] of [
  ['desktop', 1440, 900],
  ['mobile', 390, 844],
])
  test(`key screens look as reviewed on ${size}`, async (t) => {
    const context = await app.browser.newContext({
      viewport: { width, height },
      reducedMotion: 'reduce',
    });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const problems = [];
    await page.goto(app.url);
    await page.evaluate(() => document.fonts.ready);
    problems.push(...(await compare(page, `${size}-sign-in`)));
    await signIn(page);
    await page.getByRole('button', { name: /^Customers: / }).click();
    await page.getByLabel('Find a customer').fill('i');
    problems.push(...(await compare(page, `${size}-customer-picker`)));
    await page.keyboard.press('Escape');
    const box = page.getByLabel('Your question');
    await box.fill('Which countries did MRR change in, in August 2026?');
    await box.press('Enter');
    const then = page.getByRole('checkbox', { name: /^Then: / });
    await then.waitFor();
    problems.push(...(await compare(page, `${size}-question`)));
    await then.click();
    await openAnswer(page);
    const trail = page.locator('#trail');
    if (size === 'mobile') {
      problems.push(
        ...(await compare(page, `${size}-answer`, { fullPage: true })),
      );
      await page.locator('.headline .figure').click();
    }
    await trail.getByText('Technical details').waitFor();
    problems.push(
      ...(await compare(page, `${size}-trail`, {
        fullPage: size === 'desktop',
      })),
    );
    await askEverything(page);
    await page.evaluate(() => document.activeElement?.blur());
    problems.push(
      ...(await compare(page, `${size}-follow-ups`, { fullPage: true })),
    );
    assert.deepEqual(problems, []);
  });
