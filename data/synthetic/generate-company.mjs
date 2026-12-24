// Generates Northstar Workspace, a fictional company; never production data.
// The same seed always gives the same company. Writes:
// - company.json, everything PostgreSQL is seeded with (not committed);
// - the two *-2026.json test fixtures, five of those customers from June 2026.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { INCOMPLETE_MONTH, storyCustomers } from './stories.mjs';

export const SEED = 'northstar-1';
const FRESHNESS = '2026-09-01T08:00:00Z';
const MONTHS = Array.from({ length: 20 }, (_, index) =>
  new Date(Date.UTC(2025, index, 1)).toISOString().slice(0, 10),
);
const FIXTURE_MONTHS = MONTHS.slice(-3);

// How many customers join each month. The first month holds the existing base,
// and nobody new joins in July or August 2026.
const JOINING = [76, 5, 7, 6, 5, 6, 4, 3, 8, 7, 6, 4, 9, 8, 9, 10, 9, 9, 0, 0];

const REGIONS = {
  uk_ireland: ['GB', 'IE'],
  dach: ['DE', 'AT', 'CH'],
  nordics: ['DK', 'FI', 'NO', 'SE'],
  north_america: ['CA', 'US'],
  rest_of_europe: ['BE', 'ES', 'FR', 'IT', 'NL'],
};
const regionOf = (country) =>
  Object.keys(REGIONS).find((region) => REGIONS[region].includes(country));

// A value's share of the list is its probability.
const COUNTRIES =
  'DE DE DE DE DE GB GB GB GB FR FR FR NL NL SE SE US US US AT CH BE DK ES FI IE IT NO CA'.split(
    ' ',
  );
const INDUSTRIES = [
  'technology',
  'technology',
  'financial_services',
  'professional_services',
  'professional_services',
  'retail',
  'manufacturing',
  'other',
];
const CHANNELS = [
  'sales_outbound',
  'sales_outbound',
  'partner',
  'paid_search',
  'organic',
  'product_led',
];
const OWNERS = [
  'Marta Fischer',
  'Jonas Weber',
  'Amelia Smith',
  'Lina Berg',
  'Claire Martin',
];
const PLANS = ['starter', 'growth', 'enterprise'];
const SIZE_OF_PLAN = {
  starter: ['small', 'small', 'small', 'mid_market'],
  growth: ['small', 'mid_market', 'mid_market', 'mid_market'],
  enterprise: ['mid_market', 'enterprise', 'enterprise', 'enterprise'],
};
// Monthly list prices in EUR, as [lowest, highest].
const PRICES = {
  starter: [150, 500],
  growth: [500, 1100],
  enterprise: [1000, 1900],
};
// Invented words, so that no name belongs to a real company.
const NAME_STARTS =
  'Aldermoor Birchwick Calderby Dornhal Elmsund Fjordby Garnholt Harrowen Irisvik Juniholm Kestrelby Larchau Marlowen Nettlau Orchau Pinholt Quillby Rowanvik Sablau Thornsund'.split(
    ' ',
  );
const NAME_ENDS =
  'Analytics Freight Health Labs Logistics Media Partners Studio Supply Systems'.split(
    ' ',
  );

/** A repeatable random source; each customer has its own, named by its ID. */
function createRandom(name) {
  let state = 2166136261;
  for (const character of `${SEED}:${name}`)
    state = Math.imul(state ^ character.charCodeAt(0), 16777619);
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const integer = (low, high) => low + Math.floor(next() * (high - low + 1));
  return {
    chance: (probability) => next() < probability,
    integer,
    pick: (values) => values[integer(0, values.length - 1)],
  };
}

