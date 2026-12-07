import {
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { toHttpException } from '../../common/supabase-error';
import { AuditLogService } from '../audit-log/audit-log.service';
import { SupabaseService } from '../../supabase/supabase.service';
import type { AuthUser } from '../../auth/auth-user';
import type { MeProfileDto } from './dto/me-profile.dto';
import type { UpdateMeDto } from './dto/update-me.dto';

/**
 * True for any staff role (`app_metadata.role`, server-set). Customers carry
 * no role or `customer`.
 */
export function isStaffRole(role: string | undefined | null): boolean {
  const r = role?.trim();
  return !!r && r !== 'customer';
}

/** Columns selected from `customers` for the `me` endpoints. */
const PROFILE_COLUMNS = 'id, auth_user_id, full_name, email, phone, created_at';

/** Raw `customers` row shape we read back. */
interface CustomerRow {
  id: string;
  auth_user_id: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  created_at: string;
}

/**
 * Account ("me") domain logic. All access is scoped to the caller's own
 * `customers` row, which is linked to the auth user via `auth_user_id`
 * (see `0004_customers_trigger.sql`). The service-role client bypasses RLS,
 * so scoping is enforced here in code by always filtering on `user.id`.
 */
@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  /**
   * C1 — account deletion (`POST /api/me/delete`).
   *
   * RETENTION RATIONALE (Kenya Data Protection Act 2019 s.40 right to erasure,
   * balanced against s.39 retention for a lawful purpose):
   *   - ERASED: name, email, phone, addresses, cart, wishlist, device tokens,
   *     in-app notifications, eye records, prescription uploads not attached
   *     to an order (rows AND files), appointment contact details, and the
   *     Supabase sign-in itself.
   *   - KEPT, de-identified: orders, order lines and payment transactions.
   *     These are sales/tax records the business must keep (KRA: five years,
   *     Tax Procedures Act 2015 s.23) and its own ledger. Delivery contact and
   *     payer phone are stripped from them; city/county and amounts remain.
   *     Reviews remain, attributed to "Deleted customer".
   *   - KEPT, anonymised: health-data consent records (`consents`, 0084).
   *     `customer_id` is cleared and `anonymised_at` stamped, but the type,
   *     version and time of acceptance stay. The Data Protection Act 2019
   *     s.32 puts the burden of proving consent on us, and the processing it
   *     covered (consultations, issued prescriptions) did happen; a record
   *     that "someone accepted version X at time T" keeps that proof while
   *     identifying no one. Issued-prescription PDFs are removed with the
   *     uploaded files (the RPC returns both paths since 0084).
   * The database half is one transaction (`delete_customer_account`, 0046);
   * see that migration for the exact list.
   *
   * ORDER OF OPERATIONS. Database first, then storage, then the auth user.
   * If the auth deletion fails the personal data is already gone and the
   * customer row is unlinked (`auth_user_id` cleared), so a retry — which
   * finds no customer row — simply deletes the sign-in. Idempotent.
   *
   * Refused with 409 `OPEN_ORDERS` while an order is awaiting payment or being
   * fulfilled: the customer must stay reachable until it is settled.
   */
  async deleteAccount(user: AuthUser): Promise<void> {
    // Review fix (b7debde #9): self-service deletion is for customers. A staff
    // sign-in is managed through the staff directory (deactivation keeps the
    // audit trail attributable); deleting it here would orphan audit_log
    // actors and could remove the last Super Admin.
    if (isStaffRole(user.role)) {
      throw new ForbiddenException({
        code: 'STAFF_ACCOUNT',
        message:
          'Staff accounts cannot be deleted here. Ask a Super Admin to deactivate it from Staff.',
      });
    }
    const { data: customer, error: readError } = await this.supabase.client
      .from('customers')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle<{ id: string }>();
    if (readError) throw toHttpException(readError);

    let prescriptionFiles: string[] = [];
    if (customer) {
      const { data, error } = await this.supabase.client.rpc('delete_customer_account', {
        p_customer_id: customer.id,
      });
      if (error) {
        if (error.message?.includes('open_orders')) {
          throw new ConflictException({
            code: 'OPEN_ORDERS',
            message:
              'You have orders that are still awaiting payment or on their way. Your account can be ' +
              'deleted once they are delivered or cancelled.',
          });
        }
        throw toHttpException(error);
      }
      const files = (data as { prescription_files?: unknown } | null)?.prescription_files;
      prescriptionFiles = Array.isArray(files)
        ? files.filter((f): f is string => typeof f === 'string')
        : [];
    }

    if (prescriptionFiles.length > 0) {
      const { error } = await this.supabase.client.storage
        .from('prescriptions')
        .remove(prescriptionFiles);
      if (error) {
        // The rows are gone and the files are private, unlisted and named by
        // a now-anonymous customer id; log for manual cleanup, don't fail.
        this.logger.error(
          `Account deletion: could not remove ${prescriptionFiles.length} prescription file(s) for customer ${customer?.id}: ${error.message}`,
        );
      }
    }

    // Recorded before the sign-in disappears (audit_log.actor_user_id is
    // ON DELETE SET NULL, so the row survives with a null actor afterwards).
    await this.auditLog.record({
      actor: { id: user.id, role: user.role ?? 'customer' },
      action: 'account.delete',
      resourceType: 'customers',
      resourceId: customer?.id ?? user.id,
      metadata: {
        prescriptionFilesRemoved: prescriptionFiles.length,
        hadCustomerRow: Boolean(customer),
      },
    });

    const { error: authError } = await this.supabase.client.auth.admin.deleteUser(user.id);
    if (authError && !/not.?found/i.test(authError.message ?? '')) {
      this.logger.error(`Account deletion: auth user ${user.id} not deleted: ${authError.message}`);
      throw new ServiceUnavailableException(
        'Your data has been removed, but we could not finish closing your sign-in. Please try again.',
      );
    }
  }

  /**
   * Returns the caller's profile. If the `customers` row hasn't been created
   * yet (trigger lag, or pre-trigger user), falls back to the token identity.
   */
  async getProfile(user: AuthUser): Promise<MeProfileDto> {
    const row = await this.findByAuthUserId(user.id);

    if (!row) {
      return {
        id: user.id,
        email: user.email ?? null,
        full_name: null,
        phone: null,
        has_profile: false,
      };
    }

    return this.toDto(user, row);
  }

  /**
   * Updates only the editable columns (`full_name`, `phone`) on the caller's
   * own `customers` row, scoped by `auth_user_id`. If no row exists yet, one is
   * created for the caller so the update is not silently lost.
   */
  async updateProfile(user: AuthUser, dto: UpdateMeDto): Promise<MeProfileDto> {
    const existing = await this.findByAuthUserId(user.id);

    // Strip undefined so we never overwrite columns the caller didn't send.
    const patch: { full_name?: string | null; phone?: string | null } = {};
    if (dto.full_name !== undefined) patch.full_name = dto.full_name;
    if (dto.phone !== undefined) patch.phone = dto.phone;

    if (!existing) {
      const { data, error } = await this.supabase.client
        .from('customers')
        .insert({
          auth_user_id: user.id,
          email: user.email ?? null,
          ...patch,
        })
        .select(PROFILE_COLUMNS)
        .single<CustomerRow>();

      if (error || !data) {
        throw new InternalServerErrorException('Failed to create profile');
      }
      return this.toDto(user, data);
    }

    const { data, error } = await this.supabase.client
      .from('customers')
      .update(patch)
      .eq('auth_user_id', user.id)
      .select(PROFILE_COLUMNS)
      .single<CustomerRow>();

    if (error || !data) {
      throw new InternalServerErrorException('Failed to update profile');
    }

    return this.toDto(user, data);
  }

  /** Fetches the caller's `customers` row by auth user id, or null if none. */
  private async findByAuthUserId(authUserId: string): Promise<CustomerRow | null> {
    const { data, error } = await this.supabase.client
      .from('customers')
      .select(PROFILE_COLUMNS)
      .eq('auth_user_id', authUserId)
      .maybeSingle<CustomerRow>();

    if (error) {
      throw new InternalServerErrorException('Failed to load profile');
    }

    return data ?? null;
  }

  /** Maps a `customers` row to the public `MeProfileDto`. */
  private toDto(user: AuthUser, row: CustomerRow): MeProfileDto {
    return {
      // Prefer the stable auth identity for `id` so callers always key on the
      // same value the token carries, regardless of the customers PK.
      id: user.id,
      email: row.email ?? user.email ?? null,
      full_name: row.full_name,
      phone: row.phone,
      has_profile: true,
    };
  }
}
