# ts-url-state

> Type-safe bidirectional sync between TypeScript objects and URL search parameters.

[![CI](https://github.com/ava-avant-iconic/ts-url-state/actions/workflows/ci.yml/badge.svg)](https://github.com/ava-avant-iconic/ts-url-state/actions/workflows/ci.yml)

## Features

- **Type-safe** — Full TypeScript inference for state shape, keys, and values
- **Bidirectional** — Read from URL → typed object; write typed object → URL
- **Clean URLs** — Default values are automatically omitted from the query string
- **Custom serialization** — Per-field serialize/deserialize for complex types (arrays, dates, etc.)
- **History API** — Supports both `pushState` and `replaceState` modes
- **Change detection** — `onChange` callback + structured `diff()` method
- **Zero dependencies** — Lightweight, no runtime deps

## Install

```bash
npm install ts-url-state
```

## Quick Start

```typescript
import { createUrlState } from 'ts-url-state';

const state = createUrlState<{ page: number; q: string; active: boolean }>({
  schema: {
    page: { default: 1 },
    active: { default: false },
  },
});

// Read from current URL
const current = state.read(); // { page: 1, q: '', active: false }

// Write to URL (only non-default values appear)
state.update({ page: 3, q: 'hello' }); // URL becomes: ?page=3&q=hello
state.update({ page: 1 });              // page omitted → URL becomes: ?q=hello
```

## API

### `new UrlState<T>(options?)` / `createUrlState<T>(options?)`

| Option | Type | Description |
|---|---|---|
| `schema` | `UrlSchema<T>` | Per-field config: `key`, `default`, `serialize`, `deserialize`, `equals` |
| `historyMode` | `'replace' \| 'push'` | Browser history mode (default: `'replace'`) |
| `onChange` | `(state, diff) => void` | Callback when state changes |
| `onError` | `(error, context) => void` | Error handler |

### Methods

- **`read(url?)`** — Deserialize URL params into typed object
- **`update(partial, url?)`** — Merge partial state, serialize to URL params, return query string
- **`diff(a, b)`** — Compare two state snapshots
- **`reset()`** — Clear all params back to defaults

### Standalone Helpers

- **`toQueryString(obj)`** — One-shot serialize object → query string
- **`fromQueryString(query)`** — One-shot parse query string → object

## Custom Serialization

```typescript
const state = createUrlState<{ tags: string[]; date: string }>({
  schema: {
    tags: {
      default: [],
      serialize: (v) => v.join(','),
      deserialize: (raw) => raw.split(','),
    },
    date: {
      serialize: (v) => new Date(v).toISOString(),
      deserialize: (raw) => new Date(raw).toISOString(),
    },
  },
});

state.update({ tags: ['typescript', 'url'], date: '2024-01-15' });
// → ?tags=typescript,url&date=2024-01-15T00:00:00.000Z
```

## License

MIT © AVANT-ICONIC
