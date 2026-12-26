# The async RPC options spec fails when its random port is busy

The integration spec `integration/microservices/e2e/sum-rpc-async.spec.ts` in nestjs/nest picks its TCP port with `Math.random()`, between 1000 and 10000. In CI, `integration/docker-compose.yml` publishes ten host ports inside that range, for example 6222 for NATS. When the random port is one of them, the spec fails with `EADDRINUSE`. This happened in the CircleCI `integration_tests` job 288531, for a pull request that does not touch the microservices package.

This repro makes the same collision happen on every run. `hold-port.ts` holds port 6222 and makes `Math.random()` return `0.6222`, so the spec picks 6222.

## Run

You need a checkout of nestjs/nest with its dependencies installed. Docker is not needed.

```bash
git clone https://github.com/nestjs/nest && (cd nest && npm ci --legacy-peer-deps --ignore-scripts)
./repro.sh ./nest
```

`repro.sh` copies `vitest.repro.mts` into the checkout, runs the spec with `hold-port.ts` as a setup file, and removes the copied file.

## Output

I ran `./repro.sh` on NestJS 12.7.6 (master ae947f4d2), Node 26.15.1, macOS:

```
nest commit: ae947f4d2
holding 6222
Error: listen EADDRINUSE: address already in use 0.0.0.0:6222
Tests  1 failed (1)
RESULT: BUG: the spec fails when its random port is already in use.
```

The exit code is 1. When the spec lets the operating system pick a free port, it passes while 6222 is busy. The script then prints `RESULT: FIXED` and exits with 0.
