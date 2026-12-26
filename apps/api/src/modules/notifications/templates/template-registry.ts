/**
 * Built-in notification text (SPEC-12 E, migration 0104).
 *
 * Every customer-facing SMS, email and push/feed message the API sends is
 * listed here with the text that used to be hard-coded at its call site. The
 * migration seeds `notification_templates` with exactly this text, so editing
 * nothing changes nothing; `notification-templates.spec.ts` keeps the two in
 * step.
 *
 * This file is also the fallback: when a row is missing, the table is missing,
 * or the database cannot be read, the sender uses the text below.
 *
 * `variables` is the allow-list for the key — the values the calling code
 * actually supplies. Saving a template that names any other `{{variable}}` is
 * refused. `rawHtml` variables are pre-escaped HTML built by the API (the order
 * items table) and are inserted into email bodies without escaping again.
 *
 * Push templates are also the in-app feed entry: `subject` is the title.
 *
 * Out of scope (staff-facing, not customer messaging): the contact-form inbox
 * email, the low-stock alert and the weekly report digest.
 */

export const TEMPLATE_CHANNELS = ['sms', 'email', 'push'] as const;
export type TemplateChannel = (typeof TEMPLATE_CHANNELS)[number];

/** SMS longer than 3 segments (3 × 153 GSM-7 characters) is refused. */
export const MAX_SMS_LENGTH = 459;
/** FCM payload limits we clip to (see `fcm-message.ts`). */
export const MAX_PUSH_TITLE = 100;
export const MAX_PUSH_BODY = 240;
export const MAX_EMAIL_SUBJECT = 200;
export const MAX_EMAIL_BODY = 20_000;

export interface TemplateVariable {
  name: string;
  description: string;
  /** Used by the admin preview and by validation (SMS length). */
  sample: string;
  /** Pre-escaped HTML; inserted verbatim into email bodies. */
  rawHtml?: boolean;
}

export interface TemplateDefinition {
  key: string;
  /** What the message is, for the admin list. */
  label: string;
  /** When it is sent. */
  description: string;
  variables: TemplateVariable[];
  /** Built-in text per channel. `subject` is the email subject or push title. */
  channels: Partial<Record<TemplateChannel, { subject: string | null; body: string }>>;
}

// ─── Shared variables ────────────────────────────────────────────────────────

const ORDER_NUMBER: TemplateVariable = {
  name: 'order_number',
  description: 'Order number, e.g. OPX-20261209-0042',
  sample: 'OPX-20261209-0042',
};
const TOTAL: TemplateVariable = {
  name: 'total',
  description: 'Order total in KES with two decimals, e.g. 3500.00',
  sample: '3500.00',
};
const REASON: TemplateVariable = {
  name: 'reason',
  description:
    'The reason staff entered, with a leading space so it reads as a new sentence; empty when none was given',
  sample: ' The frame is out of stock.',
};
const DATE: TemplateVariable = {
  name: 'date',
  description: 'Appointment date, such as Tue 15 Dec 2026',
  sample: 'Tue 15 Dec 2026',
};
const TIME: TemplateVariable = {
  name: 'time',
  description: 'Appointment time, HH:MM (Nairobi)',
  sample: '10:30',
};

const t = (subject: string | null, body: string) => ({ subject, body });

// ─── Definitions ─────────────────────────────────────────────────────────────

