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
  const start = async (path, body, token) => {
    const response = await api.fetch(
      new Request(`http://api.test/v1/investigations/${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
    assert.equal(response.status, 201);
    if (restart)
      api = signedIn(
        await createSyntheticMrrDeclineApi(new MemoryAccess(), store),
      );
    return (await response.json()).accessToken;
  };
  const parent = await start('mrr-decline', {
    investigationId: 'parent',
    month: '2026-08-01',
  });
  await start(
    'parent/customer-churn-follow-ups',
    { investigationId: 'churn', action: 'get_customer_churn_rate' },
    parent,
  );
  const country = await start(
    'parent/country-follow-ups',
    { investigationId: 'country', action: 'breakdown_mrr_by_country' },
    parent,
  );
  await start(
    'country/customer-follow-ups',
    { investigationId: 'accounts', country: 'DE' },
    country,
  );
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
      if (role === 'planBreakdown' || role === 'documents') continue;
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
