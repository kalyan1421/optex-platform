import { getTestDb } from './lib/test-db';

/**
 * Deletes every throwaway `@optex-test.local` auth user created across this
 * suite. Accounts are created via the real `/signup` form
 * (`checkout-authenticated.spec.ts`, `cart-merge.spec.ts`), which never
 * exposes the resulting auth user id back to the test — so cleanup happens
 * once here rather than per-spec.
 *
 * `listUsers()` paginates at 50 per page by default and does not filter by
 * email — has to be walked to completion, or only the first page's worth
 * ever gets deleted and the rest accumulate silently across runs.
 *
 * `checkout-authenticated.spec.ts`'s third test drives a real `POST
 * /checkout`, which commits a real `orders` row via `place_order`.
 * `orders.customer_id` has no `ON DELETE CASCADE` (unlike
 * `customers.auth_user_id`, which does) — an order left behind would make
 * the auth-user delete 409 on the cascade to `customers`, so any orders for
 * a stale customer must be deleted first.
 *
 * `appointments-booking.spec.ts` adds the same problem for a different table:
 * a real `POST /appointments` commits a row referencing `customer_id` via
 * `appointments_customer_id_fkey`, which is equally not `ON DELETE CASCADE`.
 * Same fix, same reason.
 */
export default async function globalTeardown(): Promise<void> {
  const db = getTestDb();

  let page = 1;
  const staleIds: string[] = [];
  for (;;) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const users = data.users;
    staleIds.push(...users.filter((u) => u.email?.endsWith('@optex-test.local')).map((u) => u.id));
    if (users.length < 200) break;
    page += 1;
  }

  if (staleIds.length) {
    const { data: staleCustomers, error: customersError } = await db
      .from('customers')
      .select('id')
      .in('auth_user_id', staleIds);
    if (customersError) throw customersError;
    const customerIds = (staleCustomers ?? []).map((c) => c.id);
    if (customerIds.length) {
      // Payment rows reference `orders` without a cascade. With
      // PAYMENTS_MODE=mock an STK push or Pesapal initiate really records one
      // (checkout-authenticated, day2-order-flows), so they go first.
      const { data: staleOrders, error: staleOrdersError } = await db
        .from('orders')
        .select('id')
        .in('customer_id', customerIds);
      if (staleOrdersError) throw staleOrdersError;
      const orderIds = (staleOrders ?? []).map((o) => o.id);
      if (orderIds.length) {
        for (const table of ['mpesa_transactions', 'pesapal_transactions']) {
          const { error } = await db.from(table).delete().in('order_id', orderIds);
          if (error) throw error;
        }
      }

      const { error: ordersError } = await db
        .from('orders')
        .delete()
        .in('customer_id', customerIds);
      if (ordersError) throw ordersError;

      const { error: appointmentsError } = await db
        .from('appointments')
        .delete()
        .in('customer_id', customerIds);
      if (appointmentsError) throw appointmentsError;
    }
  }

  // `deleteUser()` returns GoTrue errors (including a 409 from the
  // FK-blocked cascade above) as data rather than throwing — checking each
  // result is what makes a blocked delete fail the run instead of silently
  // leaving the account behind.
  const deleteErrors: string[] = [];
  for (const id of staleIds) {
    const { error } = await db.auth.admin.deleteUser(id);
    if (error) deleteErrors.push(`${id}: ${error.message}`);
  }
  if (deleteErrors.length) {
    throw new Error(
      `Failed to delete ${deleteErrors.length} stale @optex-test.local auth user(s):\n${deleteErrors.join('\n')}`,
    );
  }
}
