/**
 * Wave 4: branch closures / public holidays (migration 0087) and editable
 * policy text (`content_blocks`, migration 0088).
 */

// ─── Closures ──────────────────────────────────────────────────────────────

/** A closure on the date asked for in `GET /appointments/slots`. */
export interface SlotClosure {
  reason: string;
  /** HH:MM; null = all day. */
  start: string | null;
  end: string | null;
  /** True for an all-branch closure (public holiday). */
  allBranches: boolean;
}

/** A row of `GET /admin/appointment-closures`. */
export interface BranchClosure {
  id: string;
  /** null = every branch. */
  branchId: string | null;
  branchName: string | null;
  /** YYYY-MM-DD (Nairobi). */
  date: string;
  /** HH:MM, or null for an all-day closure. */
  startTime: string | null;
  endTime: string | null;
  reason: string;
  createdAt: string;
}

/** Body for `POST /admin/appointment-closures`. Omit both times for all day. */
export interface CreateBranchClosureInput {
  /** Omit or null for every branch (unscoped Super Admin only → 403 `CLOSURE_SCOPE`). */
  branchId?: string | null;
  date: string;
  startTime?: string | null;
  endTime?: string | null;
  reason: string;
}

export interface BranchClosureQuery {
  /** Default: today (Nairobi). */
  from?: string;
  to?: string;
}

/** Error codes from the closures endpoints and from booking a closed slot. */
export const CLOSURE_ERROR_CODES = {
  SCOPE: 'CLOSURE_SCOPE',
  INVALID: 'INVALID_CLOSURE',
  /** `POST /appointments` (and reschedules) for a slot inside a closure. */
  BRANCH_CLOSED: 'BRANCH_CLOSED',
} as const;

/** `api.admin.closures` — read `appointments.read`, write `appointments.settings`. */
export interface AdminClosuresApi {
  list: (query?: BranchClosureQuery) => Promise<BranchClosure[]>;
  create: (input: CreateBranchClosureInput) => Promise<BranchClosure>;
  /** 204. */
  remove: (id: string) => Promise<void>;
}

// ─── Content blocks ────────────────────────────────────────────────────────

export const CONTENT_BLOCK_KEYS = ['returns', 'warranty', 'delivery_notes', 'faq_extra'] as const;
export type ContentBlockKey = (typeof CONTENT_BLOCK_KEYS)[number];

/** Empty `markdown` = the page shows its built-in copy. */
export interface ContentBlock {
  key: ContentBlockKey;
  markdown: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** `api.content` (public). */
export interface ContentApi {
  /** `GET /content-blocks` — every key, always. */
  list: () => Promise<ContentBlock[]>;
  /** `GET /content-blocks/:key` */
  get: (key: ContentBlockKey) => Promise<ContentBlock>;
}

/** `api.admin.contentBlocks` — permission `content.write`. */
export interface AdminContentBlocksApi {
  list: () => Promise<ContentBlock[]>;
  /** `PUT /admin/content-blocks/:key` (audit-logged). */
  update: (key: ContentBlockKey, markdown: string) => Promise<ContentBlock>;
}

// ─── Factories ─────────────────────────────────────────────────────────────

type Requester = <T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | number | boolean | null | undefined>;
  },
) => Promise<T>;

export function createAdminClosuresApi(request: Requester): AdminClosuresApi {
  return {
    list: (query) =>
      request<BranchClosure[]>('/admin/appointment-closures', {
        query: query as Record<string, string | undefined> | undefined,
      }),
    create: (input) =>
      request<BranchClosure>('/admin/appointment-closures', { method: 'POST', body: input }),
    remove: (id) =>
      request<void>(`/admin/appointment-closures/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  };
}

export function createContentApi(request: Requester): ContentApi {
  return {
    list: () => request<ContentBlock[]>('/content-blocks'),
    get: (key) => request<ContentBlock>(`/content-blocks/${encodeURIComponent(key)}`),
  };
}

export function createAdminContentBlocksApi(request: Requester): AdminContentBlocksApi {
  return {
    list: () => request<ContentBlock[]>('/admin/content-blocks'),
    update: (key, markdown) =>
      request<ContentBlock>(`/admin/content-blocks/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: { markdown },
      }),
  };
}
