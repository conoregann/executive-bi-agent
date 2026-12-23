import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InMemoryInvestigationStore,
  synthesizeChurnFollowUpAnswer,
  synthesizeCountryFollowUpAnswer,
  synthesizeCustomerFollowUpAnswer,
  synthesizeMrrDeclineAnswer,
} from '@executive-bi/investigations';
import { storedInvestigationRecordSchema } from '@executive-bi/schemas';
import { createSyntheticMrrDeclineApi } from '../dist/index.js';
import { MemoryAccess, signedIn } from './helpers/memory-access.mjs';

const readers = {
  parent: synthesizeMrrDeclineAnswer,
  churn: synthesizeChurnFollowUpAnswer,
  country: synthesizeCountryFollowUpAnswer,
  accounts: synthesizeCustomerFollowUpAnswer,
};

/** An investigation with the parents its record links to. */
async function source(store, id) {
  const { record, evidence } = await store.get(id);
  const parentId = record.parentInvestigationId;
  return {
    record,
    evidence,
    parent: parentId && (await source(store, parentId)),
  };
}

async function investigations({ restart = false } = {}) {
  const store = new InMemoryInvestigationStore();
  let api = signedIn(
    await createSyntheticMrrDeclineApi(new MemoryAccess(), store),
  );
  const start = async (path, body) => {
    const response = await api.fetch(
      new Request(`http://api.test/v1/investigations${path && `/${path}`}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      }),
    );
    assert.equal(response.status, 201);
    if (restart)
      api = signedIn(
        await createSyntheticMrrDeclineApi(new MemoryAccess(), store),
      );
  };
  await start('', {
    investigationId: 'parent',
    month: '2026-08-01',
  });
  await start('parent/follow-ups', {
    kind: 'customer_churn_follow_up',
    investigationId: 'churn',
  });
  await start('parent/follow-ups', {
    kind: 'mrr_country_follow_up',
    investigationId: 'country',
  });
  await start('country/follow-ups', {
    kind: 'mrr_customer_follow_up',
    investigationId: 'accounts',
    country: 'DE',
  });
  return store;
}

test('synthetic answers cite the evidence stored for each role', async () => {
  const store = await investigations();
  const { record, evidence } = await store.get('parent');
  const { answer } = synthesizeMrrDeclineAnswer(record, evidence);
  const roles = record.evidenceRoles;
  assert.deepEqual(answer.answer.evidenceIds, [
    roles.currentMrr,
    roles.previousMrr,
    roles.change,
    roles.movement,
  ]);
  assert.equal(answer.waterfall.sourceEvidenceId, roles.movement);
  assert.equal(answer.chart.sourceEvidenceId, roles.planBreakdown);
  for (const driver of answer.drivers)
    assert.deepEqual(driver.evidenceIds, [roles.customerMovement]);
  assert.deepEqual(
    answer.context.map((claim) => claim.evidenceIds),
    roles.documents.map((id) => [id]),
  );
  for (const id of ['churn', 'country', 'accounts']) {
    const stored = await source(store, id);
    const { previous, current, calculation } = stored.record.evidenceRoles;
    assert.deepEqual(
      readers[id](stored.record, stored.evidence, stored.parent).answer
        .sourceEvidenceIds,
      [previous, current, calculation],
      id,
    );
  }
});

test('synthetic citations do not depend on the order evidence is stored in', async () => {
  const store = await investigations();
  for (const [id, read] of Object.entries(readers)) {
    const { record, evidence, parent } = await source(store, id);
    const cited = ({ answer }) =>
      answer.answer?.evidenceIds ?? answer.sourceEvidenceIds;
    const original = read(record, evidence, parent);
    const reversed = read(record, evidence.toReversed(), parent);
    assert.equal(reversed.status, 'ok', id);
    assert.deepEqual(cited(reversed), cited(original), id);
  }
});

test('synthetic answers are unavailable when a stored role is missing or wrong', async () => {
  const store = await investigations();
  for (const [id, read] of Object.entries(readers)) {
    const { record, evidence, parent } = await source(store, id);
    const { evidenceRoles, ...withoutRoles } = record;
    // Records saved before roles existed stay readable but give no answer.
    assert.equal(
      storedInvestigationRecordSchema.safeParse(withoutRoles).success,
      true,
    );
    assert.equal(
      read(withoutRoles, evidence, parent).status,
      'answer_unavailable',
      id,
    );
    for (const [role, value] of Object.entries(evidenceRoles)) {
      if (['planBreakdown', 'trend', 'documents'].includes(role)) continue;
      const other = evidence.find((item) => item.evidenceId !== value);
      for (const replacement of ['missing', other.evidenceId])
        assert.equal(
          read(
            {
              ...record,
              evidenceRoles: { ...evidenceRoles, [role]: replacement },
            },
            evidence,
            parent,
          ).status,
          'answer_unavailable',
          `${id} ${role}`,
        );
    }
  }
});

test('synthetic optional roles drop only the chart or context they support', async () => {
  const store = await investigations();
  const { record, evidence } = await store.get('parent');
  const evidenceRoles = { ...record.evidenceRoles };
  delete evidenceRoles.planBreakdown;
  evidenceRoles.documents = [evidenceRoles.currentMrr];
  const { status, answer } = synthesizeMrrDeclineAnswer(
    { ...record, evidenceRoles },
    evidence,
  );
  assert.equal(status, 'ok');
  assert.equal(answer.chart, undefined);
  assert.deepEqual(answer.context, []);
});

test('synthetic follow-ups store a link to their parent and no copy of its evidence', async () => {
  const store = await investigations();
  for (const id of ['churn', 'country', 'accounts']) {
    const { record, evidence, parent } = await source(store, id);
    assert.equal(record.parentInvestigationId, parent.record.investigationId);
    assert.deepEqual(
      Object.values(record.evidenceRoles).toSorted(),
      record.evidenceIds.toSorted(),
      id,
    );
    assert.equal(evidence.length, 3, id);
  }
  const country = await source(store, 'country');
  const { previousMrr, currentMrr } = country.parent.record.evidenceRoles;
  assert.deepEqual(
    synthesizeCountryFollowUpAnswer(
      country.record,
      country.evidence,
      country.parent,
    ).answer.parentEvidence.map((item) => item.evidenceId),
    [previousMrr, currentMrr],
  );
  const accounts = await source(store, 'accounts');
  assert.deepEqual(
    synthesizeCustomerFollowUpAnswer(
      accounts.record,
      accounts.evidence,
      accounts.parent,
    ).answer.parentEvidence,
    country.evidence,
  );
  // Every ancestor is needed, not only the direct parent.
  assert.equal(
    synthesizeCustomerFollowUpAnswer(accounts.record, accounts.evidence, {
      ...accounts.parent,
      parent: undefined,
    }).status,
    'answer_unavailable',
  );
});

test('synthetic follow-ups after a restart keep answers when evidence IDs repeat', async () => {
  const store = await investigations({ restart: true });
  const accounts = await source(store, 'accounts');
  assert.ok(
    accounts.record.evidenceIds.some((id) =>
      accounts.parent.record.evidenceIds.includes(id),
    ),
  );
  const { status, answer } = synthesizeCustomerFollowUpAnswer(
    accounts.record,
    accounts.evidence,
    accounts.parent,
  );
  assert.equal(status, 'ok');
  assert.deepEqual(answer.evidence, accounts.evidence);
  assert.deepEqual(answer.parentEvidence, accounts.parent.evidence);
});

test('synthetic answers name customers beside their IDs', async () => {
  const store = await investigations();
  const parent = await source(store, 'parent');
  assert.match(
    synthesizeMrrDeclineAnswer(parent.record, parent.evidence).answer.drivers[0]
      .text,
    /^Acme Industrial \(cust_acme\) left: −€2,400\.$/u,
  );
  const accounts = await source(store, 'accounts');
  const { answer } = readers.accounts(
    accounts.record,
    accounts.evidence,
    accounts.parent,
  );
  const [loss] = answer.contributions.largestLosses;
  assert.equal(loss.customerId, 'cust_acme');
  assert.equal(loss.customerName, 'Acme Industrial');
});

test('synthetic answers saved before names were kept show IDs', async () => {
  const store = await investigations();
  const withoutNames = (evidence) =>
    JSON.parse(
      JSON.stringify(evidence, (key, value) =>
        key === 'customerName' ? undefined : value,
      ),
    );
  const parent = await source(store, 'parent');
  assert.match(
    synthesizeMrrDeclineAnswer(parent.record, withoutNames(parent.evidence))
      .answer.drivers[0].text,
    /^cust_acme left: /u,
  );
  const accounts = await source(store, 'accounts');
  const read = (evidence) =>
    readers.accounts(accounts.record, evidence, accounts.parent).status;
  assert.equal(read(withoutNames(accounts.evidence)), 'ok');

  // A name changed in only one item no longer matches the others.
  const changed = structuredClone(accounts.evidence);
  changed[0].content.rows[0].customerName = 'Someone Else';
  assert.equal(read(changed), 'answer_unavailable');
});

test('a scoped synthetic investigation holds no other customer names', async () => {
  const store = new InMemoryInvestigationStore();
  const api = signedIn(
    await createSyntheticMrrDeclineApi(new MemoryAccess(), store),
  );
  const post = (path, body) =>
    api.fetch(
      new Request(`http://api.test/v1/investigations${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  await post('', {
    investigationId: 'scoped',
    month: '2026-08-01',
    permittedCustomerIds: ['cust_acme'],
  });
  await post('/scoped/follow-ups', {
    kind: 'mrr_country_follow_up',
    investigationId: 'scoped-country',
  });
  await post('/scoped-country/follow-ups', {
    kind: 'mrr_customer_follow_up',
    investigationId: 'scoped-accounts',
    country: 'DE',
  });
  for (const id of ['scoped', 'scoped-accounts']) {
    const { evidence } = await store.get(id);
    const names = JSON.stringify(evidence).match(
      /(?<="customerName":")[^"]+/gu,
    );
    assert.deepEqual([...new Set(names)], ['Acme Industrial'], id);
  }
});

