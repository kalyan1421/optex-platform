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
 *
 * Clinic consultations (migration 0065) reference an appointment with
 * `ON DELETE RESTRICT`, and issued prescriptions (0066) reference a
 * consultation, so those go before the appointments. This suite never creates
 * a consultation, but the database is shared with the API and admin suites,
 * whose clinic fixtures use the same `@optex-test.local` domain. A DRAFT
 * consultation is deleted (prescriptions first). A FINALISED one cannot be:
 * its trigger refuses DELETE by design, because a signed clinical record is
 * immutable. A customer holding one is left in place — appointments, orders
 * and auth user included, since each delete would hit that record — and named
 * in a warning, rather than failing a run that did nothing wrong.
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

  // Clean up in batches: every id ends up in a PostgREST `.in()` filter, i.e.
  // in the URL, and past ~100 uuids Kong answers "An invalid response was
  // received from the upstream server" (seen locally with 185 stale users).
  for (let i = 0; i < staleIds.length; i += TEARDOWN_BATCH) {
    await cleanUpUsers(db, staleIds.slice(i, i + TEARDOWN_BATCH));
  }
}

const TEARDOWN_BATCH = 40;

async function cleanUpUsers(db: ReturnType<typeof getTestDb>, staleIds: string[]): Promise<void> {
  if (staleIds.length) {
    const { data: staleCustomers, error: customersError } = await db
      .from('customers')
      .select('id, auth_user_id')
      .in('auth_user_id', staleIds);
    if (customersError) throw customersError;
    let customerIds = (staleCustomers ?? []).map((c) => c.id);

    // Consultations touching a test user, as the patient or as the
    // optometrist (`consultations.optometrist_id` references auth.users).
    const consultations: {
      id: string;
      customer_id: string;
      optometrist_id: string;
      status: string;
    }[] = [];
    for (const [column, ids] of [
      ['customer_id', customerIds],
      ['optometrist_id', staleIds],
    ] as const) {
      if (!ids.length) continue;
      const { data, error } = await db
        .from('consultations')
        .select('id, customer_id, optometrist_id, status')
        .in(column, ids);
      if (error) throw error;
      for (const c of data ?? []) {
        if (!consultations.some((x) => x.id === c.id)) consultations.push(c);
      }
    }

    const finalised = consultations.filter((c) => c.status === 'finalised');
    if (finalised.length) {
      const pinnedCustomers = new Set(finalised.map((c) => c.customer_id));
      const pinnedUsers = new Set([
        ...(staleCustomers ?? [])
          .filter((c) => pinnedCustomers.has(c.id))
          .map((c) => c.auth_user_id as string),
        ...finalised.map((c) => c.optometrist_id).filter((id) => staleIds.includes(id)),
      ]);
      console.warn(
        `global-teardown: keeping ${pinnedUsers.size} @optex-test.local user(s) tied to a ` +
          `finalised clinic consultation, which cannot be deleted (migration 0065): ` +
          [...pinnedUsers].join(', '),
      );
      customerIds = customerIds.filter((id) => !pinnedCustomers.has(id));
      staleIds.splice(0, staleIds.length, ...staleIds.filter((id) => !pinnedUsers.has(id)));
    }

    const draftIds = consultations.filter((c) => c.status !== 'finalised').map((c) => c.id);
    if (draftIds.length) {
      const { error: rxError } = await db
        .from('prescriptions')
        .delete()
        .in('consultation_id', draftIds);
      if (rxError) throw rxError;
      const { error: draftError } = await db.from('consultations').delete().in('id', draftIds);
      if (draftError) throw draftError;
    }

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
