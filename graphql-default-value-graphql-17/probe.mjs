import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Args, Field, GraphQLModule, InputType, Query, Resolver } from '@nestjs/graphql';
import { MercuriusDriver } from '@nestjs/mercurius';
import { version } from 'graphql';

// The decorators are applied by hand, so the script runs without a TypeScript build.

// @InputType() class TagFilter { @Field(() => [String], { defaultValue: ['a'] }) tags: string[] }
class TagFilter {}
Reflect.defineMetadata('design:type', Array, TagFilter.prototype, 'tags');
Field(() => [String], { defaultValue: ['a'] })(TagFilter.prototype, 'tags');
InputType()(TagFilter);

class ListResolver {
  // @Query(() => [String]) list(@Args('xs', { type: () => [String], defaultValue: ['a'] }) xs)
  list(xs) {
    xs.push('z');
    return xs;
  }

  // @Query(() => [String]) filter(@Args('f') f: TagFilter)
  filter(f) {
    f.tags.push('z');
    return f.tags;
  }
}
const proto = ListResolver.prototype;
const method = (name) => Object.getOwnPropertyDescriptor(proto, name);
Reflect.defineMetadata('design:paramtypes', [Array], proto, 'list');
Args('xs', { type: () => [String], defaultValue: ['a'] })(proto, 'list', 0);
Query(() => [String])(proto, 'list', method('list'));
Reflect.defineMetadata('design:paramtypes', [TagFilter], proto, 'filter');
Args('f')(proto, 'filter', 0);
Query(() => [String])(proto, 'filter', method('filter'));
Resolver()(ListResolver);

class AppModule {}
Module({
  imports: [GraphQLModule.forRoot({ driver: MercuriusDriver, autoSchemaFile: true })],
  providers: [ListResolver],
})(AppModule);

const app = await NestFactory.create(AppModule, new FastifyAdapter(), { logger: false });
await app.init();
await app.getHttpAdapter().getInstance().ready();

const run = async (query) => {
  const res = await app.getHttpAdapter().getInstance().inject({
    method: 'POST',
    url: '/graphql',
    payload: { query },
  });
  const { data, errors } = res.json();
  return errors ? `error: ${errors[0].message}` : JSON.stringify(Object.values(data)[0]);
};

const cases = [
  ['{ list(xs: ["a"]) }', '(control, the value is sent)'],
  ['{ list }', '(argument default)'],
  ['{ filter(f: {}) }', '(input field default)'],
];

console.log(`graphql ${version}. Each query runs 3 times. Each resolver pushes "z" into the value it gets.\n`);
let leaked = 0;
for (const [query, label] of cases) {
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await run(query));
  console.log(`${query.padEnd(20)} ${label.padEnd(30)} ${results.join('  ')}`);
  if (results.some((r) => r !== '["a","z"]')) leaked++;
}
await app.close();

if (leaked) {
  console.log(`\nRESULT: BUG: ${leaked} default(s) keep the changes of earlier requests.`);
  process.exit(1);
}
console.log('\nRESULT: FIXED: every request gets its own copy of the default.');
