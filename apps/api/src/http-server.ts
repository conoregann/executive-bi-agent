import { randomUUID } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { Readable } from 'node:stream';

import type { MrrDeclineApi } from './index.js';
import { routeTemplate } from './features/mrr/routes.js';
import { describeError, withRequestLog, type Log } from './log.js';

const READINESS_TIMEOUT_MS = 3_000;

export interface ServerOptions {
  /** Receives one entry per request, plus one per failure inside it. */
  log?: Log;
  /** Named checks that must all succeed before the server reports ready. */
  readiness?: Record<string, () => Promise<unknown>>;
}

export function createMrrDeclineServer(
  api: Pick<MrrDeclineApi, 'fetch'>,
  { log = () => {}, readiness = {} }: ServerOptions = {},
): Server {
  return createServer((request, response) => {
    const requestId = randomUUID();
    const requestLog: Log = (entry) => log({ ...entry, requestId });
    const started = performance.now();
    let route = 'unmatched';
    response.setHeader('x-request-id', requestId);
    response.on('close', () => {
      const completed = response.writableFinished;
      if (
        completed &&
        route.startsWith('/health/') &&
        response.statusCode < 400
      )
        return;
      requestLog({
        event: completed ? 'request' : 'request_aborted',
        method: request.method,
        route,
        ...(completed ? { status: response.statusCode } : {}),
        durationMs: Math.round((performance.now() - started) * 10) / 10,
      });
    });
    void withRequestLog(requestLog, async () => {
      let apiRequest: Request;
      try {
        apiRequest = toApiRequest(request);
      } catch {
        return sendJson(response, 400, {
          status: 'invalid_request',
          error: 'Malformed HTTP request.',
        });
      }
      const { pathname } = new URL(apiRequest.url);
      if (request.method === 'GET' && pathname === '/health/live') {
        route = pathname;
        return sendJson(response, 200, { status: 'ok' });
      }
      if (request.method === 'GET' && pathname === '/health/ready') {
        route = pathname;
        const ready = await isReady(readiness, requestLog);
        return sendJson(response, ready ? 200 : 503, {
          status: ready ? 'ok' : 'unavailable',
        });
      }
      route = routeTemplate(pathname) ?? route;
      try {
        const apiResponse = await api.fetch(apiRequest);
        // Read the body first: a failure here must still be able to send 503.
        const body = Buffer.from(await apiResponse.arrayBuffer());
        response.writeHead(apiResponse.status, {
          ...Object.fromEntries(apiResponse.headers),
          'cache-control': 'no-store',
        });
        response.end(body);
      } catch (error) {
        requestLog({ event: 'request_failed', error: describeError(error) });
        sendJson(response, 503, {
          status: 'unavailable',
          error: 'Investigation service unavailable.',
        });
      }
    });
  });
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: Record<string, string>,
): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

async function isReady(
  checks: Record<string, () => Promise<unknown>>,
  log: Log,
): Promise<boolean> {
  const results = await Promise.all(
    Object.entries(checks).map(async ([dependency, check]) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          check(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error('Readiness check timed out.')),
              READINESS_TIMEOUT_MS,
            );
          }),
        ]);
        return true;
      } catch (error) {
        log({
          event: 'dependency_unavailable',
          dependency,
          error: describeError(error),
        });
        return false;
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return results.every(Boolean);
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
