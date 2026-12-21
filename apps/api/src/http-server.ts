import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { Readable } from 'node:stream';

import type { MrrDeclineApi } from './index.js';

export function createMrrDeclineServer(api: MrrDeclineApi): Server {
  return createServer((request, response) => {
    void respond(api, request, response);
  });
}

async function respond(
  api: MrrDeclineApi,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  let apiRequest: Request;
  try {
    apiRequest = toApiRequest(request);
  } catch {
    response.writeHead(400, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        status: 'invalid_request',
        error: 'Malformed HTTP request.',
      }),
    );
    return;
  }
  try {
    const apiResponse = await api.fetch(apiRequest);
    // Read the body first: a failure here must still be able to send 503.
    const body = Buffer.from(await apiResponse.arrayBuffer());
    response.writeHead(apiResponse.status, {
      ...Object.fromEntries(apiResponse.headers),
      'cache-control': 'no-store',
    });
    response.end(body);
  } catch {
    response.writeHead(503, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        status: 'unavailable',
        error: 'Investigation service unavailable.',
      }),
    );
  }
}

/** Throws when the URL, host, method, or headers cannot form a valid request. */
function toApiRequest(request: IncomingMessage): Request {
  const requestUrl = new URL(
    request.url ?? '/',
    `http://${request.headers.host ?? 'localhost'}`,
  );
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else if (value !== undefined) {
      headers.set(name, value);
    }
  }
  const body =
    request.method === 'POST'
      ? (Readable.toWeb(request) as unknown as BodyInit)
      : undefined;
  return new Request(requestUrl, {
    method: request.method,
    headers,
    ...(body === undefined ? {} : { body, duplex: 'half' }),
  });
}
