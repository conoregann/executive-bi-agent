import { readdir, readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
};

export interface WebFile {
  headers: Record<string, string>;
  body: Buffer;
  /** Absent for formats that are already compressed. */
  gzipped?: Buffer;
}

/**
 * Reads the built web app once, by URL path. A request can only name a file in this
 * list, so no path reaches the disk.
 */
export async function loadWebFiles(
  directory: string,
): Promise<ReadonlyMap<string, WebFile>> {
  const files = new Map<string, WebFile>();
  for (const name of await readdir(directory, { recursive: true })) {
    const type = TYPES[extname(name)];
    if (!type) continue;
    const body = await readFile(join(directory, name));
    const path = `/${name.split(sep).join('/')}`;
    files.set(path === '/index.html' ? '/' : path, {
      headers: {
        'content-type': type,
        // The build puts a hash of the content in the name of every asset.
        'cache-control': path.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      },
      body,
      ...(type.startsWith('text/')
        ? { gzipped: await promisify(gzip)(body) }
        : {}),
    });
  }
  if (!files.has('/')) throw new Error('The web app has not been built.');
  return files;
}
