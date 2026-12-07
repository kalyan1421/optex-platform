'use client';

/**
 * Searchable product picker for the inventory forms.
 *
 * The forms used to load `products.listAll({ limit: 100 })` once and offer
 * those 100 in a plain Select, so any product past the first page simply
 * could not be received, adjusted or counted. This searches the server as the
 * user types (debounced) instead.
 *
 * Search goes through `GET /products/search` (full-text, name/brand/SKU) —
 * the only server-side product search the API has. It returns ACTIVE products
 * only; `GET /products/admin/all` (which includes inactive ones) takes no
 * search parameter yet. With an empty query the picker shows the newest
 * products from the admin list, inactive included.
 */

import { useEffect, useState } from 'react';
import { ChevronsUpDown, Loader2, Search } from 'lucide-react';
import type { Product } from '@optex/api-client';
import { api } from '@/lib/api';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/feedback';

type PickerProduct = Pick<Product, 'id' | 'name' | 'sku'>;

export function ProductPicker({
  value,
  onChange,
  placeholder = 'Product',
  allowNone,
  noneLabel = 'None',
  valueLabel,
}: {
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  /** Offer an explicit "none" choice that sets the value to ''. */
  allowNone?: boolean;
  noneLabel?: string;
  /** Label for a preset `value` the picker has not seen chosen (e.g. prefilled from a PO). */
  valueLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PickerProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Remember the label of the chosen product so the trigger can show it even
  // after the result list changes.
  const [selected, setSelected] = useState<PickerProduct | null>(null);

  useEffect(() => {
    if (!value) setSelected(null);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const q = query.trim();
    const t = setTimeout(
      () => {
        setLoading(true);
        setError('');
        const req =
          q.length >= 2
            ? api.catalog.searchProducts({ q, page: 1, limit: 20 }).then((r) => r.items)
            : api.admin.products.listAll({ page: 1, limit: 20 }).then((r) => r.items);
        req
          .then((items) => {
            if (!cancelled) setResults(items);
          })
          .catch((e) => {
            if (!cancelled) setError(errorMessage(e, 'Search failed'));
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
      },
      q ? 300 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, open]);

  function choose(p: PickerProduct | null) {
    setSelected(p);
    onChange(p?.id ?? '');
    setOpen(false);
  }

  const label = selected && selected.id === value ? `${selected.name} · ${selected.sku}` : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          <span className={`truncate ${label ? '' : 'text-gray-500'}`}>
            {label ??
              (value ? (valueLabel ?? 'Selected product') : allowNone ? noneLabel : placeholder)}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-72 p-2" align="start">
        <div className="relative mb-2">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, brand or SKU…"
            aria-label="Search products"
            className="pl-8"
          />
        </div>
        <div className="max-h-64 overflow-y-auto" role="listbox" aria-label="Products">
          {allowNone && (
            <button
              type="button"
              role="option"
              aria-selected={!value}
              onClick={() => choose(null)}
              className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100"
            >
              {noneLabel}
            </button>
          )}
          {loading ? (
            <div className="flex items-center gap-2 px-2 py-3 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Searching…
            </div>
          ) : error ? (
            <p className="px-2 py-3 text-sm text-red-600">{error}</p>
          ) : results.length === 0 ? (
            <p className="px-2 py-3 text-sm text-gray-500">No products found.</p>
          ) : (
            results.map((p) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={p.id === value}
                onClick={() => choose(p)}
                className={`w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 ${
                  p.id === value ? 'bg-gray-100 font-medium' : ''
                }`}
              >
                {p.name} <span className="text-gray-500">· {p.sku}</span>
              </button>
            ))
          )}
          {!loading && !error && query.trim().length < 2 && (
            <p className="px-2 pt-2 text-xs text-gray-400">
              Showing the newest products — type 2+ characters to search all.
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
