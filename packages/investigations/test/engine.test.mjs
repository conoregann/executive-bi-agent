import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryInvestigationStore } from '../dist/index.js';
import { InvestigationEngine } from '../dist/engine.js';

// A synthetic workflow, so these cases cover the engine and no real metric.
const items = ['previous', 'current', 'calculation'].map((evidenceId) => ({
  evidenceId,
  integrity: 'valid',
}));
const parent = {
  record: {
    investigationId: 'parent',
    kind: 'mrr_decline',
    status: 'completed',
    month: '2026-08-01',
    permittedCustomerIds: ['cust_synthetic'],
  },
  evidence: [],
};
const input = { investigationId: 'child' };

function setup(changes = {}, result = {}) {
  const store = new InMemoryInvestigationStore();
  const failures = [];
  const calls = [];
  const engine = new InvestigationEngine({}, store, (step, error) =>
    failures.push([step, error.message]),
  );
  const definition = {
    kind: 'synthetic_follow_up',
    acceptsParent: () => true,
    request: {
      safeParse: (value) =>
        value.investigationId && Object.keys(value).length === 1
          ? { success: true, data: value }
          : { success: false, error: { message: 'Invalid request.' } },
    },
    record: { parse: (value) => structuredClone(value) },
    steps: ['synthetic_step'],
    maximumToolCalls: 1,
    tool: 'synthetic_tool',
    async run(_tools, source) {
      calls.push({ source, reserved: await store.get('child') });
      return {
        status: 'ok',
        value: {},
        evidence: items,
        warnings: ['note'],
        ...result,
      };
    },
    answer: () => ({ status: 'ok' }),
    blockedWarning: 'synthetic_evidence_unavailable',
    ...changes,
  };
  return {
    store,
    failures,
    calls,
    start: (body = input, from = parent) =>
      engine.followUp(definition, from, body),
  };
}

test('reserves the plan before running, then stores an immutable completed record', async () => {
  const { store, calls, start } = setup();
  const result = await start();
  const plan = {
    investigationId: 'child',
    steps: ['synthetic_step'],
    maximumToolCalls: 1,
  };
  assert.equal(calls.length, 1);
  assert.equal(calls[0].source, parent);
  assert.deepEqual(calls[0].reserved.plan, plan);
  assert.equal(calls[0].reserved.record, undefined);
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.record, {
    investigationId: 'child',
    parentInvestigationId: 'parent',
    kind: 'synthetic_follow_up',
    month: '2026-08-01',
    permittedCustomerIds: ['cust_synthetic'],
    plan,
    status: 'completed',
    evidenceIds: ['previous', 'current', 'calculation'],
    evidenceRoles: {
      previous: 'previous',
      current: 'current',
      calculation: 'calculation',
    },
    warnings: ['note'],
  });
  const stored = await store.get('child');
  assert.deepEqual(stored.record, result.record);
  assert.deepEqual(stored.evidence, items);
  assert.notEqual(stored.accessTokenHash, result.accessToken);
  for (const change of [
    () => (result.record.status = 'blocked'),
    () => result.record.permittedCustomerIds.push('cust_other'),
    () => (result.record.evidenceRoles.current = 'previous'),
    () => result.record.plan.steps.push('other'),
  ])
    assert.throws(change, TypeError);
});

test('an invalid parent or request reserves nothing and runs nothing', async () => {
  for (const [changes, body, from, status] of [
    [{ acceptsParent: () => false }, input, parent, 'invalid_parent'],
    [
      {},
      input,
      { ...parent, record: { ...parent.record, status: 'blocked' } },
      'invalid_parent',
    ],
    [{}, { ...input, month: '2026-07-01' }, parent, 'invalid_request'],
    ...['unsupported', 'invalid_request'].map((status) => [
      {
        rejects: (request, source) =>
          request.investigationId === 'child' && source === parent
            ? { status, error: 'Not available.' }
            : undefined,
      },
      input,
      parent,
      status,
    ]),
  ]) {
    const { store, calls, start } = setup(changes);
    assert.equal((await start(body, from)).status, status);
    assert.equal(calls.length, 0);
    assert.equal(await store.get('child'), undefined);
  }
});

test('a used investigation ID conflicts without running or changing the first', async () => {
  const { store, calls, start } = setup();
  await start();
  const first = await store.get('child');
  assert.deepEqual(await start(), { status: 'conflict' });
  assert.equal(calls.length, 1);
  assert.deepEqual(await store.get('child'), first);
});

