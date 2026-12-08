'use client';
import { useEffect, useState } from 'react';
import { Search, Eye, MoreVertical, ArrowUpDown } from 'lucide-react';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Skeleton } from '../ui/skeleton';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { ExportCsvButton } from './ExportCsvButton';
import { useCurrentUser } from '@/lib/user-context';
import { LoadError, Pager, errorMessage, toastError } from '@/lib/feedback';

const PAGE_SIZE = 20;
type SortKey = 'created_at' | 'full_name';

interface DbOrder {
  id: string;
  order_number: string | null;
  total_kes: number;
  status: string;
}

interface Customer {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  created_at: string;
  deactivatedAt: string | null;
  orders: DbOrder[];
  orderCount: number;
  totalSpent: number;
}

const statusColors: Record<string, string> = {
  delivered: 'bg-green-100 text-green-700',
  processing: 'bg-blue-100 text-blue-700',
  dispatched: 'bg-purple-100 text-purple-700',
  pending: 'bg-yellow-100 text-yellow-700',
  cancelled: 'bg-red-100 text-red-700',
};

function getStatusColor(status: string): string {
  return statusColors[status.toLowerCase()] ?? 'bg-gray-100 text-gray-600';
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function SkeletonRow() {
  return (
    <tr className="border-b">
      {[...Array(7)].map((_, i) => (
        <td key={i} className="px-3 py-3">
          <Skeleton className="h-4 w-3/4" />
        </td>
      ))}
    </tr>
  );
}

export function Customers() {
  const router = useRouter();
  const { hasPermission } = useCurrentUser();
  const canWrite = hasPermission('customers.write');
  const canReadOrders = hasPermission('orders.read');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'deactivated'>('all');
  const [sort, setSort] = useState<SortKey>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  // Search, filter and sort all run server-side (wave 3 pagination); the
  // search is debounced so a keystroke is not a request, and any change of
  // query goes back to page 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  function toggleSort(key: SortKey) {
    if (sort === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(key);
      setSortDir(key === 'full_name' ? 'asc' : 'desc');
    }
    setPage(1);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await api.admin.customers.list({
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch || undefined,
          status: statusFilter === 'all' ? undefined : statusFilter,
          sort,
          sortDir,
        });

        const mapped: Customer[] = res.data.map((row) => {
          const orders: DbOrder[] = Array.isArray(row.orders) ? row.orders : [];
          const totalSpent = orders.reduce((sum, o) => sum + (o.total_kes ?? 0), 0);
          return {
            id: row.id,
            full_name: row.full_name ?? '',
            email: row.email ?? '',
            phone: row.phone ?? null,
            created_at: row.created_at ?? '',
            deactivatedAt: row.deactivated_at ?? null,
            orders,
            orderCount: orders.length,
            totalSpent,
          };
        });

        // A response that arrived after the user typed further is stale and
        // must not overwrite the newer one.
        if (!cancelled) {
          setCustomers(mapped);
          setTotal(res.total);
        }
      } catch (e) {
        if (!cancelled) setLoadError(errorMessage(e, 'Could not load customers'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, statusFilter, sort, sortDir, page, reloadKey]);

  async function handleSetStatus(customer: Customer, deactivate: boolean) {
    const verb = deactivate ? 'Deactivate' : 'Reactivate';
    const warning = deactivate
      ? `${verb} ${customer.full_name || customer.email}? They will no longer be able to sign in.`
      : `${verb} ${customer.full_name || customer.email}? They will be able to sign in again.`;
    if (!confirm(warning)) return;

    const previous = customers;
    const deactivatedAt = deactivate ? new Date().toISOString() : null;
    setCustomers((prev) => prev.map((c) => (c.id === customer.id ? { ...c, deactivatedAt } : c)));
    setSelectedCustomer((prev) =>
      prev && prev.id === customer.id ? { ...prev, deactivatedAt } : prev,
    );

    try {
      await api.admin.customers.setStatus(customer.id, {
        status: deactivate ? 'deactivated' : 'active',
      });
    } catch (e) {
      setCustomers(previous);
      setSelectedCustomer((prev) =>
        prev && prev.id === customer.id ? { ...prev, deactivatedAt: customer.deactivatedAt } : prev,
      );
      toastError(e, 'Could not update this customer. Please try again.');
    }
  }

  // "View orders" → the Orders page, server-searched for this customer.
  // Email is the most specific key the orders search matches on.
  function viewOrders(customer: Customer) {
    const key = customer.email || customer.phone || customer.full_name;
    router.push(`/orders?search=${encodeURIComponent(key)}`);
  }

  const totalRevenue = customers.reduce((s, c) => s + c.totalSpent, 0);

  const joinDateDisplay = (iso: string) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-CA');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Customers</h2>
          <p className="mt-1 text-gray-500">View and manage registered customer accounts</p>
        </div>
        <ExportCsvButton
          name="optex-customers"
          fetchCsv={() =>
            api.dataTools.customersCsv({
              search: debouncedSearch || undefined,
              status: statusFilter === 'all' ? undefined : statusFilter,
              sort,
              sortDir,
            })
          }
        />
      </div>

      <LoadError message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />

      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-sm text-gray-500">
              {debouncedSearch || statusFilter !== 'all' ? 'Matching Customers' : 'Total Customers'}
            </p>
            {loading ? (
              <Skeleton className="mt-1 h-8 w-12" />
            ) : (
              <p className="mt-1 text-2xl font-bold">{total}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-sm text-gray-500">Active (this page)</p>
            {loading ? (
              <Skeleton className="mt-1 h-8 w-12" />
            ) : (
              <p className="mt-1 text-2xl font-bold">
                {customers.filter((c) => !c.deactivatedAt).length}
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-sm text-gray-500">Revenue (this page)</p>
            {loading ? (
              <Skeleton className="mt-1 h-8 w-24" />
            ) : (
              <p className="mt-1 text-xl font-bold">KES {totalRevenue.toLocaleString()}</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Customer List</CardTitle>
              {loading ? (
                <Skeleton className="h-4 w-32" />
              ) : (
                <CardDescription>{`${total} customers`}</CardDescription>
              )}
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Filter by account status"
                className="h-9 rounded-md border px-2 text-sm"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | 'active' | 'deactivated');
                  setPage(1);
                }}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="deactivated">Inactive</option>
              </select>
              <div className="relative w-72">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search by name, email or phone..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1"
                      onClick={() => toggleSort('full_name')}
                    >
                      Customer <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Phone</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Orders</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">
                    Total Spent
                  </th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1"
                      onClick={() => toggleSort('created_at')}
                    >
                      Join Date <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Status</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading
                  ? [...Array(5)].map((_, i) => <SkeletonRow key={i} />)
                  : customers.map((customer) => (
                      <tr key={customer.id} className="border-b hover:bg-gray-50">
                        <td className="px-3 py-3">
                          <Link
                            href={`/customers/${customer.id}`}
                            className="text-sm font-medium text-[#141776] hover:underline"
                          >
                            {customer.full_name || customer.email || 'Unnamed customer'}
                          </Link>
                          <p className="text-xs text-gray-500">{customer.email}</p>
                        </td>
                        <td className="px-3 py-3 text-sm">{customer.phone ?? '—'}</td>
                        <td className="px-3 py-3 text-center text-sm font-medium">
                          {customer.orderCount}
                        </td>
                        <td className="px-3 py-3 text-sm font-medium">
                          KES {customer.totalSpent.toLocaleString()}
                        </td>
                        <td className="px-3 py-3 text-sm text-gray-600">
                          {joinDateDisplay(customer.created_at)}
                        </td>
                        <td className="px-3 py-3">
                          {customer.deactivatedAt ? (
                            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                              Inactive
                            </span>
                          ) : (
                            <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
                              Active
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => setSelectedCustomer(customer)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            {(canReadOrders || canWrite) && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    aria-label={`More actions for ${customer.full_name || customer.email}`}
                                  >
                                    <MoreVertical className="h-3.5 w-3.5" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {canReadOrders && (
                                    <DropdownMenuItem onClick={() => viewOrders(customer)}>
                                      View Orders
                                    </DropdownMenuItem>
                                  )}
                                  {!canWrite ? null : customer.deactivatedAt ? (
                                    <DropdownMenuItem
                                      onClick={() => handleSetStatus(customer, false)}
                                    >
                                      Reactivate
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem
                                      className="text-red-600"
                                      onClick={() => handleSetStatus(customer, true)}
                                    >
                                      Deactivate
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onPage={setPage}
            disabled={loading}
          />
        </CardContent>
      </Card>

      <Dialog open={!!selectedCustomer} onOpenChange={() => setSelectedCustomer(null)}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selectedCustomer?.full_name}</DialogTitle>
            <DialogDescription>Customer profile and purchase history</DialogDescription>
          </DialogHeader>
          {selectedCustomer && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-4 text-sm">
                <div>
                  <p className="text-xs text-gray-400">Email</p>
                  <p className="font-medium">{selectedCustomer.email}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-400">Phone</p>
                  <p className="font-medium">{selectedCustomer.phone ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-400">Member since</p>
                  <p className="font-medium">{joinDateDisplay(selectedCustomer.created_at)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-400">Total Spent</p>
                  <p className="font-semibold text-[#141776]">
                    KES {selectedCustomer.totalSpent.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-400">Account status</p>
                  {selectedCustomer.deactivatedAt ? (
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                      Inactive
                    </span>
                  ) : (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
                      Active
                    </span>
                  )}
                </div>
              </div>

              <div>
                <p className="mb-3 font-medium">
                  Order History ({selectedCustomer.orderCount} total)
                </p>
                {selectedCustomer.orders.length === 0 ? (
                  <p className="text-sm text-gray-500">No orders yet.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedCustomer.orders.map((o) => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between rounded-lg border p-3"
                      >
                        <div>
                          <p className="text-sm font-medium text-[#141776]">
                            {o.order_number ? `#${o.order_number}` : o.id}
                          </p>
                          <p className="text-xs text-gray-500">{capitalize(o.status)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-medium">
                            KES {(o.total_kes ?? 0).toLocaleString()}
                          </p>
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-medium ${getStatusColor(o.status)}`}
                          >
                            {capitalize(o.status)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => router.push(`/customers/${selectedCustomer.id}`)}
                >
                  Open full profile
                </Button>
                {canReadOrders && (
                  <Button variant="outline" onClick={() => viewOrders(selectedCustomer)}>
                    View orders
                  </Button>
                )}
                {!canWrite ? null : selectedCustomer.deactivatedAt ? (
                  <Button
                    variant="outline"
                    onClick={() => handleSetStatus(selectedCustomer, false)}
                  >
                    Reactivate
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="text-red-600 hover:text-red-600"
                    onClick={() => handleSetStatus(selectedCustomer, true)}
                  >
                    Deactivate
                  </Button>
                )}
                <Button variant="outline" onClick={() => setSelectedCustomer(null)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
