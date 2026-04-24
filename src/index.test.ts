import { UrlState, createUrlState, toQueryString, fromQueryString } from './index';

// ─── Helpers ─────────────────────────────────────────────────────────

describe('UrlState', () => {
  describe('read', () => {
    it('returns defaults when URL has no params', () => {
      const state = new UrlState<{ page: number; sort: string }>({
        schema: { page: { default: 1 }, sort: { default: 'newest' } },
      });
      const result = state.read('');
      expect(result.page).toBe(1);
      expect(result.sort).toBe('newest');
    });

    it('deserializes values from a query string', () => {
      const state = new UrlState<{ page: number; active: boolean }>({
        schema: { page: { default: 1 }, active: { default: false } },
      });
      const result = state.read('?page=3&active=1');
      expect(result.page).toBe(3);
      expect(result.active).toBe(true);
    });

    it('uses custom deserialize function', () => {
      const state = new UrlState<{ tags: string[] }>({
        schema: {
          tags: {
            default: [],
            deserialize: (raw) => raw.split(','),
            serialize: (v) => v.join(','),
          },
        },
      });
      const result = state.read('?tags=a,b,c');
      expect(result.tags).toEqual(['a', 'b', 'c']);
    });

    it('falls back to default on deserialize error', () => {
      const onError = jest.fn();
      const state = new UrlState<{ count: number }>({
        schema: { count: { default: 0 } },
        onError,
      });
      const result = state.read('?count=abc');
      // NaN fallback → default 0
      expect(result.count).toBe(0);
    });

    it('handles boolean "true" string', () => {
      const state = new UrlState<{ flag: boolean }>({
        schema: { flag: { default: false } },
      });
      expect(state.read('?flag=true').flag).toBe(true);
      expect(state.read('?flag=0').flag).toBe(false);
    });
  });

  describe('update', () => {
    it('serializes values to a query string', () => {
      const state = new UrlState<{ page: number; q: string }>({
        schema: { page: { default: 1 }, q: { default: '' } },
      });
      const result = state.update({ page: 5, q: 'hello' }, '');
      expect(result).toContain('page=5');
      expect(result).toContain('q=hello');
    });

    it('omits values that match defaults (clean URLs)', () => {
      const state = new UrlState<{ page: number; tab: string }>({
        schema: { page: { default: 1 }, tab: { default: 'home' } },
      });
      const result = state.update({ page: 1, tab: 'home' }, '');
      expect(result).toBe('');
    });

    it('merges updates with current state', () => {
      const state = new UrlState<{ page: number; sort: string }>({
        schema: { page: { default: 1 }, sort: { default: 'newest' } },
      });
      // First update
      state.update({ page: 3 }, '');
      // Second update with existing URL
      const result = state.update({ sort: 'oldest' }, '?page=3');
      expect(result).toContain('page=3');
      expect(result).toContain('sort=oldest');
    });

    it('calls onChange when values actually change', () => {
      const onChange = jest.fn();
      const state = new UrlState<{ page: number }>({
        schema: { page: { default: 1 } },
        onChange,
      });
      state.update({ page: 5 }, '');
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ page: 5 }),
        expect.objectContaining({ page: 5 }),
      );
    });

    it('does NOT call onChange when values do not change', () => {
      const onChange = jest.fn();
      const state = new UrlState<{ page: number }>({
        schema: { page: { default: 1 } },
        onChange,
      });
      state.update({ page: 1 }, '');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('uses custom serialize function', () => {
      const state = new UrlState<{ items: string[] }>({
        schema: {
          items: {
            default: [],
            serialize: (v) => v.join(','),
            deserialize: (raw) => raw.split(','),
          },
        },
      });
      const result = state.update({ items: ['x', 'y'] }, '');
      expect(decodeURIComponent(result)).toContain('items=x,y');
    });

    it('handles null and undefined by omitting them', () => {
      const state = new UrlState<{ a: string | undefined; b: string | null }>({});
      const result = state.update({ a: undefined, b: null }, '');
      expect(result).toBe('');
    });
  });

  describe('diff', () => {
    it('detects changed keys', () => {
      const state = new UrlState<{ page: number; tab: string }>({
        schema: { page: { default: 1 }, tab: { default: 'home' } },
      });
      const d = state.diff({ page: 1, tab: 'home' }, { page: 2, tab: 'home' });
      expect(d.hasChanges).toBe(true);
      expect(d.changed.get('page')).toEqual({ old: 1, new: 2 });
      expect(d.changed.has('tab')).toBe(false);
    });

    it('returns no changes for identical states', () => {
      const state = new UrlState<{ x: number }>({
        schema: { x: { default: 0 } },
      });
      const d = state.diff({ x: 5 }, { x: 5 });
      expect(d.hasChanges).toBe(false);
      expect(d.changed.size).toBe(0);
    });

    it('uses custom equals', () => {
      const state = new UrlState<{ items: number[] }>({
        schema: {
          items: {
            default: [],
            equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
          },
        },
      });
      const d = state.diff({ items: [1, 2] }, { items: [1, 2] });
      expect(d.hasChanges).toBe(false);
    });
  });

  describe('reset', () => {
    it('returns query string with only non-default values', () => {
      const state = new UrlState<{ page: number; q: string }>({
        schema: { page: { default: 1 }, q: { default: '' } },
      });
      state.update({ page: 5, q: 'test' }, '');
      const result = state.reset();
      expect(result).toBe('');
    });
  });

  describe('custom key mapping', () => {
    it('uses the schema key as URL param name', () => {
      const state = new UrlState<{ pageNumber: number }>({
        schema: { pageNumber: { key: 'p', default: 1 } },
      });
      const result = state.update({ pageNumber: 7 }, '');
      expect(result).toContain('p=7');
      expect(result).not.toContain('pageNumber');

      const read = state.read('?p=7');
      expect(read.pageNumber).toBe(7);
    });
  });

  describe('error handling', () => {
    it('calls onError for serialize failures', () => {
      const onError = jest.fn();
      const state = new UrlState<{ bad: string }>({
        schema: {
          bad: {
            serialize: () => {
              throw new Error('boom');
            },
          },
        },
        onError,
      });
      state.update({ bad: 'test' }, '');
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0].message).toBe('boom');
      expect(onError.mock.calls[0][1]).toContain('serialize');
    });
  });
});

// ─── Standalone helpers ──────────────────────────────────────────────

describe('createUrlState', () => {
  it('creates a UrlState instance', () => {
    const state = createUrlState<{ x: number }>({
      schema: { x: { default: 0 } },
    });
    expect(state).toBeInstanceOf(UrlState);
    expect(state.read('').x).toBe(0);
  });
});

describe('toQueryString', () => {
  it('serializes a flat object', () => {
    const qs = toQueryString({ a: 'hello', b: 42, c: true });
    expect(qs).toContain('a=hello');
    expect(qs).toContain('b=42');
    expect(qs).toContain('c=1');
  });

  it('skips null/undefined', () => {
    const qs = toQueryString({ a: 'ok', b: undefined, c: null });
    expect(qs).toBe('a=ok');
  });
});

describe('fromQueryString', () => {
  it('parses a query string to an object', () => {
    const obj = fromQueryString('?x=1&y=hello');
    expect(obj).toEqual({ x: '1', y: 'hello' });
  });

  it('handles strings without leading ?', () => {
    const obj = fromQueryString('a=b');
    expect(obj).toEqual({ a: 'b' });
  });
});
