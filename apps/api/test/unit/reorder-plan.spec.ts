import {
  planReorder,
  REORDER_MAX_LINE_QTY,
  type ReorderProductState,
} from '../../src/modules/orders/reorder-plan';

/**
 * Availability rules for "Buy again" (SPEC-06 R10, `POST /orders/:id/reorder`).
 */
describe('planReorder', () => {
  const product = (id: string, isActive = true): ReorderProductState => ({
    id,
    name: `Frame ${id}`,
    isActive,
  });
  const products = (...list: ReorderProductState[]) => new Map(list.map((p) => [p.id, p] as const));

  it('adds every line when products are active and in stock, keeping the lens option', () => {
    const lens = { type: 'single_vision', coating: 'blue_cut' };
    const plan = planReorder(
      [
        { productId: 'a', quantity: 1, lensOption: lens },
        { productId: 'b', quantity: 2, lensOption: null },
      ],
      products(product('a'), product('b')),
      new Map([
        ['a', 5],
        ['b', 5],
      ]),
    );
    expect(plan.additions).toEqual([
      { productId: 'a', quantity: 1, lensOption: lens },
      { productId: 'b', quantity: 2, lensOption: undefined },
    ]);
    expect(plan.unavailable).toEqual([]);
  });

  it('reports inactive and deleted products as discontinued', () => {
    const plan = planReorder(
      [
        { productId: 'a', quantity: 1, lensOption: null },
        { productId: 'gone', quantity: 1, lensOption: null, name: 'Old frame' },
      ],
      products(product('a', false)),
      new Map(),
    );
    expect(plan.additions).toEqual([]);
    expect(plan.unavailable).toEqual([
      { productId: 'a', name: 'Frame a', reason: 'discontinued', requested: 1, added: 0 },
      { productId: 'gone', name: 'Old frame', reason: 'discontinued', requested: 1, added: 0 },
    ]);
  });

  it('reports zero stock as out_of_stock', () => {
    const plan = planReorder(
      [{ productId: 'a', quantity: 1, lensOption: null }],
      products(product('a')),
      new Map([['a', 0]]),
    );
    expect(plan.additions).toEqual([]);
    expect(plan.unavailable[0]).toMatchObject({ reason: 'out_of_stock', added: 0 });
  });

  it('adds what is left and flags limited_stock when stock is short', () => {
    const plan = planReorder(
      [{ productId: 'a', quantity: 3, lensOption: null }],
      products(product('a')),
      new Map([['a', 2]]),
    );
    expect(plan.additions).toEqual([{ productId: 'a', quantity: 2, lensOption: undefined }]);
    expect(plan.unavailable).toEqual([
      { productId: 'a', name: 'Frame a', reason: 'limited_stock', requested: 3, added: 2 },
    ]);
  });

  it('treats a product with no inventory rows as available (catalogue rule)', () => {
    const plan = planReorder(
      [{ productId: 'a', quantity: 2, lensOption: null }],
      products(product('a')),
      new Map(),
    );
    expect(plan.additions).toEqual([{ productId: 'a', quantity: 2, lensOption: undefined }]);
    expect(plan.unavailable).toEqual([]);
  });

  it('shares stock across lens variants of the same product', () => {
    const plan = planReorder(
      [
        { productId: 'a', quantity: 1, lensOption: { lens: 'clear' } },
        { productId: 'a', quantity: 1, lensOption: { lens: 'tinted' } },
      ],
      products(product('a')),
      new Map([['a', 1]]),
    );
    expect(plan.additions).toEqual([
      { productId: 'a', quantity: 1, lensOption: { lens: 'clear' } },
    ]);
    expect(plan.unavailable).toEqual([
      { productId: 'a', name: 'Frame a', reason: 'out_of_stock', requested: 1, added: 0 },
    ]);
  });

  it('merges duplicate lines with the same lens option', () => {
    const plan = planReorder(
      [
        { productId: 'a', quantity: 1, lensOption: { lens: 'clear' } },
        { productId: 'a', quantity: 2, lensOption: { lens: 'clear' } },
      ],
      products(product('a')),
      new Map([['a', 10]]),
    );
    expect(plan.additions).toEqual([
      { productId: 'a', quantity: 3, lensOption: { lens: 'clear' } },
    ]);
  });

  it('caps a line at the cart maximum and ignores non-positive quantities', () => {
    const plan = planReorder(
      [
        { productId: 'a', quantity: 500, lensOption: null },
        { productId: 'b', quantity: 0, lensOption: null },
      ],
      products(product('a'), product('b')),
      new Map(),
    );
    expect(plan.additions).toEqual([
      { productId: 'a', quantity: REORDER_MAX_LINE_QTY, lensOption: undefined },
    ]);
    expect(plan.unavailable).toEqual([]);
  });

  it('drops a non-object lens option rather than passing it to the cart', () => {
    const plan = planReorder(
      [{ productId: 'a', quantity: 1, lensOption: ['bad'] }],
      products(product('a')),
      new Map(),
    );
    expect(plan.additions[0].lensOption).toBeUndefined();
  });
});
