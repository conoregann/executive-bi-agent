import { once } from 'node:events';
import { createMrrDeclineServer } from '../../dist/index.js';

/**
 * Sends requests to a real HTTP server and records each complete exchange.
 * `use` swaps the API behind the server to model a restart or changed source.
 */
export async function createRecorder(t, initialApi) {
  let api = initialApi;
  const exchanges = [];
  const server = createMrrDeclineServer({
    fetch: (request) => api.fetch(request),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = `http://127.0.0.1:${server.address().port}/v1`;

  async function send(
    path,
    {
      body,
      raw,
      session,
      method = body === undefined && raw === undefined ? 'GET' : 'POST',
      contentType = method === 'POST' ? 'application/json' : undefined,
    } = {},
  ) {
    const headers = {
      ...(contentType ? { 'content-type': contentType } : {}),
      ...(session ? { 'x-session-token': session } : {}),
    };
    const response = await fetch(base + path, {
      method,
      headers,
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const json = await response.json();
    exchanges.push({
      request: {
        method,
        path,
        headers,
        ...(raw === undefined ? { body } : { rawBody: abbreviate(raw) }),
      },
      response: {
        status: response.status,
        contentType: response.headers.get('content-type'),
        cacheControl: response.headers.get('cache-control'),
        body: json,
      },
    });
    return json;
  }

  return {
    send,
    use(next) {
      api = next;
    },
    start: (investigationId, options = {}, session) =>
      send('/investigations', {
        body: { investigationId, month: '2026-08-01', ...options },
        session,
      }),
    followUp: (parent, kind, body, session) =>
      send(`/investigations/${parent.record.investigationId}/follow-ups`, {
        body: { kind, ...body },
        session,
      }),
    readAnswer: ({ record }, session) =>
      send(`/investigations/${record.investigationId}/answer`, { session }),
    /** Reads the record, the answer, and every evidence item. */
    async readAll({ record }, session) {
      const path = `/investigations/${record.investigationId}`;
      await send(path, { session });
      await send(`${path}/answer`, { session });
      for (const id of record.evidenceIds)
        await send(`${path}/evidence/${id}`, { session });
    },
    exchanges: () => withoutRandomValues(exchanges),
  };
}

const abbreviate = (raw) =>
  raw.length > 200 ? `<${raw.length} characters>` : raw;

/**
 * Numbers random tokens and query IDs by first appearance, so a fixture still
 * shows which values are equal and which differ.
 */
function withoutRandomValues(exchanges) {
  const names = new Map();
  const name = (kind) => (value) => {
    if (!names.has(value)) names.set(value, `<${kind} ${names.size + 1}>`);
    return names.get(value);
  };
  return JSON.parse(
    JSON.stringify(exchanges)
      .replace(/(?<![\w-])[\w-]{43}(?![\w-])/gu, name('token'))
      .replace(/synthetic_ops_query_[0-9a-f]{32}/gu, name('query')),
  );
}