test('unusable or unreconciled results are stored as blocked, without roles', async () => {
  for (const [changes, result] of [
    [{}, { status: 'data_unavailable' }],
    [{}, { value: undefined }],
    [{}, { evidence: [{ ...items[0], integrity: 'invalid' }] }],
    [{ answer: () => ({ status: 'answer_unavailable' }) }, {}],
  ]) {
    const { store, start } = setup(changes, result);
    const { status, record } = await start();
    assert.equal(status, 'blocked');
    assert.equal(record.status, 'blocked');
    assert.equal('evidenceRoles' in record, false);
    assert.deepEqual(record.warnings, [
      'note',
      'synthetic_evidence_unavailable',
    ]);
    assert.deepEqual((await store.get('child')).record, record);
  }
});

test('a failing step is reported and stored as blocked', async () => {
  const { store, failures, start } = setup({
    run: () => Promise.reject(new Error('synthetic failure')),
  });
  const { status, record } = await start();
  assert.equal(status, 'blocked');
  assert.deepEqual(failures, [['synthetic_tool', 'synthetic failure']]);
  assert.deepEqual(record.warnings, [
    'tool_execution_failed',
    'synthetic_evidence_unavailable',
  ]);
  assert.deepEqual((await store.get('child')).evidence, []);
});

test('the answer reads parent evidence that is never stored with the child', async () => {
  const total = { evidenceId: 'previous', integrity: 'valid' };
  const source = { ...parent, evidence: [total] };
  const read = [];
  const { store, start } = setup({
    answer: (_record, evidence, from) => {
      read.push([evidence, from]);
      return { status: 'ok' };
    },
  });
  const { record } = await start(input, source);
  assert.deepEqual(read, [[items, source]]);
  assert.equal(read[0][1], source);
  assert.equal(record.parentInvestigationId, 'parent');
  // The parent may use the same evidence ID; the child keeps only its own.
  assert.deepEqual(record.evidenceIds, ['previous', 'current', 'calculation']);
  assert.deepEqual((await store.get('child')).evidence, items);
});

test('a follow-up is reserved for the owner of its parent', async () => {
  const { store, calls, start } = setup();
  await start(input, { ...parent, ownerId: 'alice' });
  assert.equal(calls[0].reserved.ownerId, 'alice');
  assert.equal((await store.get('child')).ownerId, 'alice');
});

test('fields taken from the request are stored on completed and blocked records', async () => {
  const fields = ({ investigationId }) => ({
    topic: `about ${investigationId}`,
  });
  for (const [result, status] of [
    [{}, 'completed'],
    [{ status: 'data_unavailable' }, 'blocked'],
  ]) {
    const { record } = await setup({ fields }, result).start();
    assert.equal(record.status, status);
    assert.equal(record.topic, 'about child');
  }
});

const request = {
  investigationId: 'first',
  month: '2026-08-01',
  permittedCustomerIds: ['cust_synthetic'],
};

function setupStart(run) {
  const store = new InMemoryInvestigationStore();
  const failures = [];
  const tools = { synthetic: true };
  const engine = new InvestigationEngine(tools, store, (step, error) =>
    failures.push([step, error.message]),
  );
  const definition = {
    kind: 'synthetic_investigation',
    request: {
      safeParse: (value) =>
        value.month
          ? { success: true, data: value }
          : { success: false, error: { message: 'Invalid request.' } },
    },
    record: { parse: (value) => structuredClone(value) },
    steps: ['first_step', 'second_step'],
    maximumToolCalls: 2,
    run,
  };
  return {
    store,
    failures,
    tools,
    start: (body = request) => engine.start(definition, body, 'viewer'),
  };
}

test('a first investigation reserves its plan, then stores what its run returns', async () => {
  const seen = [];
  const { store, tools, start } = setupStart(async (context, input, viewer) => {
    seen.push([context.tools, input, viewer, await store.get('first')]);
    return {
      status: 'completed',
      evidence: items,
      roles: { total: 'current' },
      fields: { topic: 'synthetic' },
      warnings: ['note'],
    };
  });
  const result = await start();
  const plan = {
    investigationId: 'first',
    steps: ['first_step', 'second_step'],
    maximumToolCalls: 2,
  };
  const [[seenTools, input, viewer, reserved]] = seen;
  assert.equal(seenTools, tools);
  assert.deepEqual(input, request);
  assert.equal(viewer, 'viewer');
  assert.deepEqual(reserved.plan, plan);
  assert.equal(reserved.record, undefined);
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.record, {
    ...request,
    kind: 'synthetic_investigation',
    plan,
    topic: 'synthetic',
    status: 'completed',
    evidenceIds: ['previous', 'current', 'calculation'],
    evidenceRoles: { total: 'current' },
    warnings: ['note'],
  });
  const stored = await store.get('first');
  assert.deepEqual(stored.record, result.record);
  assert.deepEqual(stored.evidence, items);
  assert.throws(() => result.record.warnings.push('other'), TypeError);

  assert.deepEqual(await start(), { status: 'conflict' });
  assert.equal(seen.length, 1);
});

