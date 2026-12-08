import sharp from 'sharp';
import { csvDocument, parseCsv, unguardCsvCell } from '../../src/common/csv';
import { IMAGE_VARIANT_WIDTHS, makeImageVariants } from '../../src/common/image-resize';
import {
  importIsClean,
  importKeys,
  normalizeHeader,
  parseBoolean,
  parsePrice,
  slugify,
  validateProductImport,
  type ImportLookups,
} from '../../src/modules/catalog/product-import';

/** SPEC-12 B — pure logic behind the admin data tools. */

const CAT = '11111111-1111-4111-8111-111111111111';
const BRANCH = '22222222-2222-4222-8222-222222222222';

function lookups(overrides: Partial<ImportLookups> = {}): ImportLookups {
  return {
    categories: new Map([
      ['eyeglasses', CAT],
      ['eyeglasses'.toLowerCase(), CAT],
    ]),
    branches: new Map([['karen', BRANCH]]),
    existingBySku: new Map(),
    slugOwners: new Map(),
    ...overrides,
  };
}

const HEADER = [
  'sku',
  'name',
  'slug',
  'category',
  'gender',
  'shape',
  'material',
  'colour',
  'price_kes',
  'active',
  'stock_karen',
];

function row(n: number): string[] {
  return [
    `T-${n}`,
    `Frame ${n}`,
    '',
    'eyeglasses',
    'unisex',
    'Round',
    'Acetate',
    'Black',
    '3500',
    'true',
    '2',
  ];
}

describe('parseCsv', () => {
  it('reads BOM, CRLF, quoted commas, escaped quotes and embedded newlines', () => {
    const text = '﻿a,b,c\r\n1,"x, y","say ""hi"""\r\n2,"line1\nline2",\r\n\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x, y', 'say "hi"'],
      ['2', 'line1\nline2', ''],
    ]);
  });

  it('round-trips csvDocument output, formula guard included', () => {
    const doc = csvDocument(['name', 'note'], [['=SUM(A1)', 'a,b']]);
    const [header, data] = parseCsv(doc);
    expect(header).toEqual(['name', 'note']);
    expect(data[0]).toBe("'=SUM(A1)");
    expect(unguardCsvCell(data[0])).toBe('=SUM(A1)');
    expect(unguardCsvCell("'Lil")).toBe("'Lil");
  });

  it('throws on an unterminated quote', () => {
    expect(() => parseCsv('a\n"open')).toThrow();
  });
});

describe('import field parsers', () => {
  it('normalises headers and aliases', () => {
    expect(normalizeHeader(' Price ')).toBe('price_kes');
    expect(normalizeHeader('Color')).toBe('colour');
    expect(normalizeHeader('Stock Karen')).toBe('stock_karen');
  });
  it('parses prices', () => {
    expect(parsePrice('3,500')).toBe(3500);
    expect(parsePrice('KES 1200.50')).toBe(1200.5);
    expect(parsePrice('-1')).toBeNull();
    expect(parsePrice('abc')).toBeNull();
    expect(parsePrice('1.234')).toBeNull();
  });
  it('parses booleans', () => {
    expect(parseBoolean('Yes')).toBe(true);
    expect(parseBoolean('0')).toBe(false);
    expect(parseBoolean('maybe')).toBeNull();
  });
  it('slugifies names', () => {
    expect(slugify('Aviator — Gold/Green Ünique')).toBe('aviator-gold-green-unique');
  });
});

