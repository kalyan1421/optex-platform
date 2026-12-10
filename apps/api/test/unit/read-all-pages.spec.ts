import { POSTGREST_MAX_ROWS, readAllPages } from '../../src/common/read-all-pages';

/** A table of `total` rows served the way PostgREST serves them: capped. */
function cappedTable(total: number) {
  const ranges: Array<[number, number]> = [];
  const page = async (from: number, to: number) => {
    ranges.push([from, to]);
    const end = Math.min(to + 1, total, from + POSTGREST_MAX_ROWS);
    const data = Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i);
    return { data, error: null };
  };
  return { page, ranges };
}

describe('readAllPages', () => {
  it('reads past the row cap, one page per 1,000 rows', async () => {
    const table = cappedTable(2_003);
    const { data, error } = await readAllPages(table.page);

    expect(error).toBeNull();
    expect(data).toHaveLength(2_003);
    expect(data[0]).toBe(0);
    expect(data[2_002]).toBe(2_002);
    expect(table.ranges).toEqual([
      [0, 999],
      [1_000, 1_999],
      [2_000, 2_999],
    ]);
  });

  it('asks once more after an exactly full page, and stops on the empty one', async () => {
    const table = cappedTable(1_000);
    const { data } = await readAllPages(table.page);

    expect(data).toHaveLength(1_000);
    expect(table.ranges).toHaveLength(2);
  });

  it('stops at the first error and returns it with the rows read so far', async () => {
    let calls = 0;
    const failure = { message: 'fetch failed' };
    const { data, error } = await readAllPages<number>(async (from) => {
      calls += 1;
      if (from > 0) return { data: null, error: failure };
      return { data: Array.from({ length: POSTGREST_MAX_ROWS }, (_, i) => i), error: null };
    });

    expect(error).toBe(failure);
    expect(data).toHaveLength(POSTGREST_MAX_ROWS);
    expect(calls).toBe(2);
  });

  it('treats a null page as empty', async () => {
    const { data, error } = await readAllPages<number>(async () => ({ data: null, error: null }));
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});
