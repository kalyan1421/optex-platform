import { redirect } from 'next/navigation';

/**
 * `/orders` has no page of its own: order history is a section of /profile.
 * The mobile app's Orders tab is `/orders`, so a shared or typed link used to
 * land on a 404. Send it to the history instead (the profile page asks a
 * signed-out visitor to log in first).
 */
export default function OrdersIndex() {
  redirect('/profile#order-history');
}
