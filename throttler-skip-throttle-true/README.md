# `@SkipThrottle(true)` and `@SkipThrottle(false)` do nothing

The README of `@nestjs/throttler` 6.8.0 shows `@SkipThrottle(true)` for a single default throttler, and the JSDoc of the decorator shows `@SkipThrottle(false)`. `SkipThrottle()` only reads the keys of an object, so a boolean sets no metadata. `@SkipThrottle(true)` leaves the route throttled, and `@SkipThrottle(false)` does not throttle a route again inside a controller with `@SkipThrottle()`.

TypeScript rejects a boolean, because the parameter is typed `Record<string, boolean>`. The script is plain JavaScript, as an app without type checks would be.

The app has one default throttler with a limit of 1 request per minute. Each route gets 3 requests. `@SkipThrottle()` and `@SkipThrottle({ default: true })` are the controls.

## Run

```bash
npm install
npm run repro
```

## Output

On Node 26.15.0, macOS:

```
One default throttler: limit 1 per minute. Each route gets 3 requests.

GET /no-args       200 200 200   skipped
GET /object        200 200 200   skipped
GET /true          200 429 429   throttled  <- expected skipped
GET /admin/login   200 200 200   skipped  <- expected throttled

RESULT: BUG: 2 route(s) ignore the boolean given to @SkipThrottle().
```

The exit code is 1. When the bug is fixed, `/true` shows `200 200 200`, `/admin/login` shows `200 429 429`, and the script prints `RESULT: FIXED` and exits with 0.
