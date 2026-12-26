import 'reflect-metadata';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Controller, Get, Module, StreamableFile } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter } from '@nestjs/platform-node';

// The decorators are applied by hand, so the script runs without a TypeScript build.

// @Controller() class AppController { @Get() ok() {} @Get('file') file() {} }
class AppController {
  ok() {
    return 'ok';
  }

  // A stream that fails, with an async error handler that rejects
  file() {
    const source = new Readable({
      read() {
        this.destroy(new Error('ECONNRESET'));
      },
    });
    return new StreamableFile(source).setErrorHandler(async () => {
      throw new Error('error handler failed');
    });
  }
}
const proto = AppController.prototype;
Get()(proto, 'ok', Object.getOwnPropertyDescriptor(proto, 'ok'));
Get('file')(proto, 'file', Object.getOwnPropertyDescriptor(proto, 'file'));
Controller()(AppController);

class AppModule {}
Module({ controllers: [AppController] })(AppModule);

const cases = {
  cors: {
    label: 'async CORS origin that rejects',
    path: '/',
    setup: app =>
      app.enableCors({
        // Looks up the tenant of a cross-origin request, and the lookup fails
        origin: async (origin, callback) => {
          if (origin) {
            throw new Error('tenant lookup failed');
          }
          callback(null, false);
        },
      }),
  },
  static: {
    label: 'useStaticAssets setHeaders that throws',
    path: '/report.txt',
    setup: app =>
      app.useStaticAssets(fileURLToPath(new URL('public', import.meta.url)), {
        setHeaders: (res, path) => res.setHeader('X-File', '→' + path),
      }),
  },
  stream: {
    label: 'async StreamableFile error handler that rejects',
    path: '/file',
    setup: () => {},
  },
};

const send = async (url, path, headers = {}) => {
  try {
    const res = await fetch(url + path, {
      headers,
      signal: AbortSignal.timeout(1500),
    });
    return String(res.status);
  } catch (err) {
    return err.name === 'TimeoutError' ? 'no answer' : 'connection closed';
  }
};

// Each case runs in its own process, because the bug can end it.
const runCase = async name => {
  const app = await NestFactory.create(AppModule, new NodeAdapter(), {
    logger: false,
  });
  cases[name].setup(app);
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const failing = await send(url, cases[name].path, {
    Origin: 'https://shop.example',
  });
  await new Promise(resolve => setTimeout(resolve, 200));
  const next = await send(url, '/');
  console.log(JSON.stringify({ failing, next }));
  await app.close();
};

if (process.argv[2]) {
  await runCase(process.argv[2]);
} else {
  console.log(
    'Each case sends one request that makes a callback fail (with an Origin header),\nthen a second, ordinary request to GET / (without one).\n',
  );
  let bugs = 0;
  for (const [name, { label }] of Object.entries(cases)) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], {
      encoding: 'utf8',
    });
    const line = child.stdout.trim().split('\n').pop();
    const result = child.status === 0 && line ? JSON.parse(line) : undefined;
    const crash = (child.stderr.match(/^\w*Error\b.*$/m) ?? [''])[0];
    const summary = result
      ? `failing request: ${result.failing}, next request: ${result.next}`
      : `process exited with code ${child.status}: ${crash}`;
    console.log(`${label.padEnd(48)} ${summary}`);
    if (!result || result.next !== '200' || result.failing === 'no answer') bugs++;
  }
  if (bugs) {
    console.log(`\nRESULT: BUG: ${bugs} case(s) end the process or leave the request without an answer.`);
    process.exit(1);
  }
  console.log('\nRESULT: FIXED: each failing callback ends only its own request.');
}