const at = (month, day, hour = 9) =>
  `${month.slice(0, 8)}${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;

/** Builds a customer written by hand. A month without a value has no row. */
function customer(id, name, profile, createdAt, historyOf) {
  const [industry, companySize, acquisitionChannel, accountOwner] = profile;
  return {
    customerId: `cust_${id}`,
    customerName: name,
    industry,
    companySize,
    acquisitionChannel,
    accountOwner,
    createdAt,
    months: MONTHS.filter(
      (month) => month >= `${createdAt.slice(0, 7)}-01` && historyOf(month),
    ).map((month) => {
      const { subscriptions, ...rest } = historyOf(month);
      return {
        month,
        ...rest,
        subscriptions: subscriptions.map(([suffix, euros, cancelledAt]) => ({
          subscriptionId: `sub_${id}${suffix}`,
          mrrEurCents: euros * 100,
          cancelledAt: cancelledAt ?? null,
        })),
      };
    }),
  };
}

/**
 * Five customers written by hand. Their June to August 2026 figures are the
 * expected results of tests and evaluations, so do not change them.
 */
function fixtureCustomers() {
  return [
    customer(
      'acme',
      'Acme Industrial',
      ['manufacturing', 'enterprise', 'sales_outbound', 'Marta Fischer'],
      '2025-02-10T09:00:00Z',
      (month) => ({
        plan: 'enterprise',
        country: 'DE',
        subscriptions: [
          month === '2026-08-01'
            ? ['', 0, '2026-08-12T10:00:00Z']
            : ['', month < '2025-11-01' ? 1800 : 2400],
        ],
      }),
    ),
    // Berlin moves from GB to DE and from Starter to Growth in July 2026.
    customer(
      'berlin',
      'Berlin Legal',
      ['professional_services', 'mid_market', 'partner', 'Jonas Weber'],
      '2025-04-18T09:00:00Z',
      (month) =>
        month < '2026-07-01'
          ? {
              plan: 'starter',
              country: 'GB',
              subscriptions:
                month < '2026-01-01'
                  ? [['', 700]]
                  : [
                      ['', 700],
                      ['_extra', 200],
                    ],
            }
          : {
              plan: 'growth',
              country: 'DE',
              subscriptions: [['', month === '2026-07-01' ? 900 : 1100]],
            },
    ),
    customer(
      'london',
      'London Retail Group',
      ['retail', 'enterprise', 'sales_outbound', 'Amelia Smith'],
      '2025-01-12T09:00:00Z',
      () => ({
        plan: 'enterprise',
        country: 'GB',
        subscriptions: [['', 500]],
      }),
    ),
    customer(
      'nordic',
      'Nordic Ventures',
      ['technology', 'small', 'product_led', 'Lina Berg'],
      '2026-05-05T09:00:00Z',
      (month) => ({
        plan: 'starter',
        country: 'SE',
        subscriptions: [['', month === '2026-07-01' ? 0 : 600]],
      }),
    ),
    customer(
      'riviera',
      'Riviera Advisory',
      ['financial_services', 'mid_market', 'paid_search', 'Claire Martin'],
      '2025-06-02T09:00:00Z',
      (month) => ({
        plan: 'growth',
        country: 'FR',
        subscriptions: [['', month === '2026-08-01' ? 300 : 400]],
      }),
    ),
  ];
}

/** Gives one customer a history of price, plan, and country changes. */
function generateCustomer(number, joined) {
  const id = String(number).padStart(3, '0');
  const random = createRandom(id);
  let plan = random.pick(['starter', 'starter', 'growth', 'growth', PLANS[2]]);
  let country = random.pick(COUNTRIES);
  let price = random.integer(...PRICES[plan].map((euros) => euros / 10)) * 10;
  let extra = random.chance(0.1) ? 100 : 0;
  // The base in the first month signed up during 2024.
  const createdAt =
    joined === 0
      ? at(`2024-${String(random.integer(1, 12)).padStart(2, '0')}-01`, 15)
      : at(MONTHS[joined], random.integer(1, 27));
  const profile = {
    customerId: `cust_${id}`,
    customerName: `${NAME_STARTS[number % 20]} ${NAME_ENDS[Math.floor(number / 20)]}`,
    industry: random.pick(INDUSTRIES),
    companySize: random.pick(SIZE_OF_PLAN[plan]),
    acquisitionChannel: random.pick(CHANNELS),
    accountOwner: random.pick(OWNERS),
    createdAt,
  };

  const months = [];
  let returnsIn = 0;
  for (let index = joined; index < MONTHS.length; index += 1) {
    const month = MONTHS[index];
    let cancelledAt = null;
    if (returnsIn > 0) {
      returnsIn -= 1;
      if (returnsIn > 0) continue;
    } else if (index > joined) {
      if (random.chance(0.012)) {
        cancelledAt = at(month, random.integer(2, 27), 10);
      } else if (plan !== 'enterprise' && random.chance(0.006)) {
        plan = PLANS[PLANS.indexOf(plan) + 1];
        price = Math.max(price + 100, PRICES[plan][0]);
      } else if (random.chance(0.03)) {
        price += Math.max(
          10,
          Math.round((price * random.pick([1, 2])) / 100) * 10,
        );
      } else if (random.chance(0.014)) {
        price -= Math.max(
          10,
          Math.round((price * random.pick([1, 2])) / 100) * 10,
        );
      } else if (random.chance(0.002)) {
        country = random.pick(COUNTRIES);
      } else if (extra === 0 && random.chance(0.005)) {
        extra = 100;
      }
    }
    // A cancelled month is recorded at zero; later months have no row.
    const paid = (euros) => (cancelledAt ? 0 : euros * 100);
    months.push({
      month,
      plan,
      country,
      subscriptions: [
        { subscriptionId: `sub_${id}`, mrrEurCents: paid(price), cancelledAt },
        ...(extra
          ? [
              {
                subscriptionId: `sub_${id}_extra`,
                mrrEurCents: paid(extra),
                cancelledAt,
              },
            ]
          : []),
      ],
    });
    if (cancelledAt) {
      if (!random.chance(0.2)) break;
      returnsIn = random.integer(2, 4);
    }
  }
  return { ...profile, months };
}

/** Monthly usage, and the CRM and support records around it. */
function operationalRecords({ customerId, months }, index) {
  const random = createRandom(`${customerId}:operations`);
  const usage = random.integer(8, 120);
  const total = (month) =>
    month.subscriptions.reduce((sum, item) => sum + item.mrrEurCents, 0);
  return months.flatMap((current, position) => {
    const { month } = current;
    const previous = months[position - 1];
    const change = previous ? total(current) - total(previous) : 0;
    const record = (source, day, category, note) => ({
      recordId: `synthetic_${source}_${index}_${month}`,
      customerId,
      source,
      month,
      observedAt: at(month, day, 0),
      freshness: FRESHNESS,
      activeUsers: null,
      category,
      note,
    });
    const records = [
      {
        ...record(
          'usage',
          1,
          'monthly_active_users',
          'Synthetic monthly usage summary',
        ),
        activeUsers: Math.round((usage * random.integer(85, 115)) / 100),
      },
    ];
    // Most losses leave a CRM record, and some customers without one do too.
    if (random.chance(change < 0 ? 0.7 : 0.03))
      records.push(
        record(
          'crm',
          random.integer(1, 27),
          random.pick([
            'renewal',
            'renewal',
            'budget_frozen',
            'pricing_objection',
          ]),
          'Synthetic account event; reported reason is not causal proof.',
        ),
      );
    if (random.chance(change < 0 ? 0.25 : 0.03))
      records.push(
        record(
          'support',
          random.integer(1, 27),
          random.pick(['question', 'question', 'escalation']),
          'Synthetic support case; relationship to revenue unconfirmed.',
        ),
      );
    return records;
  });
}

/** Records for the five fixture customers, written by hand like their MRR. */
function fixtureOperationalRecords({ customerId, months }, index) {
  return months.flatMap(({ month }) => {
    const base = {
      customerId,
      month,
      observedAt: at(month, 1, 0),
      freshness:
        customerId === 'cust_riviera' ? '2026-07-01T00:00:00Z' : FRESHNESS,
      activeUsers: null,
    };
    const records = [
      {
        ...base,
        recordId: `synthetic_usage_${index}_${month}`,
        source: 'usage',
        activeUsers:
          month === '2026-08-01' &&
          ['cust_acme', 'cust_london'].includes(customerId)
            ? 10
            : 50,
        category: 'monthly_active_users',
        note: 'Synthetic monthly usage summary',
      },
    ];
    if (month === '2026-08-01' && customerId !== 'cust_nordic')
      records.push({
        ...base,
        recordId: `synthetic_crm_${index}`,
        source: 'crm',
        freshness: FRESHNESS,
        category:
          customerId === 'cust_riviera'
            ? 'pricing_objection'
            : customerId === 'cust_acme'
              ? 'budget_frozen'
              : 'renewal',
        note:
          customerId === 'cust_acme'
            ? 'Account owner recorded a budget freeze, conflicting with a general pricing explanation.'
            : 'Synthetic account event; reported reason is not causal proof.',
      });
    if (month === '2026-07-01' && customerId === 'cust_acme')
      records.push({
        ...base,
        recordId: 'synthetic_support_acme',
        source: 'support',
        observedAt: '2026-07-25T00:00:00Z',
        category: 'escalation',
        note: 'Synthetic performance escalation preceding cancellation; relationship unconfirmed.',
      });
    return records;
  });
}

/** Usage and the written events of one story customer. */
function storyRecords({ customerId, months, activeUsers, events }) {
  const slug = customerId.replace('cust_', '');
  const record = (source, day, category, note, users = null) => ({
    recordId: `synthetic_${source}_${slug}_${day.slice(0, 7)}-01`,
    customerId,
    source,
    month: `${day.slice(0, 7)}-01`,
    observedAt: `${day}T00:00:00Z`,
    freshness: FRESHNESS,
    activeUsers: users,
    category,
    note,
  });
  return [
    ...months.map(({ month }) =>
      record(
        'usage',
        month,
        'monthly_active_users',
        'Synthetic monthly usage summary',
        activeUsers(month),
      ),
    ),
    ...events.map((event) => record(...event)),
  ];
}

const coverageOf = (months, extra = {}) =>
  months.map((month) => ({
    ...extra,
    month,
    status: 'complete',
    freshness: FRESHNESS,
  }));

const isMissing = ({ customerId }, month) =>
  month === INCOMPLETE_MONTH.month &&
  createRandom(`${customerId}:billing`).chance(INCOMPLETE_MONTH.missing);

function subscriptionMonths(customers, months) {
  return {
    label: 'Synthetic data for Northstar Workspace; not real customer data.',
    source: 'analytics.subscription_month',
    freshness: FRESHNESS,
    coverage: coverageOf(months).map((item) =>
      item.month === INCOMPLETE_MONTH.month
        ? {
            month: item.month,
            status: 'incomplete',
            freshness: INCOMPLETE_MONTH.freshness,
          }
        : item,
    ),
    rows: months.flatMap((month) =>
      customers.flatMap((customer) =>
        customer.months
          .filter((item) => item.month === month && !isMissing(customer, month))
          .flatMap(({ plan, country, subscriptions }) =>
            subscriptions.map(
              ({ subscriptionId, mrrEurCents, cancelledAt }) => ({
                customerId: customer.customerId,
                customerName: customer.customerName,
                subscriptionId,
                month,
                mrrEurCents,
                isActiveAtMonthEnd: mrrEurCents > 0,
                cancelledAt,
                plan,
                country,
                region: regionOf(country),
                industry: customer.industry,
                companySize: customer.companySize,
              }),
            ),
          ),
      ),
    ),
  };
}

function operations(rows, months) {
  return {
    label: 'synthetic',
    coverage: ['usage', 'crm', 'support'].flatMap((source) =>
      coverageOf(months, { source }),
    ),
    rows: rows.filter((row) => months.includes(row.month)),
  };
}

export function generateCompany() {
  const fixtures = fixtureCustomers();
  const joining = JOINING.flatMap((count, index) =>
    Array.from({ length: count }, () => index),
  );
  const generated = joining.map((joined, index) =>
    generateCustomer(index + 1, joined),
  );
  const stories = storyCustomers(customer);
  const customers = [...fixtures, ...stories, ...generated];
  const fixtureRecords = fixtures.flatMap(fixtureOperationalRecords);
  const records = [
    ...fixtureRecords,
    ...stories.flatMap(storyRecords),
    ...generated.flatMap((customer, index) =>
      operationalRecords(customer, fixtures.length + index),
    ),
  ];
  return {
    company: {
      ...subscriptionMonths(customers, MONTHS),
      // Plan and country are the latest ones; history is in the rows.
      customers: customers.map(({ months, ...item }) => ({
        customerId: item.customerId,
        customerName: item.customerName,
        industry: item.industry,
        companySize: item.companySize,
        acquisitionChannel: item.acquisitionChannel,
        accountOwner: item.accountOwner,
        createdAt: item.createdAt,
        plan: months.at(-1).plan,
        country: months.at(-1).country,
      })),
      operations: operations(records, MONTHS),
    },
    fixtures: {
      subscriptionMonths: subscriptionMonths(fixtures, FIXTURE_MONTHS),
      operations: operations(fixtureRecords, FIXTURE_MONTHS),
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { company, fixtures } = generateCompany();
  for (const [file, value, indent] of [
    ['company.json', company],
    ['subscription-month-2026.json', fixtures.subscriptionMonths, 2],
    ['operations-2026.json', fixtures.operations, 2],
  ])
    writeFileSync(
      new URL(file, import.meta.url),
      `${JSON.stringify(value, null, indent)}\n`,
    );
}
