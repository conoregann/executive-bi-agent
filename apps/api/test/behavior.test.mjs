import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { InMemoryInvestigationStore } from '@executive-bi/investigations';
import { createOperationalRepository } from '@executive-bi/operations';
import {
  createMrrDeclineApi,
  loadSyntheticMrrDeclineDependencies,
} from '../dist/index.js';
import { hashPassword } from '../dist/access.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';
import { createRecorder } from './helpers/recorder.mjs';

// Complete API behavior on synthetic data, one fixture per scenario. Requests
// come from a signed-in admin, whose session is not recorded, except in
// scenarios with `sessions`, which record the sessions they send. After a
// reviewed behavior change, regenerate the fixtures with
// `pnpm --filter @executive-bi/api test:update-behavior`.
const dependencies = await loadSyntheticMrrDeclineDependencies();
const operations = createOperationalRepository(
  JSON.parse(
    await readFile(
      new URL('../../../data/synthetic/operations-2026.json', import.meta.url),
      'utf8',
    ),
  ),
);
const password = 'synthetic-password';
const passwordHash = await hashPassword(password);
const CROSS_SOURCE = 'Investigate revenue losses across sources';

function behavior(name, options, run) {
  test(`synthetic behavior: ${name}`, async (t) => {
    t.mock.timers.enable({
      apis: ['Date'],
      now: Date.parse('2026-09-02T09:00:00Z'),
    });
    const store = new InMemoryInvestigationStore();
    const access = new MemoryAccess(passwordHash);
    const build = (changes = {}) => {
      const api = createMrrDeclineApi(
        { ...dependencies, ...changes },
        access,
        store,
        'operations' in options ? options.operations : operations,
        options.model,
      );
      return options.sessions ? api : signedIn(api);
    };
    const recorder = await createRecorder(t, build());
    await run({ ...recorder, build, store, access });
    t.assert.fileSnapshot(
      recorder.exchanges(),
      fileURLToPath(new URL(`fixtures/behavior/${name}.json`, import.meta.url)),
    );
  });
}

function snapshotWithout(month) {
  const { snapshot } = dependencies;
  return {
    ...snapshot,
    rows: snapshot.rows.filter((row) => row.month !== month),
    coverage: snapshot.coverage.filter((item) => item.month !== month),
  };
}

const countries = {
  investigationId: 'countries',
  action: 'breakdown_mrr_by_country',
};
const churn = { investigationId: 'churn', action: 'get_customer_churn_rate' };

behavior('mrr-decline', {}, async ({ start, readAll, followUp }) => {
  const all = await start('all-customers');
  await readAll(all);
  await followUp(all, 'follow-up-context', {
    month: '2026-08-01',
    permittedCustomerIds: ['cust_acme'],
  });
  const scoped = await start('one-customer', {
    permittedCustomerIds: ['cust_acme'],
  });
  await readAll(scoped);
  await followUp(scoped, 'follow-up-context', {
    month: '2026-08-01',
    permittedCustomerIds: ['cust_acme'],
  });
  await readAll(await start('previous-month', { month: '2026-07-01' }));
});

behavior(
  'mrr-decline-blocked',
  {},
  async ({ start, readAll, followUp, build, use }) => {
    const missing = await start('no-data', { month: '2026-05-01' });
    await readAll(missing);
    await readAll(await start('no-comparison', { month: '2026-06-01' }));
    const { snapshot } = dependencies;
    use(
      build({
        snapshot: {
          ...snapshot,
          coverage: snapshot.coverage.map((item) =>
            item.month === '2026-08-01'
              ? { ...item, status: 'incomplete' }
              : item,
          ),
        },
      }),
    );
    await readAll(await start('partial-month'));
    await followUp(missing, 'country-follow-ups', countries);
    await followUp(missing, 'customer-churn-follow-ups', churn);
    await followUp(missing, 'customer-follow-ups', {
      investigationId: 'customers',
      country: 'DE',
    });
    await followUp(missing, 'cross-source-follow-ups', {
      investigationId: 'cross',
      question: CROSS_SOURCE,
    });
    await followUp(missing, 'follow-up-context', {
      month: '2026-05-01',
      permittedCustomerIds: ['cust_acme'],
    });
  },
);

behavior(
  'country-follow-up',
  {},
  async ({ start, readAll, followUp, build, use }) => {
    const parent = await start('parent');
    await readAll(await followUp(parent, 'country-follow-ups', countries));
    await followUp(parent, 'country-follow-ups', {
      investigationId: 'by-question',
      question: 'Break that down by country',
    });
    await followUp(parent, 'country-follow-ups', {
      investigationId: 'unsupported',
      question: 'Break that down by region',
    });
    await followUp(parent, 'country-follow-ups', countries);
    const scoped = await start('scoped', {
      permittedCustomerIds: ['cust_acme'],
    });
    await readAll(
      await followUp(scoped, 'country-follow-ups', {
        ...countries,
        investigationId: 'scoped-countries',
      }),
    );
    use(build({ snapshot: snapshotWithout('2026-07-01') }));
    await readAll(
      await followUp(parent, 'country-follow-ups', {
        ...countries,
        investigationId: 'blocked-countries',
      }),
    );
  },
);

