import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import {
  createMrrDeclineApi,
  createMrrDeclineServer,
  loadSyntheticMrrDeclineDependencies,
} from '@executive-bi/api';
import { hashPassword } from '../../../api/dist/access.js';
import { MemoryAccess } from '../../../api/test/helpers/memory-access.mjs';
import { createOperationalRepository } from '../../../../packages/operations/dist/index.js';

export const PASSWORD = 'synthetic_password';

/** Serves the page and an in-memory API on synthetic data, with a browser. */
export async function startApp(launch = {}, model, demo) {
  const access = new MemoryAccess(await hashPassword(PASSWORD));
  const operations = createOperationalRepository(
    JSON.parse(
      await readFile(
        new URL(
          '../../../../data/synthetic/operations-2026.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
  const api = createMrrDeclineServer(
    createMrrDeclineApi(
      await loadSyntheticMrrDeclineDependencies(),
      access,
      undefined,
      operations,
      model,
      demo,
    ),
  );
  await new Promise((resolve, reject) => {
    api.once('error', reject);
    api.listen(0, '127.0.0.1', resolve);
  });
  const web = await createServer({
    configFile: false,
    logLevel: 'error',
    plugins: [tailwindcss()],
    root: fileURLToPath(new URL('../..', import.meta.url)),
    server: {
      host: '127.0.0.1',
      port: 0,
      // A file event, such as a cloud sync, must not reload the page mid-test.
      hmr: false,
      watch: null,
      proxy: {
        '/v1': { target: `http://127.0.0.1:${api.address().port}` },
      },
    },
  });
  await web.listen();
  const browser = await chromium.launch({ headless: true, ...launch });
  return {
    browser,
    url: `http://127.0.0.1:${web.httpServer.address().port}`,
    async close() {
      await browser.close();
      await web.close();
      await new Promise((resolve) => api.close(resolve));
    },
  };
}

export async function signIn(page, username = 'synthetic_admin') {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const idle = (page) =>
  page
    .locator('.primary-button:enabled')
    .first()
    .waitFor({ state: 'attached' });

/** Opens August for all customers, ready to use. */
export async function openAnswer(page) {
  await page.getByRole('button', { name: 'Investigate' }).click();
  await page.getByRole('article').waitFor();
  await page.evaluate(() => document.fonts.ready);
}

/** Asks one follow-up of each kind. */
export async function askEverything(page) {
  const close = page.locator('.trail-close');
  if (await close.isVisible()) await close.click();
  for (const name of [
    'What share of customers left?',
    'Which countries did the change come from?',
    'Show customers in Germany',
    'Why did these customers in Germany leave or pay less?',
  ]) {
    await page.getByRole('button', { name }).click();
    await idle(page);
  }
  await page
    .getByRole('heading', { name: 'The records do not confirm a reason' })
    .waitFor();
}