describe('validateProductImport', () => {
  it('120 rows with 3 bad: reports exactly those 3 with reasons, and is not committable', () => {
    const rows = Array.from({ length: 120 }, (_, i) => row(i + 1));
    rows[9][8] = 'free'; // bad price, line 11
    rows[49][3] = 'monocles'; // unknown category, line 51
    rows[99][0] = 'T-1'; // duplicate sku, line 101
    const { report } = validateProductImport([HEADER, ...rows], lookups());
    expect(report.summary.totalRows).toBe(120);
    expect(report.summary.invalidRows).toBe(3);
    expect(report.errors.map((e) => e.row)).toEqual([11, 51, 101]);
    expect(report.errors[0].messages[0]).toMatch(/price_kes/);
    expect(report.errors[1].messages[0]).toMatch(/category "monocles"/);
    expect(report.errors[2].messages[0]).toMatch(/already on line 2/);
    expect(importIsClean(report)).toBe(false);
  });

  it('a clean file produces one payload per row with derived slugs and opening stock', () => {
    const rows = Array.from({ length: 120 }, (_, i) => row(i + 1));
    const { report, rows: payload } = validateProductImport([HEADER, ...rows], lookups());
    expect(importIsClean(report)).toBe(true);
    expect(report.summary).toMatchObject({ validRows: 120, toCreate: 120, stockUnits: 240 });
    expect(payload[0]).toEqual({
      sku: 'T-1',
      name: 'Frame 1',
      slug: 'frame-1',
      category_id: CAT,
      gender: 'unisex',
      frame_shape: 'Round',
      frame_material: 'Acetate',
      colour: 'Black',
      price_kes: 3500,
      is_active: true,
      stock: [{ branch_id: BRANCH, qty: 2 }],
    });
  });

  it('an existing sku updates only the cells given and ignores stock with a warning', () => {
    const existing = lookups({
      existingBySku: new Map([['T-1', { id: 'p1', slug: 'frame-1' }]]),
      slugOwners: new Map([['frame-1', 'T-1']]),
    });
    const table = [
      ['sku', 'price_kes', 'stock_karen'],
      ['T-1', '4000', '5'],
    ];
    const { report, rows } = validateProductImport(table, existing);
    expect(report.errors).toEqual([]);
    expect(report.summary.toUpdate).toBe(1);
    expect(rows).toEqual([{ sku: 'T-1', price_kes: 4000 }]);
    expect(report.warnings[0].messages[0]).toMatch(/ignored for an existing product/);
  });

  it('rejects a slug owned by another sku and requires new-product fields', () => {
    const l = lookups({ slugOwners: new Map([['taken', 'OTHER']]) });
    const { report } = validateProductImport(
      [
        ['sku', 'name', 'slug', 'category', 'price_kes'],
        ['N-1', 'New', 'taken', 'eyeglasses', '10'],
        ['N-2', '', '', '', ''],
      ],
      l,
    );
    expect(report.errors[0].messages[0]).toMatch(/already used by sku OTHER/);
    expect(report.errors[1].messages).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/name is required/),
        expect.stringMatching(/category is required/),
        expect.stringMatching(/price_kes is required/),
      ]),
    );
  });

  it('file-level errors: missing sku column, unknown column, unknown branch', () => {
    const { report } = validateProductImport(
      [
        ['name', 'flavour', 'stock_mars'],
        ['x', 'y', '1'],
      ],
      lookups(),
    );
    expect(report.fileErrors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/"sku" column is required/),
        expect.stringMatching(/Unknown column "flavour"/),
        expect.stringMatching(/no active branch "mars"/),
      ]),
    );
    expect(importIsClean(report)).toBe(false);
  });

  it('importKeys lists skus and explicit or derived slugs', () => {
    expect(
      importKeys([
        ['SKU', 'Name', 'Slug'],
        ['A', 'Gold Frame', ''],
        ['B', 'x', 'given'],
      ]),
    ).toEqual({ skus: ['A', 'B'], slugs: ['gold-frame', 'given'] });
  });
});

describe('makeImageVariants', () => {
  it('produces WebP at 1200/800/400/200 without enlarging a small source', async () => {
    const png = await sharp({
      create: { width: 1600, height: 800, channels: 3, background: '#2E3192' },
    })
      .png()
      .toBuffer();
    const variants = await makeImageVariants(png);
    expect(variants.map((v) => v.width)).toEqual([...IMAGE_VARIANT_WIDTHS]);
    for (const v of variants) {
      const meta = await sharp(v.buffer).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.width).toBe(v.width);
    }

    const small = await sharp({
      create: { width: 500, height: 500, channels: 3, background: '#fff' },
    })
      .jpeg()
      .toBuffer();
    const [w1200] = await makeImageVariants(small);
    expect((await sharp(w1200.buffer).metadata()).width).toBe(500);
  });

  it('rejects bytes that are not a decodable image', async () => {
    await expect(makeImageVariants(Buffer.from('not an image at all'))).rejects.toThrow(
      /could not be read/,
    );
  });
});
