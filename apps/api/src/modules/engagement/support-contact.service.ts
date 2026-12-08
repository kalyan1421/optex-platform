import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import type { SupportContactDto } from './dto/engagement.dto';
import { normalizeWhatsappNumber, whatsappNumberFromSetting } from './engagement-rules';

export const SETTING_WHATSAPP_NUMBER = 'support.whatsapp_number';

const DESCRIPTION =
  'WhatsApp click-to-chat number, digits only in international form (e.g. 254712345678). Empty = the WhatsApp button is hidden.';

/**
 * The WhatsApp click-to-chat number (SPEC-12 D, app setting from 0102).
 * Unset, unreadable or malformed all answer `{ whatsappNumber: null }`, which
 * hides the button on the storefront and in the app.
 */
@Injectable()
export class SupportContactService {
  private readonly logger = new Logger(SupportContactService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  async get(): Promise<SupportContactDto> {
    const { data, error } = await this.supabase.client
      .from('app_settings')
      .select('value')
      .eq('key', SETTING_WHATSAPP_NUMBER)
      .maybeSingle();
    if (error) throw toHttpException(error);
    return { whatsappNumber: whatsappNumberFromSetting(data?.value) };
  }

  async update(raw: string | null, actor: AuthUser): Promise<SupportContactDto> {
    let number: string | null = null;
    if (raw !== null && raw.trim() !== '') {
      number = normalizeWhatsappNumber(raw);
      if (!number) {
        throw new BadRequestException(
          'Enter a valid phone number, e.g. 0712 345 678 or +254 712 345 678',
        );
      }
    }
    const before = await this.get();
    const { error } = await this.supabase.client.from('app_settings').upsert(
      {
        key: SETTING_WHATSAPP_NUMBER,
        // "" rather than null: PostgREST writes a JSON null as SQL NULL, and
        // `app_settings.value` is NOT NULL.
        value: number ?? '',
        description: DESCRIPTION,
        updated_at: new Date().toISOString(),
        updated_by: actor.id,
      },
      { onConflict: 'key' },
    );
    if (error) throw toHttpException(error);
    const after = await this.get();
    await this.auditLog.record({
      actor,
      action: 'support_contact.update',
      resourceType: 'app_settings',
      resourceId: SETTING_WHATSAPP_NUMBER,
      before,
      after,
    });
    return after;
  }
}
