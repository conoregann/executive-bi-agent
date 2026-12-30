import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { COLLEAGUE_SESSION } from '../../api/test/helpers/memory-access.mjs';
import { ModelBudgetError } from '../../api/dist/model-budget.js';
import { startApp } from './helpers/app.mjs';

let app;
before(async () => {
  app = await startApp();
});
after(() => app?.close());
async function pageForTest(
  t,
  viewport = { width: 1200, height: 900 },
  { browser, url } = app,
) {
  const context = await browser.newContext({
    viewport,
    reducedMotion: 'reduce',
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(url);
  await page.getByLabel('Username').fill('synthetic_admin');
  await page.getByLabel('Password').fill('synthetic_password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Investigate' }).waitFor();
  return page;
}
async function complete(page) {
  await page.getByRole('button', { name: 'Investigate' }).click();
  await page.getByRole('article', { name: 'Executive answer' }).waitFor();
}
/** Limits the question to one customer, found by name. */
async function chooseCustomer(page, name) {
  await page.getByRole('button', { name: /^Customers: / }).click();
  const picker = page.getByRole('dialog', { name: 'Choose customers' });
  await picker.getByLabel('Find a customer').fill(name);
  await picker.getByRole('checkbox', { name }).check();
  await picker.getByRole('button', { name: 'Done' }).click();
}
/** Opens the list of past investigations. */
async function openHistory(page) {
  await page.getByRole('button', { name: 'Past investigations' }).click();
  return page.getByRole('navigation', { name: 'Past investigations' });
}
const SHARE = 'What share of customers left?';
const COUNTRIES = 'Which countries did the change come from?';
const REASONS = 'Why did these customers leave or pay less?';
const REASONS_IN_GERMANY =
  'Why did these customers in Germany leave or pay less?';
/** Opens a figure's trail and waits for its last step. */
async function openTrail(page, figure) {
  await figure.click();
  const trail = page.locator('#trail');
  await trail.getByText('Technical details').waitFor();
  return trail;
}
async function assertNoHorizontalOverflow(page) {
  const layout = await page.evaluate(() => ({
    viewport: window.innerWidth,
    width: document.documentElement.scrollWidth,
    offenders: [...document.querySelectorAll('body *')]
      .filter(
        (element) =>
          element.getBoundingClientRect().right > window.innerWidth + 1,
      )
      .slice(0, 8)
      .map((element) => `${element.tagName}.${element.className}`),
  }));
  assert.ok(layout.width <= layout.viewport, JSON.stringify(layout));
}
test('default presentation keeps supporting details collapsed and churn aligned', async (t) => {
  const page = await pageForTest(t);
  await page.getByRole('button', { name: 'Investigate' }).click();
  await page.getByRole('article').waitFor();
  assert.equal(await page.locator('.results details[open]').count(), 0);
  await page.screenshot({
    path: '/tmp/executive-bi-minimal-desktop.png',
    fullPage: true,
  });
  await page.getByRole('button', { name: SHARE }).click();
  await page.locator('.churn-rate-value').waitFor();
  const heading = await page.locator('#step-churn').boundingBox();
  const rate = await page.locator('.churn-rate-value').boundingBox();
  assert.equal(rate.x, heading.x);
  await page.screenshot({
    path: '/tmp/executive-bi-churn-desktop.png',
    fullPage: true,
  });
});

test('synthetic investigation renders all answer sections and protected citations', async (t) => {
  const page = await pageForTest(t);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  assert.equal(await page.title(), 'MRR analysis');
  assert.equal(
    await page
      .getByText(
        /Northstar|Understand your MRR movement|Synthetic data|01 \/ REQUEST|02 \/ RESULT/i,
      )
      .count(),
    0,
  );
  await complete(page);
  assert.equal(await page.getByText('Completed', { exact: true }).count(), 0);
  await page.getByText('Sources & limitations').click();
  for (const name of [
    'MRR fell €1,700 (40.5%) in August',
    'Customers who left or paid less',
    'What we still don’t know',
    'Context',
    'Limitations',
    'Evidence',
    'Recommended next step',
  ])
    assert.equal(
      await page.getByRole('heading', { name, exact: true }).count(),
      1,
    );
  const losses = page.getByRole('table', {
    name: 'Customers who left or paid less',
  });
  assert.match(
    await losses.getByRole('row').nth(1).textContent(),
    /Acme Industrialcust_acmeLeft€2,400−€2,400/,
  );
  // The answer comes first, and the trend after everything it explains.
  const tops = await page
    .locator('.headline, #movement-heading, #losses-heading, #trend-heading')
    .evaluateAll((items) => items.map((item) => item.id));
  assert.deepEqual(tops, [
    '',
    'movement-heading',
    'losses-heading',
    'trend-heading',
  ]);
  const requestPromise = page.waitForRequest((request) =>
    request.url().includes('/evidence/'),
  );
  await page.locator('.headline .figure').click();
  const request = await requestPromise;
  const session = request.headers()['x-session-token'];
  assert.match(session, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(request.headers().authorization, undefined);
  const unauthenticated = await page.request.get(request.url());
  assert.equal(unauthenticated.status(), 401);
  const colleague = await page.request.get(request.url(), {
    headers: { 'x-session-token': COLLEAGUE_SESSION },
  });
  assert.equal(colleague.status(), 404);
  await page.locator('#trail').getByText('Technical details').waitFor();
  assert.equal(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
    0,
  );
  assert.equal(new URL(page.url()).search, '');
  assert.deepEqual(errors, []);
  await page.screenshot({
    path: '/tmp/executive-bi-web-desktop.png',
    fullPage: true,
  });
  await page.reload();
  assert.equal(await page.getByRole('article').count(), 0);
});
test('synthetic customer churn follow-up shows retained 1 / 4 and inspectable citation', async (t) => {
  const page = await pageForTest(t);
  await complete(page);
  await page.getByRole('button', { name: SHARE }).click();
  await page.locator('.churn-rate-value').waitFor();
  assert.equal(await page.locator('.churn-rate-value').textContent(), '25%');
  assert.equal(
    await page.locator('#step-churn').textContent(),
    '1 of 4 customers left',
  );
  assert.match(
    await page.locator('.churn-highlight').textContent(),
    /Of 4 customers paying in July, 1 paid nothing in August/,
  );
  const trail = await openTrail(page, page.locator('.churn-rate-value button'));
  assert.match(
    await trail.locator('.sum').textContent(),
    /Paying in July4No longer paying in August1Customer churn rate25%/,
  );
  assert.match(await trail.textContent(), /customer_churn_rate/);
  await assertNoHorizontalOverflow(page);
});
test('customers are chosen by name with the keyboard and kept in the question', async (t) => {
  const page = await pageForTest(t);
  const pick = page.getByRole('button', { name: /^Customers: / });
  const picker = page.getByRole('dialog', { name: 'Choose customers' });
  assert.equal(await pick.textContent(), 'Customers: all customers');
  await pick.focus();
  await page.keyboard.press('Enter');
  assert.equal(await picker.getByRole('checkbox').count(), 5);
  // The search has focus, and finds customers by name or ID.
  await page.keyboard.type('riviera');
  assert.equal(await picker.getByRole('checkbox').count(), 1);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'detached' });
  assert.equal(await pick.textContent(), 'Customers: Riviera Advisory');
  assert.equal(
    await pick.evaluate((element) => element === document.activeElement),
    true,
  );
  await pick.click();
  await picker.getByLabel('Find a customer').fill('nobody');
  await picker.getByText('No customer matches.').waitFor();
  await picker.getByLabel('Find a customer').fill('');
  await picker.getByRole('checkbox', { name: 'Acme Industrial' }).check();
  assert.equal(await pick.textContent(), 'Customers: 2 customers');
  await picker.getByRole('button', { name: 'Use all customers' }).click();
  assert.equal(await pick.textContent(), 'Customers: all customers');
  await assertNoHorizontalOverflow(page);
  const mobile = await pageForTest(t, { width: 390, height: 844 });
  await mobile.getByRole('button', { name: /^Customers: / }).click();
  await assertNoHorizontalOverflow(mobile);
});

