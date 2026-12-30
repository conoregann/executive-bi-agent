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
import { clientAddress, RequestLimits } from './limits.js';
import { describeError, withRequestLog, type Log } from './log.js';
import type { WebFile } from './web-files.js';

const READINESS_TIMEOUT_MS = 3_000;
/** The page loads only its own files, and no site may frame it. */
const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

export interface ServerOptions {
  /** Receives one entry per request, plus one per failure inside it. */
  log?: Log;
  /** Named checks that must all succeed before the server reports ready. */
  readiness?: Record<string, () => Promise<unknown>>;
  /** The built web app by URL path, when this server also serves the page. */
  webFiles?: ReadonlyMap<string, WebFile>;
  /** Tells browsers to use only HTTPS from now on. The host must provide it. */
  httpsOnly?: boolean;
  /** Limits requests per address, found behind this many proxies of the host. */
  limitBehindProxies?: number;
}

export function createMrrDeclineServer(
  api: Pick<MrrDeclineApi, 'fetch'>,
  {
    log = () => {},
    readiness = {},
    webFiles,
    httpsOnly = false,
    limitBehindProxies,
  }: ServerOptions = {},
): Server {
  const limits =
    limitBehindProxies === undefined ? undefined : new RequestLimits();
  return createServer((request, response) => {
    const requestId = randomUUID();
    const requestLog: Log = (entry) => log({ ...entry, requestId });
    const started = performance.now();
    let route = 'unmatched';
    response.setHeader('x-request-id', requestId);
    for (const [name, value] of Object.entries(SECURITY_HEADERS))
      response.setHeader(name, value);
    if (httpsOnly)
      response.setHeader('strict-transport-security', 'max-age=31536000');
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
      const file = webFiles?.get(pathname);
      if (file && (request.method === 'GET' || request.method === 'HEAD')) {
        route = 'web';
        return sendFile(request, response, file);
      }
      route = routeTemplate(pathname) ?? route;
      const waitSeconds = limits?.begin(
        clientAddress(request, limitBehindProxies ?? 0),
        apiRequest.method,
        route,
      );
      if (waitSeconds !== undefined) {
        response.setHeader('retry-after', String(waitSeconds));
        return sendJson(response, 429, {
          status: 'too_many_requests',
          error: 'Too many requests. Try again later.',
        });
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

function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  { headers, body, gzipped }: WebFile,
): void {
  const zip =
    gzipped !== undefined &&
    /\bgzip\b/u.test(String(request.headers['accept-encoding'] ?? ''));
  const content = zip ? gzipped : body;
  response.writeHead(200, {
    ...headers,
    vary: 'accept-encoding',
    ...(zip ? { 'content-encoding': 'gzip' } : {}),
    'content-length': content.length,
  });
  response.end(request.method === 'HEAD' ? undefined : content);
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
