// ts-url-state: Type-safe URL search parameter state sync

// ─── Types ───────────────────────────────────────────────────────────

/** Supported primitive types for URL state values. */
export type UrlPrimitive = string | number | boolean | null | undefined;

/** A URL-serializable value: primitive or array of primitives. */
export type UrlValue = UrlPrimitive | readonly UrlPrimitive[];

/** Schema entry defining how a single key is serialized/deserialized. */
export interface UrlFieldSchema<T extends UrlValue = UrlValue> {
  /** The URL parameter name (defaults to the object key). */
  key?: string;
  /** Default value when missing from the URL. */
  default?: T;
  /** Custom serialize: TS value → string. */
  serialize?: (value: T) => string;
  /** Custom deserialize: string → TS value. */
  deserialize?: (raw: string) => T;
  /** Compare two values for equality (default: strict equality). */
  equals?: (a: T, b: T) => boolean;
}

/** A schema mapping object keys to field definitions. */
export type UrlSchema<T extends Record<string, UrlValue>> = {
  readonly [K in keyof T]?: UrlFieldSchema<T[K]>;
};

/** Options for creating a UrlState instance. */
export interface UrlStateOptions<T extends Record<string, UrlValue>> {
  /** The schema defining serialization for each field. */
  schema?: UrlSchema<T>;
  /** How to update the browser URL. Default: "replace". */
  historyMode?: 'replace' | 'push';
  /** Called when state changes. */
  onChange?: (state: Readonly<T>, diff: Partial<T>) => void;
  /** Called on errors during serialization/deserialization. */
  onError?: (error: Error, context: string) => void;
}

/** A snapshot diff describing what changed. */
export interface StateDiff<T extends Record<string, UrlValue>> {
  /** Keys that changed with their old and new values. */
  changed: ReadonlyMap<keyof T & string, { old: UrlValue; new: UrlValue }>;
  /** Whether any key changed. */
  hasChanges: boolean;
}

// ─── Defaults ────────────────────────────────────────────────────────

const defaultSerialize = (value: UrlValue): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? '1' : '0';
  return String(value);
};

const defaultDeserialize = (raw: string, fallback: UrlValue): UrlValue => {
  if (fallback === undefined) return raw || undefined;
  if (typeof fallback === 'boolean') return raw === '1' || raw === 'true';
  if (typeof fallback === 'number') {
    const n = Number(raw);
    return Number.isNaN(n) ? fallback : n;
  }
  return raw;
};

const defaultEquals = (a: UrlValue, b: UrlValue): boolean =>
  a === b ||
  (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]));

// ─── UrlState Class ──────────────────────────────────────────────────

/**
 * Bidirectional sync between a typed JS object and URL search parameters.
 *
 * @example
 * ```ts
 * const state = new UrlState<{ page: number; q: string }>({
 *   schema: {
 *     page: { default: 1 },
 *   },
 * });
 *
 * state.update({ page: 2, q: 'hello' });
 * console.log(state.read().page); // 2
 * ```
 */
export class UrlState<T extends Record<string, UrlValue>> {
  private readonly schema: UrlSchema<T>;
  private readonly historyMode: 'replace' | 'push';
  private readonly onChange?: (state: Readonly<T>, diff: Partial<T>) => void;
  private readonly onError?: (error: Error, context: string) => void;
  private readonly defaults: Partial<T>;

  constructor(options: UrlStateOptions<T> = {}) {
    this.schema = options.schema ?? {};
    this.historyMode = options.historyMode ?? 'replace';
    this.onChange = options.onChange;
    this.onError = options.onError;

    // Extract defaults from schema
    this.defaults = {} as Partial<T>;
    for (const key of Object.keys(this.schema) as (keyof T & string)[]) {
      const field = this.schema[key];
      if (field && field.default !== undefined) {
        (this.defaults as Record<string, UrlValue>)[key] = field.default;
      }
    }
  }

  // ── Read state from URL ──────────────────────────────────────────

  /**
   * Read current state by deserializing URL search parameters.
   * Falls back to schema defaults for missing keys.
   */
  read(url?: string): T {
    const params = this.parseParams(url);
    const result = { ...this.defaults } as Record<string, UrlValue>;

    for (const key of this.allKeys()) {
      const field = this.schema[key];
      const paramKey = field?.key ?? key;
      const raw = params.get(paramKey);

      if (raw !== null) {
        try {
          const fallback = (this.defaults as Record<string, UrlValue>)[key];
          const deser = field?.deserialize ?? ((r: string) => defaultDeserialize(r, fallback));
          (result as Record<string, UrlValue>)[key] = deser(raw) as UrlValue;
        } catch (err) {
          this.onError?.(err instanceof Error ? err : new Error(String(err)), `deserialize:${key}`);
          result[key] = (this.defaults as Record<string, UrlValue>)[key] ?? raw;
        }
      } else if ((this.defaults as Record<string, UrlValue>)[key] !== undefined) {
        result[key] = (this.defaults as Record<string, UrlValue>)[key];
      }
    }

    return result as T;
  }

