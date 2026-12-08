// SPEC-12 E — messaging: notification templates and push broadcast.

export type NotificationTemplateChannel = 'sms' | 'email' | 'push';

export interface NotificationTemplateVariable {
  name: string;
  description: string;
  sample: string;
}

/** One (key, channel). `subject` is the email subject or push title; null for SMS. */
export interface NotificationTemplate {
  key: string;
  channel: NotificationTemplateChannel;
  label: string;
  description: string;
  subject: string | null;
  body: string;
  defaultSubject: string | null;
  defaultBody: string;
  customised: boolean;
  variables: NotificationTemplateVariable[];
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface NotificationTemplateInput {
  subject?: string | null;
  body: string;
}

export interface NotificationTemplateProblem {
  field: 'subject' | 'body';
  code: 'unknown_variable' | 'too_long' | 'required';
  message: string;
  variables?: string[];
}

export interface NotificationTemplatePreview {
  subject: string | null;
  /** HTML for email, plain text otherwise. */
  body: string;
  /** Email only: the plain-text part. */
  text: string | null;
  length: number;
  /** SMS only. */
  segments: number | null;
  problems: NotificationTemplateProblem[];
}

export type PushBroadcastAudience = 'all' | 'branch';

export interface PushBroadcastInput {
  title: string;
  body: string;
  /** In-app path, e.g. `/offers` or `/products/<slug>`. */
  link?: string | null;
  audience: PushBroadcastAudience;
  /** Required when `audience` is `branch`. */
  branchId?: string | null;
}

export interface PushBroadcast {
  id: string;
  title: string;
  body: string;
  link: string | null;
  audience: PushBroadcastAudience;
  branchId: string | null;
  branchName: string | null;
  status: 'sending' | 'sent' | 'failed';
  devicesAttempted: number;
  devicesDelivered: number;
  error: string | null;
  createdBy: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/** `api.admin.notificationTemplates` — permission `notifications.templates`. */
export interface AdminNotificationTemplatesApi {
  /** `GET /admin/notification-templates` */
  list: () => Promise<NotificationTemplate[]>;
  /** `POST /admin/notification-templates/:key/:channel/preview` — never 400s on content. */
  preview: (
    key: string,
    channel: NotificationTemplateChannel,
    input: NotificationTemplateInput,
  ) => Promise<NotificationTemplatePreview>;
  /** `PUT /admin/notification-templates/:key/:channel` — 400 `TEMPLATE_INVALID`. */
  update: (
    key: string,
    channel: NotificationTemplateChannel,
    input: NotificationTemplateInput,
  ) => Promise<NotificationTemplate>;
}

/** `api.admin.pushBroadcasts` — permission `notifications.broadcast`. */
export interface AdminPushBroadcastsApi {
  /** `POST /admin/notifications/broadcast` — 202; 429 rate limit; 503 FCM not configured. */
  send: (input: PushBroadcastInput) => Promise<PushBroadcast>;
  /** `GET /admin/notifications/broadcasts` — 20 most recent. */
  list: () => Promise<PushBroadcast[]>;
}

type Requester = <T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
  },
) => Promise<T>;

const templatePath = (key: string, channel: NotificationTemplateChannel) =>
  `/admin/notification-templates/${encodeURIComponent(key)}/${encodeURIComponent(channel)}`;

export function createAdminNotificationTemplatesApi(
  request: Requester,
): AdminNotificationTemplatesApi {
  return {
    list: () => request<NotificationTemplate[]>('/admin/notification-templates'),
    preview: (key, channel, input) =>
      request<NotificationTemplatePreview>(`${templatePath(key, channel)}/preview`, {
        method: 'POST',
        body: input,
      }),
    update: (key, channel, input) =>
      request<NotificationTemplate>(templatePath(key, channel), { method: 'PUT', body: input }),
  };
}

export function createAdminPushBroadcastsApi(request: Requester): AdminPushBroadcastsApi {
  return {
    send: (input) =>
      request<PushBroadcast>('/admin/notifications/broadcast', { method: 'POST', body: input }),
    list: () => request<PushBroadcast[]>('/admin/notifications/broadcasts'),
  };
}
