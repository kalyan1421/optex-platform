import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import type { ClientChannel } from '../../common/client-info';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import {
  consentEnforced,
  currentConsent,
  needsConsent,
  type ConsentText,
  type ConsentType,
} from './consent-texts';

export interface ConsentStatus extends ConsentText {
  accepted: boolean;
  acceptedAt: string | null;
}

/**
 * Health-data consent (R5 follow-ups). Customers accept the current version
 * once; a new version asks again. Rows live in `consents` (0084) and survive
 * account deletion anonymised — see that migration for why.
 */
@Injectable()
export class ConsentsService {
  constructor(private readonly supabase: SupabaseService) {}

  private get db() {
    return this.supabase.client;
  }

  async status(user: AuthUser, type: ConsentType): Promise<ConsentStatus> {
    const current = currentConsent(type);
    const customerId = await this.customerId(user, false);
    if (!customerId) return { ...current, accepted: false, acceptedAt: null };
    const { data, error } = await this.db
      .from('consents')
      .select('version, accepted_at')
      .eq('customer_id', customerId)
      .eq('consent_type', type)
      .returns<{ version: string; accepted_at: string }[]>();
    if (error) throw toHttpException(error);
    const rows = data ?? [];
    const hit = rows.find((r) => r.version === current.version);
    return {
      ...current,
      accepted: !needsConsent(
        type,
        rows.map((r) => r.version),
      ),
      acceptedAt: hit?.accepted_at ?? null,
    };
  }

  async accept(
    user: AuthUser,
    type: ConsentType,
    version: string,
    source: ClientChannel,
  ): Promise<ConsentStatus> {
    const current = currentConsent(type);
    if (version !== current.version) {
      // The client showed an older (or unknown) wording; make it re-fetch.
      throw new ConflictException({
        code: 'CONSENT_VERSION_OUTDATED',
        message: 'The consent text has changed. Please read the current version.',
        currentVersion: current.version,
      });
    }
    const customerId = await this.customerId(user, true);
    const { error } = await this.db
      .from('consents')
      .upsert(
        { customer_id: customerId, consent_type: type, version, source },
        { onConflict: 'customer_id,consent_type,version', ignoreDuplicates: true },
      );
    if (error) throw toHttpException(error);
    return this.status(user, type);
  }

  /**
   * Refuses a health-data action (booking, prescription upload) without the
   * current consent — only when `HEALTH_CONSENT_REQUIRED=true`. Off by default
   * so app builds released before the consent screen keep working; the web
   * and mobile clients ask for consent regardless.
   */
  async assertHealthConsent(user: AuthUser): Promise<void> {
    if (!consentEnforced()) return;
    const status = await this.status(user, 'health_data');
    if (!status.accepted) {
      throw new ForbiddenException({
        code: 'CONSENT_REQUIRED',
        message: 'Please accept the health-data consent first.',
        version: status.version,
      });
    }
  }

  private async customerId(user: AuthUser, create: boolean): Promise<string | null> {
    const { data, error } = await this.db
      .from('customers')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle<{ id: string }>();
    if (error) throw toHttpException(error);
    if (data || !create) return data?.id ?? null;
    const { data: created, error: createError } = await this.db
      .from('customers')
      .insert({ auth_user_id: user.id, email: user.email ?? null })
      .select('id')
      .single<{ id: string }>();
    if (createError) throw toHttpException(createError);
    return created.id;
  }
}
