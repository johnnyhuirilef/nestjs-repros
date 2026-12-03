# On graphql 17, a default value keeps the changes of earlier requests

In `@nestjs/graphql` 14.2.2, `isolateDefaultValues()` gives each request its own copy of an argument or input field default. On graphql 17 this does not work: graphql 17 keeps the first default it reads in `_memoizedCoercedDefaultValue` and hands that same array or object to every later request. A resolver that changes a default in place changes it for all later requests.

The script starts a Nest app with the Mercurius driver and two queries. `list` has the argument default `['a']`, and `filter` takes an input type whose field `tags` has the default `['a']`. Each resolver pushes `"z"` into the value it gets. Each query runs 3 times. A query that sends the value is the control.

The published `@nestjs/mercurius` 14.2.2 still asks for graphql 16, so `.npmrc` sets `legacy-peer-deps=true`. On master, `@nestjs/mercurius` accepts graphql 17 since nestjs/graphql#4219.

## Run

```bash
npm install
npm run repro
```

## Output

On Node 26.14.0, macOS:

```
graphql 17.1.0. Each query runs 3 times. Each resolver pushes "z" into the value it gets.

{ list(xs: ["a"]) }  (control, the value is sent)   ["a","z"]  ["a","z"]  ["a","z"]
{ list }             (argument default)             ["a","z"]  ["a","z","z"]  ["a","z","z","z"]
{ filter(f: {}) }    (input field default)          ["a","z"]  ["a","z","z"]  ["a","z","z","z"]

RESULT: BUG: 2 default(s) keep the changes of earlier requests.
```

The exit code is 1. With `"graphql": "16.14.2"` in `package.json`, every line shows `["a","z"]` three times, and the script prints `RESULT: FIXED` and exits with 0. It does the same on graphql 17 when the bug is fixed.