  // ── Write state to URL ───────────────────────────────────────────

  /**
   * Merge updates into state and write to URL search parameters.
   * Only keys present in `updates` are affected; omitted keys stay the same.
   * Values matching defaults are removed from the URL for clean URLs.
   */
  update(updates: Partial<T>, url?: string): string {
    const current = this.read(url);
    const merged = { ...current, ...updates } as Record<string, UrlValue>;
    const diff: Partial<T> = {};

    const params = new URLSearchParams();

    for (const key of this.allKeys()) {
      const field = this.schema[key];
      const paramKey = field?.key ?? key;
      const value = merged[key];
      const def = (this.defaults as Record<string, UrlValue>)[key];
      const eq = (a: UrlValue, b: UrlValue) =>
        (field?.equals ?? defaultEquals)(a as T[keyof T & string], b as T[keyof T & string]);

      // Skip if value matches default (clean URLs)
      if (def !== undefined && eq(value as UrlValue, def)) continue;

      if (value === undefined || value === null) continue;

      try {
        const ser = field?.serialize ?? defaultSerialize;
        const serialized = ser(value as unknown as Parameters<typeof ser>[0]);
        if (serialized !== '') {
          params.set(paramKey, serialized);
        }
      } catch (err) {
        this.onError?.(err instanceof Error ? err : new Error(String(err)), `serialize:${key}`);
      }

      // Track diff
      if (!eq(value as UrlValue, current[key] as UrlValue)) {
        (diff as Record<string, UrlValue>)[key] = value;
      }
    }

    const searchString = params.toString();
    const result = searchString ? `?${searchString}` : '';

    // Apply to browser URL if in browser context and no explicit URL passed
    if (typeof window !== 'undefined' && url === undefined) {
      const newUrl = searchString ? `?${searchString}` : window.location.pathname;
      if (this.historyMode === 'push') {
        window.history.pushState({}, '', newUrl);
      } else {
        window.history.replaceState({}, '', newUrl);
      }
    }

    if (Object.keys(diff).length > 0) {
      this.onChange?.({ ...merged } as Readonly<T>, diff);
    }

    return result;
  }

  // ── Diff ──────────────────────────────────────────────────────────

  /**
   * Compare two state snapshots and return a structured diff.
   */
  diff(a: T, b: T): StateDiff<T> {
    const changed = new Map<keyof T & string, { old: UrlValue; new: UrlValue }>();
    for (const key of this.allKeys()) {
      const field = this.schema[key];
      const eq = field?.equals ?? defaultEquals;
      if (!eq(a[key], b[key])) {
        changed.set(key, { old: a[key], new: b[key] });
      }
    }
    return { changed, hasChanges: changed.size > 0 };
  }

  // ── Reset ─────────────────────────────────────────────────────────

  /**
   * Reset state to all defaults (clears URL params).
   */
  reset(): string {
    return this.update(this.defaults as Partial<T>);
  }

  // ── Build URL string ──────────────────────────────────────────────

  /**
   * Build a full URL string with the given state serialized into search params.
   */
  buildUrl(base: string, state: Partial<T>): string {
    const query = this.update(state, '');
    const separator = base.includes('?') ? '&' : query ? query : '';
    return `${base}${separator}`;
  }

  // ── Internals ─────────────────────────────────────────────────────

  /** Collect all known keys (from schema + defaults). */
  private allKeys(): (keyof T & string)[] {
    const keys = new Set<keyof T & string>();
    for (const k of Object.keys(this.schema) as (keyof T & string)[]) keys.add(k);
    for (const k of Object.keys(this.defaults) as (keyof T & string)[]) keys.add(k);
    return [...keys];
  }

  /** Parse params from a URL string or the current browser location. */
  private parseParams(url?: string): URLSearchParams {
    if (url !== undefined) {
      const q = url.includes('?') ? url.split('?')[1] : '';
      return new URLSearchParams(q);
    }
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search);
    }
    return new URLSearchParams();
  }
}

// ─── Standalone helpers ──────────────────────────────────────────────

/**
 * Create a UrlState instance with full type inference.
 */
export function createUrlState<T extends Record<string, UrlValue>>(
  options?: UrlStateOptions<T>,
): UrlState<T> {
  return new UrlState<T>(options);
}

/**
 * Quick one-shot: serialize a flat object to a query string.
 */
export function toQueryString<T extends Record<string, UrlValue>>(obj: Partial<T>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) continue;
    params.set(key, defaultSerialize(value));
  }
  return params.toString();
}

/**
 * Quick one-shot: parse a query string into a flat object (all strings).
 */
export function fromQueryString(query: string): Record<string, string> {
  const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const result: Record<string, string> = {};
  params.forEach((value, key) => {
    result[key] = value;
  });
  return result;
}
