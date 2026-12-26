# On platform-node, a failing async callback ends the process

In `@nestjs/platform-node` 12.6.3, three callbacks that the app gives to `NodeAdapter` can end the whole process when they fail. The `ExpressAdapter` handles the same three cases since nestjs/nest@3980e0b, nestjs/nest@9e2b112 and nestjs/nest@1eb8c9e:

- An async CORS `origin` function (or options delegate) that rejects, for example when the tenant lookup for a cross-origin request fails.
- A `setHeaders` function given to `useStaticAssets()` that throws, for example when it writes a file name with a non-Latin-1 character into a header.
- An async error handler given to `StreamableFile#setErrorHandler()` that rejects.

Each case runs in its own process. It sends one request that makes the callback fail, with an `Origin` header, then a second, ordinary request to `GET /`, without one.

## Run

```bash
npm install
npm run repro
```

## Output

On Node 26.15.0, macOS:

```
Each case sends one request that makes a callback fail (with an Origin header),
then a second, ordinary request to GET / (without one).

async CORS origin that rejects                   process exited with code 1: Error: tenant lookup failed
useStaticAssets setHeaders that throws           process exited with code 1: TypeError [ERR_INVALID_CHAR]: Invalid character in header content ["X-File"]
async StreamableFile error handler that rejects  process exited with code 1: Error: error handler failed

RESULT: BUG: 3 case(s) end the process or leave the request without an answer.
```

The exit code is 1. With the fix, the failing CORS request gets a 500, the other two failing requests have their connection closed, and every second request gets a 200. The script then prints `RESULT: FIXED` and exits with 0.

## Fixed in 12.7.1

The three cases were reported privately and fixed in [v12.7.1](https://github.com/nestjs/nest/releases/tag/v12.7.1) by nestjs/nest@2e4656e, nestjs/nest@e5480f6 and nestjs/nest@50185ef. I ran `npm run repro` with the three packages at 12.7.1 on Node 26.15.1, macOS:

```
Each case sends one request that makes a callback fail (with an Origin header),
then a second, ordinary request to GET / (without one).

async CORS origin that rejects                   failing request: 500, next request: 200
useStaticAssets setHeaders that throws           failing request: connection closed, next request: 200
async StreamableFile error handler that rejects  failing request: connection closed, next request: 200

RESULT: FIXED: each failing callback ends only its own request.
```

The exit code is 0.