test('a typed question is read, checked, and only then run with its follow-up', async (t) => {
  const page = await pageForTest(t);
  const started = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      /\/investigations(\/[^/]+\/follow-ups)?$/.test(request.url())
    )
      started.push(request.postDataJSON());
  });
  const box = page.getByLabel('Your question');
  await box.fill('Why did ARR and margins fall in July 2026?');
  await box.press('Enter');
  await page.getByText('ARR is not available.').waitFor();
  await box.fill('Which segment drove the MRR decline in August?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.getByText('Which kind of segment do you mean?').waitFor();
  await page
    .getByRole('button', { name: 'Which countries did the MRR change' })
    .click();
  await page.getByText('Read as the question below.').waitFor();
  const then = page.getByLabel('Then: Which countries did the change come');
  assert.equal(await then.isChecked(), true);
  await then.click();
  assert.equal(await then.count(), 0);

  await box.fill('Why did Acme Industrial leave in August 2026?');
  await box.press('Enter');
  await page.getByLabel(`Then: ${REASONS}`).waitFor();
  assert.equal(await page.getByLabel('Month').inputValue(), '2026-08-01');
  await page
    .getByRole('button', { name: 'Customers: Acme Industrial' })
    .waitFor();
  assert.deepEqual(started, []);
  // Focus is on Investigate, so Enter confirms what was read.
  await page.keyboard.press('Enter');
  await page
    .getByRole('heading', { name: 'The records do not confirm a reason' })
    .waitFor();
  assert.deepEqual(
    started.map(({ kind, permittedCustomerIds }) => [
      kind,
      permittedCustomerIds,
    ]),
    [
      [undefined, ['cust_acme']],
      ['mrr_cross_source', undefined],
    ],
  );
  assert.equal(await then.count(), 0);
});

test('a user sees only their own customers, and none without access', async (t) => {
  const page = await pageForTest(t);
  await page.getByRole('button', { name: 'Sign out' }).click();
  const signIn = async () => {
    await page.getByLabel('Username').fill('alice');
    await page.getByLabel('Password').fill('synthetic_password');
    await page.getByRole('button', { name: 'Sign in' }).click();
  };
  await signIn();
  await page.getByRole('button', { name: /^Customers: / }).click();
  const picker = page.getByRole('dialog', { name: 'Choose customers' });
  assert.equal(await picker.getByRole('checkbox').count(), 1);
  await picker.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.route('**/v1/investigation-options', (route) =>
    route.fulfill({ status: 403, json: { status: 'forbidden' } }),
  );
  await signIn();
  await page
    .getByRole('alert')
    .filter({ hasText: 'do not have access to any customers' })
    .waitFor();
});

