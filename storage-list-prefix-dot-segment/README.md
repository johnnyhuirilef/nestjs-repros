# `@nestjs/storage` `list()` rejects a prefix that ends with `.` or `..`

`disk.list({ prefix })` throws `StorageInvalidKeyError` when the last segment
of the prefix is `.` or `..`, for example `.`, `v1.2/.` or `a/..`. Valid
keys start with these prefixes: `.env`, `v1.2/.env` and `a/..b`. The docs of
the `prefix` option say it matches "keys that start with this string (not
necessarily at a `/`)".

## Run it

```bash
npm install
npm run repro
```

No Nest app, database or cloud service is needed. The script stores the same
keys on an `InMemoryDisk` and on a `LocalDisk`, then lists them by prefix.
It makes a fresh temp directory as the `LocalDisk` root and removes it at the
end.

Node used: v26.13.1

## What you should see

```
InMemoryDisk list({ prefix: "v1.2/"   }) -> ["v1.2/.env","v1.2/app.json"]
InMemoryDisk list({ prefix: ".e"      }) -> [".env"]
InMemoryDisk list({ prefix: "."       }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
InMemoryDisk list({ prefix: "v1.2/."  }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
InMemoryDisk list({ prefix: "a/.."    }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
InMemoryDisk list({ prefix: "../"     }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
InMemoryDisk list({ prefix: "a/../.." }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
LocalDisk    list({ prefix: "v1.2/"   }) -> ["v1.2/.env","v1.2/app.json"]
LocalDisk    list({ prefix: ".e"      }) -> [".env"]
LocalDisk    list({ prefix: "."       }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
LocalDisk    list({ prefix: "v1.2/."  }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
LocalDisk    list({ prefix: "a/.."    }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
LocalDisk    list({ prefix: "../"     }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments
LocalDisk    list({ prefix: "a/../.." }) -> StorageInvalidKeyError: Invalid storage key: a key cannot contain "." or ".." segments

RESULT: BUG: list() rejects 3 prefixes that valid keys start with.
```

`v1.2/` and `.e` are the controls: both disks list them. `../` and `a/../..`
must stay invalid, because a `.` or `..` segment before the last one names a
folder. The three prefixes in between are the start of a stored key, and both
disks reject them.

## Why it happens

`list()` checks the prefix with `assertValidPrefix()`
([`lib/disks/storage.disk.ts:198`](https://github.com/nestjs/storage/blob/85af892/lib/disks/storage.disk.ts#L198)).
That function removes a trailing `/` and checks the rest as a full key
([`lib/utils/keys.util.ts:52-61`](https://github.com/nestjs/storage/blob/85af892/lib/utils/keys.util.ts#L52-L61)).
A full key cannot have a `.` or `..` segment
([`lib/utils/keys.util.ts:43-45`](https://github.com/nestjs/storage/blob/85af892/lib/utils/keys.util.ts#L43-L45)),
so the prefix fails, although its last segment is only the start of a name.

Versions: `@nestjs/storage` 0.0.5, source checked at commit `85af892`.