behavior(
  'customer-follow-up',
  {},
  async ({ start, readAll, followUp, build, use }) => {
    const parent = await start('parent');
    const country = await followUp(parent, 'country-follow-ups', countries);
    const customers = (investigationId, selected) =>
      followUp(country, 'customer-follow-ups', {
        investigationId,
        country: selected,
      });
    await readAll(await customers('customers', 'DE'));
    await customers('customers', 'DE');
    await customers('unknown-country', 'ZZ');
    await followUp(parent, 'customer-follow-ups', {
      investigationId: 'wrong-parent',
      country: 'DE',
    });
    use(build({ snapshot: snapshotWithout('2026-07-01') }));
    await readAll(await customers('blocked-customers', 'DE'));
  },
);

behavior(
  'churn-follow-up',
  {},
  async ({ start, readAll, followUp, build, use }) => {
    const parent = await start('parent');
    const child = await followUp(parent, 'customer-churn-follow-ups', churn);
    await readAll(child);
    await followUp(parent, 'customer-churn-follow-ups', churn);
    await followUp(child, 'customer-churn-follow-ups', {
      ...churn,
      investigationId: 'wrong-parent',
    });
    use(build({ snapshot: snapshotWithout('2026-07-01') }));
    await readAll(
      await followUp(parent, 'customer-churn-follow-ups', {
        ...churn,
        investigationId: 'blocked-churn',
      }),
    );
  },
);

behavior('cross-source', {}, async ({ start, readAll, followUp }) => {
  const parent = await start('parent');
  const child = await followUp(parent, 'cross-source-follow-ups', {
    investigationId: 'cross',
    question: CROSS_SOURCE,
  });
  await readAll(child);
  await followUp(parent, 'cross-source-follow-ups', {
    investigationId: 'cross',
    question: CROSS_SOURCE,
  });
  await followUp(child, 'cross-source-follow-ups', {
    investigationId: 'wrong-parent',
    question: CROSS_SOURCE,
  });
  await followUp(parent, 'cross-source-follow-ups', {
    investigationId: 'pricing',
    question: 'What evidence supports a pricing-related explanation?',
  });
  const country = await followUp(parent, 'country-follow-ups', countries);
  const customers = await followUp(country, 'customer-follow-ups', {
    investigationId: 'customers',
    country: 'DE',
  });
  await readAll(
    await followUp(customers, 'cross-source-follow-ups', {
      investigationId: 'from-customers',
      question:
        'Did those accounts have support escalations or declining usage?',
    }),
  );
});

behavior(
  'cross-source-without-operations',
  { operations: undefined },
  async ({ start, readAnswer, followUp }) => {
    await readAnswer(
      await followUp(await start('parent'), 'cross-source-follow-ups', {
        investigationId: 'cross',
        question: CROSS_SOURCE,
      }),
    );
  },
);

const allTools = { tools: ['crm', 'support', 'usage'] };
for (const [name, plan, synthesis] of [
  [
    'cross-source-model',
    allTools,
    {
      hypotheses: [
        {
          kind: 'pricing',
          supportingEvidenceIds: ['ops_crm', 'cross_doc_0'],
          contradictoryEvidenceIds: ['ops_crm'],
        },
        {
          kind: 'support',
          supportingEvidenceIds: ['ops_support'],
          contradictoryEvidenceIds: [],
        },
        {
          kind: 'usage',
          supportingEvidenceIds: ['ops_usage'],
          contradictoryEvidenceIds: [],
        },
      ],
    },
  ],
  [
    'cross-source-model-rejected',
    allTools,
    {
      hypotheses: [
        {
          kind: 'pricing',
          supportingEvidenceIds: ['unknown'],
          contradictoryEvidenceIds: [],
        },
      ],
    },
  ],
  ['cross-source-model-plan-blocked', { tools: ['raw'] }, undefined],
])
  behavior(
    name,
    {
      model: {
        complete: async (phase) => (phase === 'plan' ? plan : synthesis),
      },
    },
    async ({ start, readAnswer, followUp }) => {
      await readAnswer(
        await followUp(await start('parent'), 'cross-source-follow-ups', {
          investigationId: 'cross',
          question: CROSS_SOURCE,
        }),
      );
    },
  );

behavior('questions', {}, async ({ send }) => {
  for (const question of [
    'Why did MRR fall in August 2026?',
    'Why did MRR fall last month?',
    'Why did MRR fall in August?',
    'Why did churn rise in August 2026?',
    '',
  ])
    await send('/investigations/resolve-question', { body: { question } });
});

