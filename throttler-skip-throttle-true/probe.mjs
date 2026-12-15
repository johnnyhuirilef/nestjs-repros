import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

// The decorators are applied by hand, so the script runs without a TypeScript build.
const route = (controller, name, path, ...decorators) => {
  const descriptor = Object.getOwnPropertyDescriptor(controller.prototype, name);
  [...decorators, Get(path)].forEach(decorate => decorate(controller.prototype, name, descriptor));
};

// @Controller() class AppController
class AppController {
  // @SkipThrottle() @Get('no-args')
  noArgs() {
    return 'ok';
  }

  // @SkipThrottle({ default: true }) @Get('object')
  object() {
    return 'ok';
  }

  // @SkipThrottle(true) @Get('true'), as the README shows for a single default throttler
  true() {
    return 'ok';
  }
}
route(AppController, 'noArgs', 'no-args', SkipThrottle());
route(AppController, 'object', 'object', SkipThrottle({ default: true }));
route(AppController, 'true', 'true', SkipThrottle(true));
Controller()(AppController);

// @SkipThrottle() @Controller('admin') class AdminController
class AdminController {
  // @SkipThrottle(false) @Get('login'): throttled again, inside a controller that skips
  login() {
    return 'ok';
  }
}
route(AdminController, 'login', 'login', SkipThrottle(false));
Controller('admin')(AdminController);
SkipThrottle()(AdminController);

class AppModule {}
Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 1 }])],
  controllers: [AppController, AdminController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})(AppModule);

const app = await NestFactory.create(AppModule, { logger: false });
await app.listen(0, '127.0.0.1');
const url = await app.getUrl();

const cases = [
  ['GET /no-args', '/no-args', 'skipped'],
  ['GET /object', '/object', 'skipped'],
  ['GET /true', '/true', 'skipped'],
  ['GET /admin/login', '/admin/login', 'throttled'],
];

console.log('One default throttler: limit 1 per minute. Each route gets 3 requests.\n');
let wrong = 0;
for (const [label, path, expected] of cases) {
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await fetch(url + path)).status);
  const actual = statuses.includes(429) ? 'throttled' : 'skipped';
  const note = actual === expected ? '' : `  <- expected ${expected}`;
  console.log(`${label.padEnd(18)} ${statuses.join(' ')}   ${actual}${note}`);
  if (actual !== expected) wrong++;
}
await app.close();

if (wrong) {
  console.log(`\nRESULT: BUG: ${wrong} route(s) ignore the boolean given to @SkipThrottle().`);
  process.exit(1);
}
console.log('\nRESULT: FIXED: @SkipThrottle(true) and @SkipThrottle(false) apply to the default throttler.');
