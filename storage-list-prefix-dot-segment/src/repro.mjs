import 'reflect-metadata';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InMemoryDisk, LocalDisk, StorageError } from '@nestjs/storage';

// Valid keys: only a segment that is exactly "." or ".." is invalid in a key.
const KEYS = ['.env', 'v1.2/.env', 'v1.2/app.json', 'a/..b'];

// Each prefix is the start of a stored key, so list() should return that key.
const CASES = [
  { prefix: 'v1.2/', expected: ['v1.2/.env', 'v1.2/app.json'], control: true },
  { prefix: '.e', expected: ['.env'], control: true },
  { prefix: '.', expected: ['.env'] },
  { prefix: 'v1.2/.', expected: ['v1.2/.env'] },
  { prefix: 'a/..', expected: ['a/..b'] },
];

// Only library errors are part of the observation. Anything else is a bug in this script.
async function listKeys(disk, prefix) {
  try {
    const page = await disk.list({ prefix });
    return page.entries.map((entry) => entry.key);
  } catch (error) {
    if (error instanceof StorageError) {
      return `${error.constructor.name}: ${error.message}`;
    }
    throw error;
  }
}

const show = (value) => (Array.isArray(value) ? JSON.stringify(value) : value);

const root = await mkdtemp(join(tmpdir(), 'storage-list-prefix-'));
try {
  const disks = [
    ['InMemoryDisk', new InMemoryDisk()],
    ['LocalDisk', new LocalDisk({ root })],
  ];

  let controlsPass = true;
  const rejected = new Set();
  let wrong = 0;
  for (const [name, disk] of disks) {
    for (const key of KEYS) {
      await disk.put(key, key);
    }
    for (const { prefix, expected, control } of CASES) {
      const actual = await listKeys(disk, prefix);
      const same = show(actual) === show(expected);
      console.log(`${name.padEnd(12)} list({ prefix: ${JSON.stringify(prefix).padEnd(9)} }) -> ${show(actual)}`);
      if (control) {
        controlsPass &&= same;
      } else if (typeof actual === 'string') {
        rejected.add(prefix);
      } else if (!same) {
        wrong += 1;
      }
    }
    // A "." or ".." segment before the last one names a folder, so it must stay invalid
    for (const prefix of ['../', 'a/../..']) {
      const outside = await listKeys(disk, prefix);
      console.log(`${name.padEnd(12)} list({ prefix: ${JSON.stringify(prefix).padEnd(9)} }) -> ${show(outside)}`);
      controlsPass &&= typeof outside === 'string';
    }
  }

  console.log();
  if (!controlsPass) {
    console.log('RESULT: UNEXPECTED: a control case did not behave as expected.');
    process.exitCode = 2;
  } else if (rejected.size > 0) {
    console.log(`RESULT: BUG: list() rejects ${rejected.size} prefixes that valid keys start with.`);
    process.exitCode = 1;
  } else if (wrong > 0) {
    console.log(`RESULT: UNEXPECTED: list() returned the wrong keys for ${wrong} prefixes.`);
    process.exitCode = 2;
  } else {
    console.log('RESULT: FIXED: list() returns the keys that start with each prefix.');
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