test('synthetic answers refuse a change that does not match its totals', async () => {
  const store = await investigations();
  const { record, evidence } = await source(store, 'parent');
  for (const mutate of [
    (byId) => {
      byId.get(record.evidenceRoles.change).content.absoluteChangeEurCents = -1;
    },
    (byId) => {
      byId.get(
        record.evidenceRoles.customerMovement,
      ).content.rows[0].currentMrrEurCents = 1;
    },
  ]) {
    const changed = structuredClone(evidence);
    mutate(new Map(changed.map((item) => [item.evidenceId, item])));
    assert.equal(
      synthesizeMrrDeclineAnswer(record, changed).status,
      'answer_unavailable',
    );
  }
});

test('a synthetic trend must end in the totals the answer states', async () => {
  const store = await investigations();
  const { record, evidence } = await source(store, 'parent');
  const { answer } = synthesizeMrrDeclineAnswer(record, evidence);
  assert.deepEqual(answer.trend, {
    sourceEvidenceId: record.evidenceRoles.trend,
    data: [
      { month: '2026-06-01', mrrEurCents: 480_000 },
      { month: '2026-07-01', mrrEurCents: 420_000 },
      { month: '2026-08-01', mrrEurCents: 250_000 },
    ],
  });
  const changed = structuredClone(evidence);
  changed
    .find((item) => item.evidenceId === record.evidenceRoles.trend)
    .content.months.at(-1).mrrEurCents = 1;
  const result = synthesizeMrrDeclineAnswer(record, changed);
  assert.equal(result.status, 'ok');
  assert.equal(result.answer.trend, undefined);

  // An investigation saved before the trend existed still has its answer.
  const old = structuredClone(record);
  const trendId = old.evidenceRoles.trend;
  delete old.evidenceRoles.trend;
  old.plan.steps.splice(4, 1);
  old.plan.maximumToolCalls = 5;
  old.evidenceIds = old.evidenceIds.filter((id) => id !== trendId);
  const before = synthesizeMrrDeclineAnswer(
    old,
    evidence.filter((item) => item.evidenceId !== trendId),
  );
  assert.equal(before.status, 'ok');
  assert.equal(before.answer.answer.text, answer.answer.text);
});
