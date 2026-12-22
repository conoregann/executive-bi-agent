// Four customers whose history tells a known story, and a month with missing
// billing records. Synthetic. The correct answer to each story was written first,
// in evals/investigations/company-stories.json. Change both together.

/** The billing export for this month stopped early. */
export const INCOMPLETE_MONTH = {
  month: '2025-12-01',
  freshness: '2025-12-19T23:00:00Z',
  /** The share of customers missing from the export. */
  missing: 0.3,
};

/** `customer` builds a customer from its monthly plan, country, and prices. */
export const storyCustomers = (customer) => [
  // Pricing dispute: both object to new prices in October 2025, but Brannick
  // was already using the product less.
  {
    ...customer(
      'velmora',
      'Velmora Logistics',
      ['other', 'enterprise', 'partner', 'Jonas Weber'],
      '2024-06-11T09:00:00Z',
      (month) => ({
        plan: 'enterprise',
        country: 'NL',
        subscriptions: [['', month < '2025-10-01' ? 2600 : 1500]],
      }),
    ),
    activeUsers: () => 64,
    events: [
      [
        'crm',
        '2025-10-06',
        'pricing_objection',
        'Customer rejected the October price list and asked for a smaller contract.',
      ],
    ],
  },
  {
    ...customer(
      'brannick',
      'Brannick Foods',
      ['retail', 'enterprise', 'sales_outbound', 'Amelia Smith'],
      '2024-03-04T09:00:00Z',
      (month) =>
        month <= '2025-10-01' && {
          plan: 'enterprise',
          country: 'US',
          subscriptions: [
            month < '2025-10-01' ? ['', 2200] : ['', 0, '2025-10-20T10:00:00Z'],
          ],
        },
    ),
    activeUsers: (month) =>
      ({
        '2025-07-01': 48,
        '2025-08-01': 36,
        '2025-09-01': 24,
        '2025-10-01': 12,
      })[month] ?? 60,
    events: [
      [
        'crm',
        '2025-09-18',
        'budget_frozen',
        'Customer froze its software budget before the new price list was announced.',
      ],
      [
        'crm',
        '2025-10-14',
        'pricing_objection',
        'Customer objected to the October price list; its budget was already frozen.',
      ],
    ],
  },
  // Unrelated outage: Tornvik escalates an outage that happened after it left.
  {
    ...customer(
      'tornvik',
      'Tornvik Retail',
      ['retail', 'enterprise', 'sales_outbound', 'Lina Berg'],
      '2024-09-16T09:00:00Z',
      (month) =>
        month <= '2026-03-01' && {
          plan: 'enterprise',
          country: 'NO',
          subscriptions: [
            month < '2026-03-01' ? ['', 2500] : ['', 0, '2026-03-04T10:00:00Z'],
          ],
        },
    ),
    activeUsers: () => 48,
    events: [
      [
        'crm',
        '2026-02-12',
        'budget_frozen',
        'Customer gave notice to cancel because its budget was frozen.',
      ],
      [
        'support',
        '2026-03-11',
        'escalation',
        'Customer escalated the sign-in outage of 10 March while exporting its data after cancelling.',
      ],
    ],
  },
  // Recovery: Selmara leaves after repeated errors and returns once fixed.
  {
    ...customer(
      'selmara',
      'Selmara Health',
      ['other', 'enterprise', 'partner', 'Marta Fischer'],
      '2024-10-07T09:00:00Z',
      (month) =>
        month !== '2025-07-01' && {
          plan: 'enterprise',
          country: 'AT',
          subscriptions: [
            month === '2025-06-01'
              ? ['', 0, '2025-06-17T10:00:00Z']
              : ['', 2100],
          ],
        },
    ),
    activeUsers: (month) => (month === '2025-06-01' ? 20 : 52),
    events: [
      [
        'support',
        '2025-05-20',
        'escalation',
        'Customer escalated wrong totals in exported reports.',
      ],
      [
        'support',
        '2025-06-09',
        'escalation',
        'Customer escalated the same report errors again; not fixed yet.',
      ],
      [
        'crm',
        '2025-06-16',
        'pricing_objection',
        'Customer also asked for a lower price before cancelling.',
      ],
      [
        'crm',
        '2025-08-05',
        'renewal',
        'Customer returned at its previous price after the report errors were fixed.',
      ],
    ],
  },
];