test('months without enough data cannot be chosen, and a blocked one is explained', async (t) => {
  const page = await pageForTest(t);
  const month = page.getByLabel('Month');
  assert.deepEqual(await month.getByRole('option').allTextContents(), [
    'August 2026',
    'July 2026',
    'June 2026 (not enough data)',
  ]);
  assert.equal(await month.inputValue(), '2026-08-01');
  assert.equal(
    await month.getByRole('option', { name: /June/ }).isDisabled(),
    true,
  );
  // The server decides, even if the page offers the month.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.route('**/v1/investigation-options', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const item of body.months) item.available = true;
    await route.fulfill({ response, json: body });
  });
  await page.getByLabel('Username').fill('synthetic_admin');
  await page.getByLabel('Password').fill('synthetic_password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await month.selectOption('2026-06-01');
  await page.getByRole('button', { name: 'Investigate' }).click();
  await page
    .getByRole('status')
    .filter({ hasText: 'Investigation blocked' })
    .waitFor();
  assert.equal(await page.getByRole('article').count(), 0);
});
test('scoped answer preserves scope, mobile width and keyboard access', async (t) => {
  const page = await pageForTest(t, { width: 390, height: 844 });
  await chooseCustomer(page, 'Acme Industrial');
  await page.getByRole('button', { name: 'Investigate' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('article').waitFor();
  assert.match(
    await page.locator('.scope').textContent(),
    /CustomersAcme Industrial/,
  );
  await assertNoHorizontalOverflow(page);
  await page.screenshot({
    path: '/tmp/executive-bi-web-mobile.png',
    fullPage: true,
  });
  const figure = page.locator('.headline .figure');
  await figure.focus();
  await page.keyboard.press('Enter');
  const focused = (locator) =>
    locator.evaluate((element) => element === document.activeElement);
  const sheet = page.getByRole('dialog', {
    name: 'Where this change comes from',
  });
  await sheet.getByText('Technical details').waitFor();
  assert.equal(await focused(sheet.getByRole('heading').first()), true);
  await assertNoHorizontalOverflow(page);
  // The page behind the sheet cannot be reached until it closes.
  assert.equal(await page.locator('.page').getAttribute('inert'), '');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await page.waitForFunction(() =>
    document.activeElement?.matches('.headline .figure'),
  );
});
test('service and evidence failures are recoverable without stale evidence', async (t) => {
  const page = await pageForTest(t);
  await page.route('**/v1/investigations', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }),
  );
  await page.getByRole('button', { name: 'Investigate' }).click();
  await page
    .getByRole('status')
    .filter({ hasText: 'service unavailable' })
    .waitFor();
  await page.unroute('**/v1/investigations');
  await complete(page);
  await page.route('**/evidence/**', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }),
  );
  await page.locator('.headline .figure').click();
  await page
    .getByRole('status')
    .filter({ hasText: 'The evidence is unavailable' })
    .waitFor();
  assert.equal(await page.locator('#trail').getByText('Source').count(), 0);
});

test('malformed answers fail closed and document Markdown renders safely with its source available', async (t) => {
  const page = await pageForTest(t);
  await page.route('**/answer', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"answer":{}}',
    }),
  );
  await page.getByRole('button', { name: 'Investigate' }).click();
  await page
    .getByRole('status')
    .filter({ hasText: 'invalid answer' })
    .waitFor();
  assert.equal(await page.getByRole('article').count(), 0);
  await page.unroute('**/answer');
  await page.route('**/answer', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.answer.context[0].text =
      '# August sales review\n\n**Synthetic context** with source formatting.';
    await route.fulfill({ response, json: body });
  });
  await complete(page);
  assert.equal(
    await page.getByRole('heading', { name: 'August sales review' }).count(),
    1,
  );
  assert.equal(
    await page.locator('.context-claim strong').textContent(),
    'Synthetic context',
  );
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.copiedMarkdown = value;
        },
      },
    });
  });
  await page.getByRole('button', { name: 'Copy source as Markdown' }).click();
  await page.getByText('Copied', { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => window.copiedMarkdown),
    '# August sales review\n\n**Synthetic context** with source formatting.',
  );
  await page
    .getByText('Copied', { exact: true })
    .waitFor({ state: 'hidden', timeout: 4000 });
  const textBox = await page
    .locator('.context-claim .markdown-content')
    .boundingBox();
  const copyBox = await page
    .locator('.context-claim .copy-markdown')
    .boundingBox();
  assert.ok(copyBox.y >= textBox.y + textBox.height);
  assert.equal(copyBox.x, textBox.x);
  await page.locator('.context-claim .citation-details summary').click();
  assert.equal(
    await page.getByRole('button', { name: /^Inspect source excerpt/ }).count(),
    1,
  );
  await page.route('**/evidence/**', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.evidence.content = {
      excerpt: '<img src=x onerror="window.injected=true">',
    };
    await route.fulfill({ response, json: body });
  });
  await page.getByRole('button', { name: /^Inspect source excerpt/ }).click();
  await page.locator('#trail').getByText('Technical details').waitFor();
  assert.match(await page.locator('#trail').textContent(), /<img src=x/);
  assert.equal(await page.locator('#trail img').count(), 0);
  assert.equal(await page.evaluate(() => window.injected), undefined);
  await page
    .locator('#trail')
    .getByRole('button', { name: 'Copy source as Markdown' })
    .click();
  assert.equal(
    await page.evaluate(() => window.copiedMarkdown),
    '<img src=x onerror="window.injected=true">',
  );
});

