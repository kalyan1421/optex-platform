/**
 * @optex/api-client — typed client for the OPTEX NestJS API.
 *
 * Consumed by `apps/web` and `apps/admin`; doubles as the API contract.
 *
 * @example
 *   import { createApiClient } from '@optex/api-client';
 *
 *   const api = createApiClient({
 *     baseUrl: process.env.NEXT_PUBLIC_API_URL!,
 *     getAccessToken: () => supabase.auth.getSession().then((s) => s.data.session?.access_token ?? null),
 *   });
 *
 *   const { items } = await api.catalog.listProducts({ category: 'sunglasses' });
 */
export * from './client';
export * from './types';
export * from './admin-ops';
export * from './lenses';
export * from './reports-types';
export * from './clinic';
export * from './ops';
// SPEC-12 C
export * from './finance';
export * from './content-closures';
// SPEC-12 E
export * from './messaging';
// SPEC-12 D
export * from './engagement';
// SPEC-12 B
export * from './data-tools';
// SPEC-12 F
export * from './delivery-zones';