test('an invalid first request reserves nothing and runs nothing', async () => {
  const { store, start } = setupStart(() => assert.fail('must not run'));
  assert.deepEqual(await start({ investigationId: 'first' }), {
    status: 'invalid_request',
    error: 'Invalid request.',
  });
  assert.equal(await store.get('first'), undefined);
});

test('a first investigation can stop at a failing step and is stored as blocked', async () => {
  const { store, failures, start } = setupStart(async ({ runStep }) => {
    const step = await runStep(
      'first_step',
      () => Promise.reject(new Error('synthetic failure')),
      'synthetic_warning',
    );
    return {
      status: 'blocked',
      evidence: step.evidence,
      warnings: step.warnings,
      error: 'Synthetic reason.',
    };
  });
  const result = await start();
  assert.equal(result.status, 'blocked');
  assert.equal(result.error, 'Synthetic reason.');
  assert.deepEqual(result.record.warnings, ['synthetic_warning']);
  assert.equal('evidenceRoles' in result.record, false);
  assert.deepEqual(failures, [['first_step', 'synthetic failure']]);
  assert.deepEqual((await store.get('first')).record, result.record);
});

function setupPlanned(changes = {}) {
  const store = new InMemoryInvestigationStore();
  const order = [];
  const engine = new InvestigationEngine({}, store);
  const definition = {
    kind: 'synthetic_planned',
    acceptsParent: () => true,
    request: {
      safeParse: (value) =>
        Object.keys(value).length === 1
          ? { success: true, data: value }
          : { success: false, error: { message: 'Invalid request.' } },
    },
    record: { parse: (value) => structuredClone(value) },
    async prepare({ runStep }, source, body) {
      assert.equal(source, parent);
      assert.deepEqual(body, input);
      order.push(['prepare', await store.get('child')]);
      const { value: steps } = await runStep('choose', async () => ({
        status: 'ok',
        value: ['chosen_step'],
        evidence: [],
        warnings: [],
      }));
      return {
        plan: { steps, maximumToolCalls: 1 },
        async run() {
          order.push(['run', (await store.get('child')).plan]);
          return {
            status: 'completed',
            evidence: items,
            fields: { topic: 'synthetic' },
            warnings: ['note'],
          };
        },
      };
    },
    ...changes,
  };
  return {
    store,
    order,
    start: (body = input, from = parent) =>
      engine.plannedFollowUp(definition, from, body),
  };
}

test('a planned follow-up chooses its steps, reserves them, then runs', async () => {
  const { store, order, start } = setupPlanned();
  const result = await start();
  const plan = {
    investigationId: 'child',
    steps: ['chosen_step'],
    maximumToolCalls: 1,
  };
  assert.deepEqual(order, [
    ['prepare', undefined],
    ['run', plan],
  ]);
  assert.deepEqual(result.record, {
    investigationId: 'child',
    parentInvestigationId: 'parent',
    kind: 'synthetic_planned',
    month: '2026-08-01',
    permittedCustomerIds: ['cust_synthetic'],
    plan,
    topic: 'synthetic',
    status: 'completed',
    evidenceIds: ['previous', 'current', 'calculation'],
    warnings: ['note'],
  });
  assert.deepEqual((await store.get('child')).record, result.record);

  assert.deepEqual(await start(), { status: 'conflict' });
  assert.deepEqual(
    order.map(([stage]) => stage),
    ['prepare', 'run', 'prepare'],
  );
});

test('a planned follow-up rejects an invalid parent or request before planning', async () => {
  for (const [changes, body, status] of [
    [{ acceptsParent: () => false }, input, 'invalid_parent'],
    [{}, { ...input, extra: true }, 'invalid_request'],
  ]) {
    const { store, order, start } = setupPlanned(changes);
    assert.equal((await start(body)).status, status);
    assert.deepEqual(order, []);
    assert.equal(await store.get('child'), undefined);
  }
});