test('synthetic chart and retained trail support scoped values and keyboard inspection', async (t) => {
  const page = await pageForTest(t, { width: 390, height: 844 });
  await chooseCustomer(page, 'Riviera Advisory');
  await complete(page);
  const plans = page.locator('.plan-section');
  assert.match(await plans.textContent(), /growth€300/);
  assert.doesNotMatch(await plans.textContent(), /2,500/);
  await plans.locator('.figure').focus();
  await page.keyboard.press('Enter');
  const plan = page.getByRole('dialog', { name: 'MRR on the growth plan' });
  await plan.getByText(/MRR by plan, August 2026/).waitFor();
  assert.equal(await plan.locator('mark').textContent(), '€300');
  // Focus is back at once, so it is never taken from what comes next.
  assert.equal(
    await plan.getByRole('button', { name: 'Close' }).evaluate((button) => {
      button.click();
      return document.activeElement?.textContent;
    }),
    '€300',
  );
  const summary = page.getByText('How this answer was generated');
  await summary.focus();
  await page.keyboard.press('Enter');
  const trail = page.locator('.trail-details');
  assert.equal(await trail.getAttribute('open'), '');
  assert.equal(await trail.locator('ol li').count(), 6);
  assert.match(await trail.textContent(), /completed/);
  await openTrail(
    page,
    page.getByRole('button', { name: /^Inspect trail / }).first(),
  );
  await assertNoHorizontalOverflow(page);
});

test('synthetic incomplete and unavailable charts retain the executive answer', async (t) => {
  const page = await pageForTest(t);
  await page.route('**/answer', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.answer.chart.reconciles = false;
    body.answer.chart.unassignedMrrEurCents = 100;
    await route.fulfill({ response, json: body });
  });
  await complete(page);
  assert.match(
    await page.locator('.plan-section').textContent(),
    /Unassigned€1/,
  );
  assert.match(
    await page.getByRole('article').textContent(),
    /Incomplete breakdown/,
  );
  await page.unroute('**/answer');
  await page.route('**/answer', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    delete body.answer.chart;
    await route.fulfill({ response, json: body });
  });
  await complete(page);
  assert.equal(await page.locator('.bar-list').count(), 0);
  assert.match(
    await page.getByRole('article').textContent(),
    /chart unavailable/,
  );
});

test('minimal input and session history reopen scoped results and child evidence', async (t) => {
  const page = await pageForTest(t);
  assert.equal(await page.getByLabel('Question optional').count(), 0);
  assert.equal(await page.getByText(/Access:|Rule-based helper/).count(), 0);
  await complete(page);
  await page.getByRole('button', { name: SHARE }).click();
  await page.locator('.churn-rate-value').waitFor();
  await chooseCustomer(page, 'Riviera Advisory');
  await complete(page);
  assert.match(await page.locator('.scope').textContent(), /Riviera Advisory/);
  const history = await openHistory(page);
  await history
    .getByRole('link', { name: /Riviera Advisory/ })
    .first()
    .waitFor();
  await page.getByLabel('Search investigations').fill('no match');
  await history.getByText('No matching investigations.').waitFor();
  await page.getByLabel('Search investigations').fill('august 2026 all');
  await history.getByRole('link').first().click();
  await page.locator('.churn-rate-value').waitFor();
  assert.match(await page.locator('.scope').textContent(), /All customers/);
  assert.equal(await page.locator('.churn-rate-value').textContent(), '25%');
  await openTrail(page, page.locator('.churn-rate-value button'));
  assert.equal(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
    0,
  );
  await page.reload();
  await page.getByRole('button', { name: 'Sign in' }).waitFor();
  assert.equal(
    await page.getByRole('navigation', { name: 'Past investigations' }).count(),
    0,
  );
});

test('country follow-up action show compared values and protected evidence on mobile', async (t) => {
  const page = await pageForTest(t, { width: 390, height: 844 });
  await complete(page);
  await page.getByRole('button', { name: COUNTRIES }).click();
  await page.getByRole('table', { name: 'MRR by country' }).waitFor();
  const table = page.getByRole('table', {
    name: 'MRR by country',
  });
  assert.match(await table.textContent(), /Country.*Change/);
  assert.match(await table.textContent(), /−€1,700/);
  await assertNoHorizontalOverflow(page);
  const requestPromise = page.waitForRequest((request) =>
    request.url().includes('/evidence/'),
  );
  const trail = await openTrail(
    page,
    table.getByRole('row').last().getByRole('button').last(),
  );
  await requestPromise;
  assert.match(
    await trail.locator('.sum').textContent(),
    /August€2,500July−€4,200Change−€1,700/,
  );
  await trail.getByRole('button', { name: 'Close' }).click();
  assert.match(
    await page.getByRole('article').textContent(),
    /not churn or acquisition/,
  );
  await page.screenshot({
    path: '/tmp/executive-bi-country-mobile.png',
    fullPage: true,
  });
});