export const TEMPLATE_DEFINITIONS: TemplateDefinition[] = [
  // ── Orders ──
  {
    key: 'order.placed',
    label: 'Order placed',
    description: 'In-app and push, right after checkout.',
    variables: [ORDER_NUMBER],
    channels: {
      push: t(
        'Order {{order_number}} placed',
        "We've received your order {{order_number}}. We'll update you as it's processed.",
      ),
    },
  },
  {
    key: 'order.confirmation',
    label: 'Order confirmation',
    description: 'SMS and email to the customer right after checkout.',
    variables: [
      ORDER_NUMBER,
      TOTAL,
      {
        name: 'items_rows',
        description: 'Email only: the item rows of the order table (HTML built by the system)',
        sample:
          '<tr><td>Classic Aviator</td><td>1</td><td>KES 3500.00</td></tr><tr><td>Blue-light lenses</td><td>1</td><td>KES 0.00</td></tr>',
        rawHtml: true,
      },
      { name: 'subtotal', description: 'Subtotal in KES', sample: '3017.24' },
      { name: 'discount', description: 'Discount in KES', sample: '0.00' },
      { name: 'vat', description: 'VAT (16%) in KES', sample: '482.76' },
      { name: 'shipping', description: 'Delivery fee in KES', sample: '0.00' },
    ],
    channels: {
      sms: t(
        null,
        "Optex: Order {{order_number}} • KES {{total}} received. We'll keep you posted. Asante!",
      ),
      email: t(
        'Optex order confirmation — {{order_number}}',
        [
          '<h2>Thank you for your order</h2>',
          '<p>Order number: <strong>{{order_number}}</strong></p>',
          '<table>',
          '  <thead><tr><th>Item</th><th>Qty</th><th>Total</th></tr></thead>',
          '  <tbody>{{items_rows}}</tbody>',
          '</table>',
          '<p>Subtotal: KES {{subtotal}}<br/>',
          '   Discount: KES {{discount}}<br/>',
          '   VAT (16%): KES {{vat}}<br/>',
          '   Shipping: KES {{shipping}}<br/>',
          '   <strong>Total: KES {{total}}</strong></p>',
        ].join('\n'),
      ),
    },
  },
  {
    key: 'order.status.received',
    label: 'Order: payment received (status)',
    description: 'In-app and push when staff move an order to Received.',
    variables: [ORDER_NUMBER],
    channels: {
      push: t(
        'Payment received for order {{order_number}}',
        "We've received payment for order {{order_number}} and it's queued for processing.",
      ),
    },
  },
  {
    key: 'order.status.processing',
    label: 'Order: processing',
    description: 'In-app and push when staff move an order to Processing.',
    variables: [ORDER_NUMBER],
    channels: {
      push: t(
        'Order {{order_number}} is being processed',
        'Order {{order_number}} is now being prepared.',
      ),
    },
  },
  {
    key: 'order.status.dispatched',
    label: 'Order: dispatched',
    description: 'SMS, email, in-app and push when staff mark an order dispatched.',
    variables: [ORDER_NUMBER],
    channels: {
      sms: t(null, 'Optex: your order {{order_number}} has been dispatched.'),
      email: t(
        'Optex order {{order_number}} dispatched',
        '<p>Good news — your order {{order_number}} has been dispatched.</p>',
      ),
      push: t(
        'Order {{order_number}} has been dispatched',
        'Order {{order_number}} is on its way to you.',
      ),
    },
  },
  {
    key: 'order.status.delivered',
    label: 'Order: delivered',
    description: 'SMS, email, in-app and push when staff mark an order delivered.',
    variables: [ORDER_NUMBER],
    channels: {
      sms: t(null, 'Optex: your order {{order_number}} has been delivered.'),
      email: t(
        'Optex order {{order_number}} delivered',
        '<p>Good news — your order {{order_number}} has been delivered.</p>',
      ),
      push: t(
        'Order {{order_number}} delivered',
        'Order {{order_number}} has been delivered. Enjoy!',
      ),
    },
  },
  {
    key: 'order.cancellation.approved',
    label: 'Cancellation request approved',
    description: "Sent when staff approve the customer's cancellation request.",
    variables: [ORDER_NUMBER],
    channels: {
      sms: t(null, 'Optex: Order {{order_number}} has been cancelled as you requested.'),
      email: t(
        'Your Optex order {{order_number}} has been cancelled',
        '<p>Order {{order_number}} has been cancelled as you requested.</p>',
      ),
      push: t(
        'Your Optex order {{order_number}} has been cancelled',
        'Order {{order_number}} has been cancelled as you requested.',
      ),
    },
  },
  {
    key: 'order.cancellation.direct',
    label: 'Order cancelled by the branch',
    description: 'Sent when staff cancel an order directly.',
    variables: [ORDER_NUMBER, REASON],
    channels: {
      sms: t(
        null,
        'Optex: Order {{order_number}} has been cancelled.{{reason}} Please call your branch if you have any questions.',
      ),
      email: t(
        'Your Optex order {{order_number}} has been cancelled',
        '<p>Order {{order_number}} has been cancelled.{{reason}} Please call your branch if you have any questions.</p>',
      ),
      push: t(
        'Your Optex order {{order_number}} has been cancelled',
        'Order {{order_number}} has been cancelled.{{reason}} Please call your branch if you have any questions.',
      ),
    },
  },
  {
    key: 'order.cancellation.declined',
    label: 'Cancellation request declined',
    description: "Sent when staff decline the customer's cancellation request.",
    variables: [ORDER_NUMBER, REASON],
    channels: {
      sms: t(
        null,
        'Optex: We could not cancel order {{order_number}}.{{reason}} Please call your branch if you would like to discuss it.',
      ),
      email: t(
        'About your cancellation request — {{order_number}}',
        '<p>We could not cancel order {{order_number}}.{{reason}} Please call your branch if you would like to discuss it.</p>',
      ),
      push: t(
        'About your cancellation request — {{order_number}}',
        'We could not cancel order {{order_number}}.{{reason}} Please call your branch if you would like to discuss it.',
      ),
    },
  },
  {
    key: 'order.expired',
    label: 'Unpaid order expired',
    description: 'In-app and push when an unpaid order is cancelled automatically.',
    variables: [
      ORDER_NUMBER,
      { name: 'ttl_minutes', description: 'Minutes allowed for payment', sample: '60' },
    ],
    channels: {
      push: t(
        'Order {{order_number}} cancelled',
        "We didn't receive payment for order {{order_number}} within {{ttl_minutes}} minutes, so it has been cancelled and the items released. You can place it again any time.",
      ),
    },
  },
  // ── Payments ──
  {
    key: 'payment.received',
    label: 'Payment received',
    description: 'SMS and email when an M-Pesa or Pesapal payment is confirmed.',
    variables: [
      ORDER_NUMBER,
      TOTAL,
      { name: 'provider', description: 'M-Pesa or Pesapal', sample: 'M-Pesa' },
      { name: 'reference', description: 'Payment reference', sample: 'SLK4H7XY2Q' },
    ],
    channels: {
      sms: t(
        null,
        'Optex: payment received for Order {{order_number}} • KES {{total}} via {{provider}}. Ref {{reference}}. Your order is being processed. Asante!',
      ),
      email: t(
        'Optex payment received — {{order_number}}',
        '<h2>Payment received</h2><p>Order {{order_number}} • KES {{total}}</p><p>Method: {{provider}}<br/>Reference: <strong>{{reference}}</strong></p><p>Your order is now being processed.</p>',
      ),
    },
  },
  // ── Appointments ──
  {
    key: 'appointment.booked',
    label: 'Appointment booked',
    description: 'SMS, in-app and push when a customer books an appointment.',
    variables: [DATE, TIME],
    channels: {
      sms: t(
        null,
        // The eye test is not free; it is paid at the branch (owner, 2026-12-10).
        'Your Optex Opticians appointment is booked for {{date}} at {{time}}. The eye test is paid at the branch.',
      ),
      push: t('Appointment booked', 'Your appointment is booked for {{date}} at {{time}}.'),
    },
  },
  {
    key: 'appointment.cancelled',
    label: 'Appointment cancelled by the customer',
    description: 'In-app and push when the customer cancels their own appointment.',
    variables: [],
    channels: {
      push: t('Appointment cancelled', 'Your appointment has been cancelled.'),
    },
  },
  {
    key: 'appointment.rescheduled',
    label: 'Appointment rescheduled by the customer',
    description: 'In-app and push when the customer moves their own appointment.',
    variables: [DATE, TIME],
    channels: {
      push: t(
        'Appointment rescheduled',
        'Your appointment has been moved to {{date}} at {{time}}.',
      ),
    },
  },
  {
    key: 'appointment.status.confirmed',
    label: 'Appointment confirmed',
    description: 'In-app and push when staff confirm an appointment.',
    variables: [],
    channels: { push: t('Appointment confirmed', 'Your appointment has been confirmed.') },
  },
  {
    key: 'appointment.status.rescheduled',
    label: 'Appointment rescheduled by the branch',
    description: 'In-app and push when staff reschedule an appointment.',
    variables: [],
    channels: {
      push: t(
        'Appointment rescheduled',
        'Your appointment time has changed — check the new date and time.',
      ),
    },
  },
  {
    key: 'appointment.status.cancelled',
    label: 'Appointment cancelled by the branch',
    description: 'In-app and push when staff cancel an appointment.',
    variables: [],
    channels: {
      push: t('Appointment cancelled', 'Your appointment has been cancelled by the branch.'),
    },
  },
  {
    key: 'appointment.status.no_show',
    label: 'Appointment missed',
    description: 'In-app and push when staff mark an appointment as not attended.',
    variables: [],
    channels: {
      push: t(
        'We missed you',
        'You were marked as not attending your appointment. Book a new time whenever suits you.',
      ),
    },
  },
  {
    key: 'appointment.status.completed',
    label: 'Appointment completed',
    description: 'In-app and push when staff mark an appointment complete.',
    variables: [],
    channels: {
      push: t(
        'Appointment completed',
        'Your appointment has been marked complete. Thanks for visiting Optex.',
      ),
    },
  },
  {
    key: 'appointment.reminder',
    label: 'Appointment reminder',
    description: 'SMS, in-app and push 24 hours and 1 hour before an appointment.',
    variables: [
      {
        name: 'greeting',
        description: 'The name on the booking followed by ", " — empty when there is no name',
        sample: 'Jane, ',
      },
      {
        name: 'lead',
        description: '"tomorrow" (24 h reminder) or "in about an hour" (1 h reminder)',
        sample: 'tomorrow',
      },
      { name: 'when', description: 'Date and time, e.g. Dec 15, 10:30', sample: 'Dec 15, 10:30' },
    ],
    channels: {
      sms: t(
        null,
        '{{greeting}}reminder: your Optex Opticians appointment is {{lead}} ({{when}} EAT). Reply or call us to reschedule. Asante!',
      ),
      push: t('Appointment reminder', 'Your appointment is {{lead}} ({{when}} EAT).'),
    },
  },
  // ── Offers ──
  {
    key: 'offer.new',
    label: 'New offer',
    description:
      'In-app and push to every customer when a promo banner with a headline is activated. A banner without a headline sends a fixed generic message.',
    variables: [
      { name: 'headline', description: 'The banner headline', sample: '20% off sunglasses' },
    ],
    channels: {
      push: t('{{headline}}', '{{headline}} — check it out.'),
    },
  },
];

const BY_KEY = new Map(TEMPLATE_DEFINITIONS.map((d) => [d.key, d]));

export function templateDefinition(key: string): TemplateDefinition | undefined {
  return BY_KEY.get(key);
}

/** Every (key, channel) pair that has built-in text. */
export function templatePairs(): Array<{ key: string; channel: TemplateChannel }> {
  return TEMPLATE_DEFINITIONS.flatMap((d) =>
    TEMPLATE_CHANNELS.filter((c) => d.channels[c]).map((channel) => ({ key: d.key, channel })),
  );
}

export function sampleVariables(def: TemplateDefinition): Record<string, string> {
  return Object.fromEntries(def.variables.map((v) => [v.name, v.sample]));
}
