'use client';

/**
 * SPEC-12 C: capex and opex per branch (permission `finance.costs`), the
 * cost side of the branch P&L. Capex is a one-off investment; opex is either
 * one-off or a monthly amount (rent, salaries) charged from its start date
 * until its end date, pro-rated by day in the report.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { formatKes } from '@optex/ui';
import type { BranchCost, BranchCostKind, CreateBranchCostInput } from '@optex/api-client';
import { api } from '@/lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Skeleton } from '../../ui/skeleton';

const ALL = '__all__';
const CATEGORY_SUGGESTIONS = [
  'Fit-out',
  'Equipment',
  'Rent',
  'Salaries',
  'Utilities',
  'Marketing',
  'Insurance',
  'Other',
];

interface FormState {
  branchId: string;
  kind: BranchCostKind;
  category: string;
  amount: string;
  incurredOn: string;
  recurringMonthly: boolean;
  endsOn: string;
  note: string;
}

const today = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

const emptyForm = (branchId = ''): FormState => ({
  branchId,
  kind: 'capex',
  category: '',
  amount: '',
  incurredOn: today(),
  recurringMonthly: false,
  endsOn: '',
  note: '',
});

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function BranchCosts() {
  const [rows, setRows] = useState<BranchCost[]>([]);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [filter, setFilter] = useState<string>(ALL);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [form, setForm] = useState<FormState>(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [costs, branchList] = await Promise.all([
        api.finance.branchCosts.list(),
        api.branches.list(),
      ]);
      setRows(costs);
      const names = branchList.map((b) => ({ id: b.id, name: b.name }));
      // Keep branches that only appear on cost rows (e.g. since deactivated).
      for (const c of costs) {
        if (!names.some((b) => b.id === c.branchId)) {
          names.push({ id: c.branchId, name: c.branchName ?? c.branchId });
        }
      }
      setBranches(names.sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load branch costs'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  function startEdit(row: BranchCost) {
    setEditingId(row.id);
    setFormError('');
    setForm({
      branchId: row.branchId,
      kind: row.kind,
      category: row.category,
      amount: String(row.amountKes),
      incurredOn: row.incurredOn,
      recurringMonthly: row.recurringMonthly,
      endsOn: row.endsOn ?? '',
      note: row.note ?? '',
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setFormError('');
    setForm(emptyForm(form.branchId));
  }

  async function save() {
    setFormError('');
    const amount = Number(form.amount);
    if (!editingId && !form.branchId) return setFormError('Pick a branch.');
    if (!form.category.trim()) return setFormError('Give a category, e.g. Rent or Fit-out.');
    if (!form.amount || !Number.isFinite(amount) || amount < 0) {
      return setFormError('Enter an amount in KES (0 or more).');
    }
    const recurring = form.kind === 'opex' && form.recurringMonthly;
    if (recurring && form.endsOn && form.endsOn < form.incurredOn) {
      return setFormError('The end date must be on or after the start date.');
    }
    const body = {
      kind: form.kind,
      category: form.category.trim(),
      amountKes: Math.round(amount * 100) / 100,
      incurredOn: form.incurredOn,
      recurringMonthly: recurring,
      endsOn: recurring && form.endsOn ? form.endsOn : null,
      note: form.note.trim() || null,
    };
    setSaving(true);
    try {
      if (editingId) {
        const updated = await api.finance.branchCosts.update(editingId, body);
        setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        toast.success('Cost updated');
        setEditingId(null);
      } else {
        const input: CreateBranchCostInput = { branchId: form.branchId, ...body };
        const created = await api.finance.branchCosts.create(input);
        setRows((prev) =>
          [created, ...prev].sort((a, b) => b.incurredOn.localeCompare(a.incurredOn)),
        );
        toast.success('Cost added');
      }
      setForm(emptyForm(form.branchId));
    } catch (e) {
      setFormError(errorMessage(e, 'Could not save the cost'));
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: BranchCost) {
    if (
      !window.confirm(
        `Delete ${row.category} (${formatKes(row.amountKes)}) for ${row.branchName ?? 'this branch'}?`,
      )
    ) {
      return;
    }
    try {
      await api.finance.branchCosts.remove(row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      if (editingId === row.id) cancelEdit();
      toast.success('Cost deleted');
    } catch (e) {
      toastError(e, 'Could not delete the cost');
    }
  }

  const visible = useMemo(
    () => (filter === ALL ? rows : rows.filter((r) => r.branchId === filter)),
    [rows, filter],
  );
  const capexTotal = visible.filter((r) => r.kind === 'capex').reduce((s, r) => s + r.amountKes, 0);
  const monthlyTotal = visible
    .filter((r) => r.kind === 'opex' && r.recurringMonthly && (!r.endsOn || r.endsOn >= today()))
    .reduce((s, r) => s + r.amountKes, 0);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/reports/pnl"
          className="mb-2 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"
        >
          <ArrowLeft className="h-4 w-4" /> Branch P&amp;L
        </Link>
        <h2 className="text-2xl font-bold text-gray-900">Branch costs</h2>
        <p className="mt-1 text-gray-500">
          Capital spend (fit-out, equipment) and running costs per branch. These feed the branch
          P&amp;L, ROI and break-even. A monthly cost is charged from its start date until its end
          date (or indefinitely), pro-rated by day.
        </p>
      </div>

      <LoadError message={loadError} onRetry={() => void load()} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{editingId ? 'Edit cost' : 'Add a cost'}</CardTitle>
          <CardDescription>
            Amounts in KES. For a monthly cost, enter the monthly amount.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="cost-branch">Branch</Label>
              <select
                id="cost-branch"
                className="h-9 w-full rounded-md border border-gray-200 bg-white px-2 text-sm disabled:bg-gray-50"
                value={form.branchId}
                disabled={!!editingId}
                onChange={(e) => set('branchId', e.target.value)}
              >
                <option value="">Select a branch</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cost-kind">Type</Label>
              <select
                id="cost-kind"
                className="h-9 w-full rounded-md border border-gray-200 bg-white px-2 text-sm"
                value={form.kind}
                onChange={(e) => set('kind', e.target.value as BranchCostKind)}
              >
                <option value="capex">Capex (investment)</option>
                <option value="opex">Opex (running cost)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cost-category">Category</Label>
              <Input
                id="cost-category"
                list="cost-categories"
                value={form.category}
                maxLength={60}
                placeholder="e.g. Rent"
                onChange={(e) => set('category', e.target.value)}
              />
              <datalist id="cost-categories">
                {CATEGORY_SUGGESTIONS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cost-amount">
                Amount (KES{form.kind === 'opex' && form.recurringMonthly ? ' per month' : ''})
              </Label>
              <Input
                id="cost-amount"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => set('amount', e.target.value)}
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="cost-date">
                {form.kind === 'opex' && form.recurringMonthly ? 'Starts on' : 'Date'}
              </Label>
              <Input
                id="cost-date"
                type="date"
                value={form.incurredOn}
                onChange={(e) => set('incurredOn', e.target.value)}
              />
            </div>
            {form.kind === 'opex' && (
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.recurringMonthly}
                    onChange={(e) => set('recurringMonthly', e.target.checked)}
                  />
                  Repeats monthly
                </label>
              </div>
            )}
            {form.kind === 'opex' && form.recurringMonthly && (
              <div className="space-y-1.5">
                <Label htmlFor="cost-ends">Ends on (optional)</Label>
                <Input
                  id="cost-ends"
                  type="date"
                  value={form.endsOn}
                  min={form.incurredOn}
                  onChange={(e) => set('endsOn', e.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5 lg:col-span-1">
              <Label htmlFor="cost-note">Note (optional)</Label>
              <Input
                id="cost-note"
                value={form.note}
                maxLength={500}
                onChange={(e) => set('note', e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save()} disabled={saving} className="bg-[#2E3192]">
              {editingId ? <Pencil className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add cost'}
            </Button>
            {editingId && (
              <Button variant="outline" onClick={cancelEdit} disabled={saving}>
                <X className="mr-2 h-4 w-4" /> Cancel
              </Button>
            )}
          </div>
          {formError && (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
          <div>
            <CardTitle className="text-base">Recorded costs</CardTitle>
            <CardDescription>
              Capex {formatKes(capexTotal)} · running monthly costs {formatKes(monthlyTotal)}
            </CardDescription>
          </div>
          <select
            aria-label="Filter by branch"
            className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value={ALL}>All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">
              No costs recorded yet. The branch P&amp;L shows &ldquo;no cost data&rdquo; until you
              add some.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-gray-500">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Branch</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 pr-3">Note</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="whitespace-nowrap py-2 pr-3">
                        {formatDate(r.incurredOn)}
                        {r.recurringMonthly && (
                          <div className="text-xs text-gray-400">
                            {r.endsOn ? `until ${formatDate(r.endsOn)}` : 'ongoing'}
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-3">{r.branchName ?? '—'}</td>
                      <td className="py-2 pr-3">
                        {r.kind === 'capex'
                          ? 'Capex'
                          : r.recurringMonthly
                            ? 'Opex, monthly'
                            : 'Opex'}
                      </td>
                      <td className="py-2 pr-3">{r.category}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right font-medium">
                        {formatKes(r.amountKes)}
                        {r.recurringMonthly && <span className="text-gray-400">/mo</span>}
                      </td>
                      <td className="max-w-[16rem] truncate py-2 pr-3 text-gray-500">
                        {r.note ?? ''}
                      </td>
                      <td className="whitespace-nowrap py-2 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          className="mr-1 h-8 px-2"
                          aria-label={`Edit ${r.category} cost`}
                          onClick={() => startEdit(r)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2 text-red-600"
                          aria-label={`Delete ${r.category} cost`}
                          onClick={() => void remove(r)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