test('synthetic country account drill-down shows cited contributions from its own evidence on mobile', async (t) => {
  const page = await pageForTest(t, { width: 390, height: 844 });
  await complete(page);
  await page.getByRole('button', { name: COUNTRIES }).click();
  const action = page.getByRole('button', {
    name: 'Show customers in Germany',
  });
  await action.waitFor();
  const createPromise = page.waitForResponse((response) =>
    response.url().endsWith('/follow-ups'),
  );
  await action.click();
  const created = await (await createPromise).json();
  await page
    .getByRole('status')
    .filter({ hasText: 'Customer drill-down complete.' })
    .waitFor();
  const table = page.getByRole('table', {
    name: 'Five largest losses in Germany',
  });
  assert.match(await table.textContent(), /Acme Industrialcust_acme.*−€2,400/);
  const section = page.locator('[aria-labelledby=step-customers]');
  assert.match(
    await section.textContent(),
    /Gains.*Losses beyond the five largest.*MRR in July.*MRR in August.*Change/s,
  );
  const evidencePromise = page.waitForRequest((request) =>
    request.url().includes('/evidence/'),
  );
  const trail = await openTrail(
    page,
    table.getByRole('button', { name: '−€2,400', exact: true }),
  );
  const evidence = await evidencePromise;
  assert.ok(
    evidence.url().includes(`/${created.record.investigationId}/evidence/`),
  );
  assert.match(
    await trail.textContent(),
    /Acme Industrial.*August€0July−€2,400Change−€2,400.*MRR by customer in Germany, July 2026.*customer_country_change/s,
  );
  assert.equal(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
    0,
  );
  await assertNoHorizontalOverflow(page);
  await page.screenshot({
    path: '/tmp/executive-bi-customer-mobile.png',
    fullPage: true,
  });
  await trail.getByRole('button', { name: 'Close' }).click();
  await page.route('**/follow-ups', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }),
  );
  await action.click();
  await section
    .getByRole('status')
    .filter({ hasText: 'unavailable' })
    .waitFor();
  assert.equal(await table.count(), 0);
  assert.equal(await action.isEnabled(), true);
});

test('synthetic account drill-down announces empty losses and retained blocked results', async (t) => {
  const page = await pageForTest(t);
  await complete(page);
  await page.getByRole('button', { name: COUNTRIES }).click();
  await page.getByRole('button', { name: 'Show customers in Sweden' }).click();
  const section = page.locator('[aria-labelledby=step-customers]');
  await section
    .getByRole('heading', { name: 'No customer lost MRR in Sweden' })
    .waitFor();
  await page.route('**/follow-ups', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.status = 'blocked';
    body.record.status = 'blocked';
    body.warnings = ['synthetic_changed_totals'];
    await route.fulfill({ status: 422, json: body });
  });
  await page.getByRole('button', { name: 'Show customers in Germany' }).click();
  await section
    .getByRole('status')
    .filter({ hasText: 'Retained record:' })
    .waitFor();
  assert.equal(await section.getByRole('table').count(), 0);
  assert.equal(
    await page.getByRole('article', { name: 'Executive answer' }).count(),
    1,
  );
});

