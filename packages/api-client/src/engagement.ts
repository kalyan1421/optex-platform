// SPEC-12 D — content and engagement: testimonials (0102), the WhatsApp
// support number (app setting, 0102) and newsletter sign-ups (0103).

// ─── Testimonials ───────────────────────────────────────────────────────────

/** `GET /testimonials` — active only, in display order. Empty = hide the section. */
export interface Testimonial {
  id: string;
  name: string;
  location: string | null;
  quote: string;
  /** 1–5 */
  rating: number;
  /** https URL or a storefront path such as `/testimonials/jane.webp`. */
  photoUrl: string | null;
}

export interface AdminTestimonial extends Testimonial {
  active: boolean;
  /** Lower first. */
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTestimonialInput {
  name: string;
  location?: string | null;
  quote: string;
  rating?: number;
  photoUrl?: string | null;
  active?: boolean;
  sortOrder?: number;
}

export type UpdateTestimonialInput = Partial<CreateTestimonialInput>;

// ─── Newsletter ─────────────────────────────────────────────────────────────

export type NewsletterSource = 'web_footer' | 'mobile_app' | 'other';

export interface SubscribeNewsletterInput {
  email: string;
  source?: NewsletterSource;
}

/** The same answer whether the address was new, already listed or re-activated. */
export interface NewsletterAck {
  ok: true;
}

export type NewsletterStatusFilter = 'active' | 'unsubscribed' | 'all';

export interface AdminNewsletterQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  sortDir?: 'asc' | 'desc';
  /** Default `active`. */
  status?: NewsletterStatusFilter;
}

export interface NewsletterSubscriber {
  id: string;
  email: string;
  source: NewsletterSource;
  consentAt: string;
  unsubscribedAt: string | null;
  createdAt: string;
}

export interface PaginatedNewsletterSubscribers {
  data: NewsletterSubscriber[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// ─── Support contact ────────────────────────────────────────────────────────

/** `GET /support/contact` (also the mobile app's contract). */
export interface SupportContact {
  /** Digits only, international form (e.g. `254712345678`); null = hide WhatsApp. */
  whatsappNumber: string | null;
}

// ─── API groups ─────────────────────────────────────────────────────────────

/** `api.engagement` (public). */
export interface EngagementApi {
  /** `GET /testimonials` */
  testimonials: () => Promise<Testimonial[]>;
  /** `POST /newsletter` — 5/hour per caller (429 beyond). */
  subscribe: (input: SubscribeNewsletterInput) => Promise<NewsletterAck>;
  /** `GET /newsletter/unsubscribe?token=` — 404 for an unknown link. */
  unsubscribe: (token: string) => Promise<NewsletterAck>;
  /** `GET /support/contact` */
  supportContact: () => Promise<SupportContact>;
}

/** `api.admin.testimonials` — permission `content.write`. */
export interface AdminTestimonialsApi {
  list: () => Promise<AdminTestimonial[]>;
  create: (input: CreateTestimonialInput) => Promise<AdminTestimonial>;
  update: (id: string, input: UpdateTestimonialInput) => Promise<AdminTestimonial>;
  /** 204. */
  remove: (id: string) => Promise<void>;
}

/** `api.admin.newsletter` — permission `newsletter.read`. */
export interface AdminNewsletterApi {
  list: (query?: AdminNewsletterQuery) => Promise<PaginatedNewsletterSubscribers>;
  /** CSV (UTF-8 with BOM, max 10k rows), same filters as `list`. */
  exportCsv: (query?: AdminNewsletterQuery) => Promise<string>;
}

/** `api.admin.supportContact` — permission `content.write`. */
export interface AdminSupportContactApi {
  get: () => Promise<SupportContact>;
  /** Accepts local (`0712 345 678`) or international input; null or '' clears it. */
  update: (whatsappNumber: string | null) => Promise<SupportContact>;
}

// ─── Factories ──────────────────────────────────────────────────────────────

type Requester = <T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | number | boolean | null | undefined>;
    responseType?: 'json' | 'text';
  },
) => Promise<T>;

type Query = Record<string, string | number | boolean | null | undefined>;

export function createEngagementApi(request: Requester): EngagementApi {
  return {
    testimonials: () => request<Testimonial[]>('/testimonials'),
    subscribe: (input) => request<NewsletterAck>('/newsletter', { method: 'POST', body: input }),
    unsubscribe: (token) => request<NewsletterAck>('/newsletter/unsubscribe', { query: { token } }),
    supportContact: () => request<SupportContact>('/support/contact'),
  };
}

export function createAdminTestimonialsApi(request: Requester): AdminTestimonialsApi {
  return {
    list: () => request<AdminTestimonial[]>('/admin/testimonials'),
    create: (input) =>
      request<AdminTestimonial>('/admin/testimonials', { method: 'POST', body: input }),
    update: (id, input) =>
      request<AdminTestimonial>(`/admin/testimonials/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
      }),
    remove: (id) =>
      request<void>(`/admin/testimonials/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}

export function createAdminNewsletterApi(request: Requester): AdminNewsletterApi {
  return {
    list: (query) =>
      request<PaginatedNewsletterSubscribers>('/admin/newsletter-subscribers', {
        query: query as Query | undefined,
      }),
    exportCsv: (query) =>
      request<string>('/admin/newsletter-subscribers/export', {
        query: query as Query | undefined,
        responseType: 'text',
      }),
  };
}

export function createAdminSupportContactApi(request: Requester): AdminSupportContactApi {
  return {
    get: () => request<SupportContact>('/admin/support/contact'),
    update: (whatsappNumber) =>
      request<SupportContact>('/admin/support/contact', {
        method: 'PUT',
        body: { whatsappNumber },
      }),
  };
}