behavior('invalid-requests', {}, async ({ send, start, followUp, store }) => {
  const path = '/investigations/mrr-decline';
  await start('parent');
  const parent = await start('scoped', { permittedCustomerIds: ['cust_acme'] });
  const token = parent.accessToken;
  await start('parent');
  await start('bad-month', { month: '2026-08-15' });
  await start('bad-field', { sql: 'SELECT 1' });
  await start('bad id');
  await start('no-scope', { permittedCustomerIds: [] });
  await send(path, { raw: '{' });
  await send(path, { raw: '{}', contentType: 'text/plain' });
  await send(path, { raw: JSON.stringify({ pad: 'x'.repeat(17_000) }) });
  await send(path);
  await send('/unknown');
  for (const route of ['', '/answer', '/evidence/unknown']) {
    await send(`/investigations/scoped${route}`);
    await send(`/investigations/scoped${route}`, { token: 'x'.repeat(43) });
    await send(`/investigations/unknown${route}`, { token });
  }
  await send('/investigations/scoped/evidence/unknown', { token });
  await send('/investigations/scoped/answer', { method: 'POST', token });
  await followUp(parent, 'follow-up-context', {
    month: '2026-08-01',
    permittedCustomerIds: ['cust_riviera'],
  });
  for (const [route, body] of [
    ['country-follow-ups', countries],
    ['customer-follow-ups', { investigationId: 'customers', country: 'DE' }],
    ['customer-churn-follow-ups', churn],
    [
      'cross-source-follow-ups',
      { investigationId: 'cross', question: CROSS_SOURCE },
    ],
  ]) {
    await send(`/investigations/scoped/${route}`, { body });
    await send(`/investigations/scoped/${route}`, {
      body,
      token: 'x'.repeat(43),
    });
    await send(`/investigations/scoped/${route}`, { token });
    await followUp(parent, route, { ...body, month: '2026-07-01' });
  }
  store.get = async () => {
    throw new Error('synthetic storage failure with internal detail');
  };
  await send('/investigations/scoped', { token });
});

behavior(
  'access',
  { sessions: true },
  async ({ send, start, readAll, readAnswer, followUp, access }) => {
    const login = (username, secret = password) =>
      send('/sessions', { body: { username, password: secret } });
    await login('alice', 'wrong-password');
    await login('unknown');
    await start('anonymous');
    await start('bad-session', {}, 'x'.repeat(43));
    const { sessionToken: alice } = await login('alice');
    const { sessionToken: bob } = await login('bob');
    await start('outside', { permittedCustomerIds: ['cust_riviera'] }, alice);

    const parent = await start('parent', {}, alice);
    const country = await followUp(
      parent,
      'country-follow-ups',
      countries,
      alice,
    );
    const workflows = [
      parent,
      country,
      await followUp(
        country,
        'customer-follow-ups',
        { investigationId: 'customers', country: 'DE' },
        alice,
      ),
      await followUp(parent, 'customer-churn-follow-ups', churn, alice),
      await followUp(
        parent,
        'cross-source-follow-ups',
        { investigationId: 'cross', question: CROSS_SOURCE },
        alice,
      ),
    ];
    const readAnswers = async (session) => {
      for (const workflow of workflows) await readAnswer(workflow, session);
    };
    await readAnswers(alice);
    await readAnswers(bob);
    await readAll(parent, bob);
    await followUp(
      parent,
      'country-follow-ups',
      { ...countries, investigationId: 'stolen' },
      bob,
    );
    await send('/investigations/parent', { session: alice });

    const user = access.users.get('alice');
    user.customerIds = [];
    await readAnswers(alice);
    await readAll(parent, alice);
    await followUp(
      parent,
      'country-follow-ups',
      { ...countries, investigationId: 'after-revocation' },
      alice,
    );
    await start('no-grants', {}, alice);
    user.customerIds = ['cust_acme'];
    user.active = false;
    await readAnswers(alice);
    await login('alice');
  },
);

behavior(
  'document-access',
  { sessions: true },
  async ({ send, start, readAll, followUp, access, build, use }) => {
    access.users.get('alice').role = 'admin';
    const { sessionToken: session } = await send('/sessions', {
      body: { username: 'alice', password },
    });
    const parent = await start(
      'parent',
      { permittedCustomerIds: ['cust_acme'] },
      session,
    );
    const cross = await followUp(
      parent,
      'cross-source-follow-ups',
      { investigationId: 'cross', question: CROSS_SOURCE },
      session,
    );
    // Reads no documents itself, so only its parent's documents protect it.
    const support = await followUp(
      parent,
      'cross-source-follow-ups',
      {
        investigationId: 'support',
        question:
          'Did those accounts have support escalations or declining usage?',
      },
      session,
    );
    access.users.get('alice').role = 'restricted';
    await readAll(parent, session);
    use(
      build({
        documents: dependencies.documents.map((document) =>
          document.documentId === 'august-sales-review'
            ? { ...document, access: { audience: 'admin' } }
            : document,
        ),
      }),
    );
    await readAll(parent, session);
    await readAll(cross, session);
    await readAll(support, session);
  },
);