test('cross-source journey retains country scope and cites operational records on mobile', async (t) => {
  const page = await pageForTest(t, { width: 390, height: 844 });
  await complete(page);
  await page
    .getByRole('heading', { name: 'Losses outweighed gains' })
    .waitFor();
  await page.getByRole('button', { name: COUNTRIES }).click();
  await page.getByRole('button', { name: 'Show customers in Germany' }).click();
  await page
    .getByRole('heading', { name: 'Acme Industrial lost the most in Germany' })
    .waitFor();
  await page
    .getByRole('button', {
      name: REASONS_IN_GERMANY,
    })
    .click();
  const section = page.getByRole('region', {
    name: 'The records do not confirm a reason',
  });
  await section.getByText('CRM records', { exact: true }).waitFor();
  await section.getByText('CRM records', { exact: true }).click();
  await section.getByText('Support records', { exact: true }).click();
  assert.match(await section.textContent(), /Customers: Acme Industrial/);
  assert.match(await section.textContent(), /budget_frozen/);
  assert.match(await section.textContent(), /conflict/);
  await section
    .getByRole('button', {
      name: 'Inspect support query evidence',
      exact: true,
    })
    .click();
  await page
    .locator('#trail')
    .getByText(/synthetic_ops_query/)
    .waitFor({ state: 'attached' });
  await page.locator('#trail').getByRole('button', { name: 'Close' }).click();
  await section.getByText('Retained revenue evidence', { exact: true }).click();
  await section
    .getByRole('button', { name: /^Inspect parent evidence calculation_/ })
    .click();
  await page
    .locator('#trail')
    .getByText(/"largestLosses"/)
    .waitFor({ state: 'attached' });
  await page.screenshot({
    path: '/tmp/executive-bi-cross-source-mobile.png',
    fullPage: true,
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
});
test('a failed model plan is explained beside the sources read instead', async (t) => {
  const page = await pageForTest(t);
  await complete(page);
  const notice = page.getByText('did not return a usable choice of sources');
  await page.getByRole('button', { name: REASONS }).click();
  const section = page.locator('[aria-labelledby=step-context]');
  await section.getByText('Tentative hypotheses').waitFor();
  assert.equal(await notice.count(), 0);
  assert.equal(await page.locator('.model-review').count(), 0);
  await page.route('**/answer', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.answer?.record?.kind === 'mrr_cross_source') {
      body.answer.record.plan.planner = 'unavailable';
      body.answer.record.modelStatus = 'unavailable';
      body.answer.record.modelReview = { plan: { rejection: 'no_reply' } };
    }
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  await page.getByLabel('Username').fill('synthetic_admin');
  await page.getByLabel('Password').fill('synthetic_password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await notice.waitFor();
  await section
    .getByText('The model gave no usable reply in time, or its daily limit')
    .waitFor();
  await section.getByText('The model was not asked for reasons').waitFor();
  assert.equal(
    await section.locator('summary', { hasText: 'CRM records' }).count(),
    1,
  );
});

test('model proposals are shown with the decision on each', async (t) => {
  const cites = (kind, ...ids) => ({
    kind,
    supportingEvidenceIds: ids,
    contradictoryEvidenceIds: [],
  });
  const replies = {
    plan: { tools: ['crm', 'support'] },
    question: { topic: 'reasons', coversEverything: true },
    synthesis: {
      hypotheses: [
        cites('support', 'ops_support'),
        cites('usage', 'ops_support'),
        cites('pricing', 'invented_1'),
      ],
    },
  };
  const modelApp = await startApp(
    {},
    { complete: async (phase) => replies[phase] },
  );
  t.after(() => modelApp.close());
  const page = await pageForTest(t, { width: 390, height: 844 }, modelApp);
  // The model also matches a question that the rules cannot read.
  await page
    .getByLabel('Your question')
    .fill('What went wrong in August 2026?');
  await page.keyboard.press('Enter');
  await page
    .getByText(
      'An AI model matched your question to the one below, because the app does not know “wrong”.',
    )
    .waitFor();
  await page.getByLabel(`Then: ${REASONS}`).waitFor();
  await page.keyboard.press('Enter');
  const review = page.locator('.model-review');
  await review.waitFor();
  assert.deepEqual(await review.locator('tbody tr').allInnerTexts(), [
    'Read CRM and support records\tAccepted',
    'Support problems played a part\nBased on support records\n\tAccepted as possible, not proven',
    'Falling usage played a part\nBased on support records\n\tRejected\nNo matching record supports it.',
    'Pricing played a part\nBased on invented_1\n\tRejected\nIt cited evidence that this investigation does not have.',
  ]);
  await assertNoHorizontalOverflow(page);
  await review.screenshot({
    path: '/tmp/executive-bi-model-review-mobile.png',
  });
});

test('sign-out clears retained answers and requires another sign-in', async (t) => {
  const page = await pageForTest(t);
  await complete(page);
  const signedOut = page.waitForResponse(
    (response) => response.request().method() === 'DELETE',
  );
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign in' }).waitFor();
  const response = await signedOut;
  assert.equal(response.status(), 204);
  const replay = await page.request.post(
    new URL('/v1/investigations/resolve-question', page.url()).href,
    {
      headers: {
        'x-session-token': response.request().headers()['x-session-token'],
      },
      data: { question: 'Why?' },
    },
  );
  assert.equal(replay.status(), 401);
  await page.getByLabel('Username').fill('synthetic_admin');
  await page.getByLabel('Password').fill('synthetic_password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Investigate' }).waitFor();
  assert.equal(
    await page.getByRole('article', { name: 'Executive answer' }).count(),
    0,
  );
});

test('an answer that arrives after sign-out is not shown to the next user', async (t) => {
  const page = await pageForTest(t);
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route('**/v1/investigations/*/answer', async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  const requested = page.waitForRequest('**/v1/investigations/*/answer');
  await page.getByRole('button', { name: 'Investigate' }).click();
  await requested;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Username').fill('synthetic_colleague');
  const arrived = page.waitForResponse('**/v1/investigations/*/answer');
  release();
  await (await arrived).finished();
  await page.getByLabel('Password').fill('synthetic_password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Investigate' }).waitFor();
  assert.equal(await page.getByRole('article').count(), 0);
  await (
    await openHistory(page)
  )
    .getByText('Your investigations will appear here.')
    .waitFor();
});

test('sign-in and sign-out explain when the server refuses or cannot be reached', async (t) => {
  const page = await pageForTest(t);
  await page.route('**/v1/sessions', (route) =>
    route.request().method() === 'DELETE'
      ? route.abort()
      : route.fulfill({
          status: 429,
          json: { status: 'too_many_attempts' },
        }),
  );
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page
    .getByRole('alert')
    .filter({ hasText: 'the server could not end your session' })
    .waitFor();
  await page.getByLabel('Username').fill('synthetic_admin');
  await page.getByLabel('Password').fill('synthetic_password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page
    .getByRole('alert')
    .filter({ hasText: 'Too many sign-in attempts' })
    .waitFor();
});

test('a figure leads from the answer to its source records beside the page', async (t) => {
  const page = await pageForTest(t, { width: 1440, height: 900 });
  await complete(page);
  // On a wide screen the headline's trail is already open, without taking focus.
  const trail = page.getByRole('complementary');
  await trail.getByText('Technical details').waitFor();
  assert.match(
    await trail.locator('.sum').textContent(),
    /August€2,500July−€4,200Change−€1,700/,
  );
  assert.equal(
    await trail.evaluate((element) => element.contains(document.activeElement)),
    false,
  );
  const headline = page.locator('.headline .figure');
  assert.equal(await headline.getAttribute('aria-expanded'), 'true');

  // Another figure replaces it, with only that customer's records.
  const losses = page.getByRole('table', {
    name: 'Customers who left or paid less',
  });
  await openTrail(page, losses.getByRole('button', { name: '−€2,400' }));
  await trail.getByRole('heading', { name: 'Acme Industrial' }).waitFor();
  assert.equal(await headline.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(await trail.locator('mark').allTextContents(), [
    '−€2,400',
    '−€2,400',
    '−€2,400',
    '€2,400',
  ]);
  assert.match(
    await trail.locator('.trail-steps').textContent(),
    /sub_acme, cancelled 12 August 2026€0/,
  );
  assert.doesNotMatch(
    await trail.locator('.trail-steps').textContent(),
    /Berlin|Riviera|Nordic|London/,
  );
  await assertNoHorizontalOverflow(page);
  await trail.getByRole('button', { name: 'Close' }).click();
  assert.equal(await trail.count(), 0);
});

test('follow-ups form a path, each asked from the finding it extends', async (t) => {
  const page = await pageForTest(t);
  await complete(page);
  const focused = () => page.evaluate(() => document.activeElement?.id);
  const path = page.getByRole('navigation', { name: 'Investigation path' });
  const labels = () => path.getByRole('listitem').allTextContents();
  const asked = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/follow-ups'))
      asked.push([request.url().split('/').at(-2), request.postDataJSON()]);
  });
  assert.equal(await path.count(), 0);

  // Asking moves to the answer, and the question is not offered again.
  await page.getByRole('button', { name: REASONS }).focus();
  await page.keyboard.press('Enter');
  await page
    .getByRole('heading', { name: 'The records do not confirm a reason' })
    .waitFor();
  assert.equal(await focused(), 'step-context');
  assert.equal(await page.getByRole('button', { name: REASONS }).count(), 0);

  // A question about something else keeps the answer already found.
  await page.getByRole('button', { name: COUNTRIES }).click();
  await page
    .getByRole('heading', { name: 'MRR fell most in Germany' })
    .waitFor();
  assert.deepEqual(await labels(), ['Answer', 'Reasons', 'Countries']);
  const countries = page.getByRole('table', { name: 'MRR by country' });
  const shown = await countries.getByRole('row').count();
  await page.getByRole('button', { name: /^Show 1 country without/ }).click();
  assert.equal(await countries.getByRole('row').count(), shown + 1);
  await page.getByRole('button', { name: 'Show customers in Germany' }).click();
  await page
    .getByRole('heading', { name: 'Acme Industrial lost the most in Germany' })
    .waitFor();

  // Asked from Germany's customers, the same question covers only them.
  await page.getByRole('button', { name: REASONS_IN_GERMANY }).click();
  await path.getByRole('button', { name: 'Reasons in Germany' }).waitFor();
  assert.deepEqual(await labels(), [
    'Answer',
    'Countries',
    'Customers in Germany',
    'Reasons in Germany',
  ]);
  await page
    .getByRole('heading', { name: 'The records do not confirm a reason' })
    .waitFor();
  assert.equal(asked.length, 4);
  assert.equal(asked[3][0], asked[2][1].investigationId);
  assert.equal(asked[0][0], asked[1][0]);

  // Another country replaces what came from the first one.
  await page.getByRole('button', { name: 'Show customers in Sweden' }).click();
  await path.getByRole('button', { name: 'Customers in Sweden' }).waitFor();
  assert.deepEqual(await labels(), [
    'Answer',
    'Countries',
    'Customers in Sweden',
  ]);
  await path.getByRole('button', { name: 'Countries' }).click();
  assert.equal(await focused(), 'step-country');
  await assertNoHorizontalOverflow(page);

  // Reopening reads the saved path, without asking again or taking focus.
  await complete(page);
  assert.equal(await path.count(), 0);
  const count = asked.length;
  await (await openHistory(page)).getByRole('link').nth(1).click();
  await path.waitFor();
  assert.equal((await labels()).length, 3);
  assert.equal(asked.length, count);
  assert.doesNotMatch(await focused(), /^step-/);
});

test('charts tell losses from gains and trace each value', async (t) => {
  for (const width of [390, 1440]) {
    const page = await pageForTest(t, { width, height: 900 });
    await complete(page);
    const movement = page.getByRole('region', {
      name: 'Losses outweighed gains',
    });
    assert.deepEqual(await movement.getByRole('button').allTextContents(), [
      '−€2,400',
      '−€100',
      '+€200',
      '+€600',
      '−€1,700',
    ]);
    // Losses end where gains start, on one scale.
    const bars = await movement
      .locator('.movement-track i')
      .evaluateAll((items) =>
        items.map((item) => {
          const { left, right } = item.getBoundingClientRect();
          return { left, right, width: right - left };
        }),
      );
    const [left, , more, returned] = bars;
    assert.ok(Math.abs(left.right - more.left) < 1);
    assert.ok(Math.abs(left.width / returned.width - 4) < 0.1);
    const trail = await openTrail(
      page,
      movement.getByRole('button', { name: '−€2,400' }),
    );
    assert.match(
      await trail.locator('.sum').textContent(),
      /July€4,200New or returning\+€600Paid more\+€200Paid less−€100Left−€2,400August€2,500/,
    );
    await trail.getByRole('button', { name: 'Close' }).click();
    const trend = page.getByRole('region', { name: 'MRR since June 2026' });
    await openTrail(page, trend.getByRole('button', { name: '€4,800' }));
    assert.match(
      await trail.textContent(),
      /MRR at the end of each month to August 2026, for all customers: €4,800/,
    );
    await trail.getByRole('button', { name: 'Close' }).click();
    await trend.getByText('All months').click();
    assert.equal(await trend.getByRole('row').count(), 3);
    await assertNoHorizontalOverflow(page);
  }
});

test('the trend breaks where a month has no complete data', async (t) => {
  const page = await pageForTest(t);
  await page.route('**/answer', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.answer.trend.data.unshift(
      { month: '2026-04-01', mrrEurCents: 300_000 },
      { month: '2026-05-01', mrrEurCents: null },
    );
    await route.fulfill({ response, json: body });
  });
  await complete(page);
  const trend = page.getByRole('region', { name: 'MRR since April 2026' });
  await trend.locator('.trend').getByText('No complete data').waitFor();
  assert.equal(await trend.locator('.trend-gap').count(), 1);
  assert.equal(
    (await trend.locator('.trend-line').getAttribute('d')).split('M').length,
    3,
  );
});

/** Signs in on a page that shows the sign-in form. */
async function signInAs(page, username) {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill('synthetic_password');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('an investigation has its own address, through reload, Back, and sign-out', async (t) => {
  const page = await pageForTest(t);
  await complete(page);
  await page.getByRole('button', { name: COUNTRIES }).click();
  await page.getByRole('button', { name: 'Show customers in Germany' }).click();
  await page.getByRole('button', { name: REASONS_IN_GERMANY }).click();
  await page
    .getByRole('heading', { name: 'The records do not confirm a reason' })
    .waitFor();
  const first = page.url();
  assert.match(first, /#\/investigations\/[0-9a-f-]{36}$/);
  await chooseCustomer(page, 'Riviera Advisory');
  await complete(page);
  const second = page.url();
  assert.notEqual(second, first);

  // Back opens the first again, with its question and its whole path.
  const labels = () =>
    page
      .getByRole('navigation', { name: 'Investigation path' })
      .getByRole('listitem')
      .allTextContents();
  const expected = [
    'Answer',
    'Countries',
    'Customers in Germany',
    'Reasons in Germany',
  ];
  await page.goBack();
  await page.getByRole('button', { name: 'Reasons in Germany' }).waitFor();
  assert.equal(page.url(), first);
  assert.deepEqual(await labels(), expected);
  assert.equal(
    await page.getByRole('button', { name: /^Customers: / }).textContent(),
    'Customers: all customers',
  );

  // A reload ends the session in the page, and the address opens after sign-in.
  const posted = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && !request.url().endsWith('/sessions'))
      posted.push(request.url());
  });
  await page.reload();
  assert.equal(await page.getByRole('article').count(), 0);
  await signInAs(page, 'synthetic_admin');
  await page.getByRole('button', { name: 'Reasons in Germany' }).waitFor();
  assert.deepEqual(await labels(), expected);
  assert.deepEqual(posted, []);

  // Saved history lists both, and signing out leaves no address behind.
  const history = await openHistory(page);
  await history.getByRole('link').nth(1).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign in' }).waitFor();
  assert.equal(new URL(page.url()).hash, '');
});

