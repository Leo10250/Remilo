import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { root, checked, localNode, toolEnvironment, WorkflowError } from './tools.mjs';
import { cli, options, allowedOptions } from './lib/cli.mjs';

export function previewEnvironment(base) {
  return { ...base, REMILO_UI_PREVIEW: '1', EXPO_NO_WEB_SETUP: '1' };
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

export function serveFixture(directory) {
  return createHttpServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://127.0.0.1').pathname;
      if (path === '/status') return response.end('fixture-ready');
      const asset = extname(path) !== '';
      const file = resolve(directory, asset ? '.' + decodeURIComponent(path) : 'index.html');
      if (!file.startsWith(directory + sep) || !(await stat(file)).isFile()) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, {
        'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      createReadStream(file)
        .on('error', () => response.destroy())
        .pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename))
  await cli(async () => {
    const flags = options(process.argv.slice(2), ['port']);
    allowedOptions(flags, ['port', 'static', 'help']);
    if (flags.help)
      return console.log(
        'npm run preview:ui -- [--port 8092] [--static]\nFixture-only web review. --static serves one exported snapshot over loopback. Ctrl+C stops it.',
      );
    const port = Number(flags.port ?? 8092);
    if (!Number.isInteger(port) || port < 1024 || port > 65535)
      throw new WorkflowError('PORT', 'Use a port from 1024 through 65535.');
    await new Promise((resolve, reject) => {
      const server = createServer();
      server.once('error', () =>
        reject(
          new WorkflowError(
            'PORT_BUSY',
            `Port ${port} is unavailable. Use --port with another value; no process was stopped.`,
          ),
        ),
      );
      server.listen(port, '127.0.0.1', () => server.close(resolve));
    });
    if (flags.static) {
      const directory = join(root, 'verification', 'local', 'preview-ui-' + port);
      await checked(
        localNode(),
        [
          join(root, 'node_modules/expo/bin/cli'),
          'export',
          '--platform',
          'web',
          '--output-dir',
          directory,
        ],
        {
          env: {
            ...previewEnvironment(toolEnvironment()),
            REMILO_UI_PREVIEW_STATIC: '1',
            EXPO_OFFLINE: '1',
          },
          stream: true,
          timeout: 0,
        },
      );
      await new Promise((_, reject) =>
        serveFixture(directory)
          .once('error', reject)
          .listen(port, '127.0.0.1', () =>
            console.log(`Fixture ready at http://127.0.0.1:${port}`),
          ),
      );
      return;
    }
    await checked(
      localNode(),
      [
        join(root, 'node_modules/expo/bin/cli'),
        'start',
        '--web',
        '--offline',
        '--port',
        String(port),
      ],
      {
        env: previewEnvironment(toolEnvironment()),
        stream: true,
        timeout: 0,
        cancelIsSuccess: true,
      },
    );
  });