test('a link is private until shared, and then only for reading', async (t) => {
  const page = await pageForTest(t);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signInAs(page, 'alice');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value) => (window.copied = value) },
    });
  });
  await complete(page);
  const link = page.url();
  const visit = async (username) => {
    const context = await app.browser.newContext({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const other = await context.newPage();
    other.setDefaultTimeout(10_000);
    await other.goto(link);
    await signInAs(other, username);
    return other;
  };
  const refused = (other) =>
    other
      .getByRole('status')
      .filter({ hasText: 'does not exist, or you do not have access' })
      .waitFor();
  await refused(await visit('synthetic_colleague'));

  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const share = page.getByRole('dialog', { name: 'Share this investigation' });
  await share.getByRole('button', { name: 'Share and copy link' }).click();
  await share.getByText('Link copied.').waitFor();
  assert.equal(await page.evaluate(() => window.copied), link);

  // The same person is refused or let in by what they may see now.
  const reader = await visit('synthetic_colleague');
  await reader.getByRole('article').waitFor();
  await reader.getByText('Shared with you to read.').waitFor();
  assert.equal(await reader.getByRole('button', { name: REASONS }).count(), 0);
  assert.equal(await reader.getByRole('button', { name: 'Share' }).count(), 0);
  await openTrail(reader, reader.locator('.headline .figure'));
  await refused(await visit('bob'));

  await share.getByRole('button', { name: 'Stop sharing' }).click();
  await share.getByText('The link now works only for you.').waitFor();
  await refused(await visit('synthetic_colleague'));
});

test('an address that is not an investigation is explained', async (t) => {
  const page = await pageForTest(t);
  await page.evaluate(() => {
    window.location.hash = '#/investigations/%E0%A4%A';
  });
  await page
    .getByRole('status')
    .filter({ hasText: 'does not exist, or you do not have access' })
    .waitFor();
  await complete(page);
});

test('a demo lets a visitor in without an account, and says when the model limit is reached', async (t) => {
  const demo = await startApp(
    {},
    {
      complete: async () => {
        throw new ModelBudgetError('No calls left.');
      },
    },
    true,
  );
  t.after(() => demo.close());
  const context = await demo.browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(demo.url);
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await page.getByRole('button', { name: 'Investigate' }).waitFor();
  const box = page.getByLabel('Your question');
  await box.fill('Why did MRR wobble in August 2026?');
  await box.press('Enter');
  await page.getByText('AI model limit is used up').waitFor();
  await complete(page);
});
