import { Injectable, Logger, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import {
  MPESA_BASE_URL,
  PROVIDER_AUTH_TIMEOUT_MS,
  PROVIDER_SUBMIT_TIMEOUT_MS,
  darajaTimestamp,
  isProd,
  providerEnvironment,
  sandboxInProductionWarning,
  type ProviderEnvironment,
} from './payments.constants';
import {
  MpesaPushRefusedException,
  PaymentProviderUnavailableException,
  PaymentStatusUnavailableException,
} from './payment-errors';

/**
 * The STK push may have reached the handset even though we never got a clean
 * answer: the request timed out or the connection dropped, Daraja's gateway
 * returned a 5xx, or a 2xx came back with nothing we can read.
 *
 * Distinct from every other failure here, all of which happen BEFORE the push
 * leaves (missing credentials, a failed token fetch) or after Daraja has said no
 * in so many words (a 4xx, or a non-zero `ResponseCode`), and so prove that
 * nothing was sent. That distinction decides whether `PaymentsService` may free
 * the order for an immediate retry or must leave it claimed until the claim
 * expires — releasing here would let a customer who has a live prompt ask for a
 * second (SPEC-11 B-7).
 *
 * The message is the customer's: it tells them the truth and the way out.
 */
export class MpesaPushOutcomeUnknownException extends ServiceUnavailableException {
  constructor() {
    super({
      code: 'PAYMENT_OUTCOME_UNKNOWN',
      message:
        "We couldn't confirm that the M-Pesa prompt was sent. If it appears on your phone, " +
        'enter your M-Pesa PIN to complete payment; otherwise please try again in a minute.',
    });
  }
}

/** Cached Daraja OAuth token + its absolute expiry (epoch ms). */
interface CachedToken {
  token: string;
  expiresAt: number;
}

/** Shape of a Daraja STK push initiation request. */
export interface StkPushParams {
  /** Amount in KES (whole shillings — Daraja rounds; we send an integer). */
  amount: number;
  /** Payer MSISDN, already normalized to `2547XXXXXXXX`. */
  phone: string;
  /** Goes into AccountReference (max 12 chars) — the order number. */
  accountReference: string;
  /** Shown to the payer on their handset. */
  transactionDesc: string;
}

/** Parsed STK push initiation response from Daraja. */
export interface StkPushResponse {
  MerchantRequestID: string;
  CheckoutRequestID: string;
  ResponseCode: string;
  ResponseDescription: string;
  CustomerMessage: string;
}

/** Parsed STK query response from Daraja. */
export interface StkQueryResponse {
  ResponseCode?: string;
  ResponseDescription?: string;
  MerchantRequestID?: string;
  CheckoutRequestID?: string;
  ResultCode?: string;
  ResultDesc?: string;
}

/**
 * Safaricom Daraja (M-Pesa) client.
 *
 * MISSING-CREDS CONTRACT: the constructor never touches the network and never
 * throws. Every method that needs credentials calls `requireCreds()` which
 * throws `PaymentProviderUnavailableException` at call time
 * when any required key is empty — so the app boots + serves other modules
 * without M-Pesa creds, and only the M-Pesa endpoints fail (cleanly).
 *
 * Exported by `PaymentsModule` so the upcoming Cron module can reuse this Daraja
 * client (OAuth + `stkQuery`) for unattended status polling.
 */
/**
 * How long a mock STK push stays "pending" before `stkQuery` starts reporting
 * it as paid. Real Daraja push→confirm rarely resolves in under a couple of
 * seconds — mirroring that (rather than resolving instantly) is what lets the
 * checkout page's own polling UI ("waiting for STK confirmation…") actually
 * be exercised locally, not skipped past.
 */
const MOCK_PENDING_MS = 4000;

/** Prefix on every mock CheckoutRequestID — unmistakable in logs, the DB, and
 *  on a support call, so a simulated payment can never be read as a real
 *  Safaricom reference. */
const MOCK_ID_PREFIX = 'ws_CO_MOCK';

@Injectable()
export class MpesaService implements OnModuleInit {
  private readonly logger = new Logger(MpesaService.name);
  private tokenCache: CachedToken | null = null;
  /** CheckoutRequestID → when the mock push was initiated (epoch ms). Purely
   *  in-memory bookkeeping for `isMockMode()`; a server restart mid-test just
   *  means that one simulated push resets, which is fine for local testing. */
  private readonly mockPending = new Map<string, number>();

  constructor(private readonly config: ConfigService<Env, true>) {}

  onModuleInit(): void {
    if (isProd(this.config.get('NODE_ENV', { infer: true })) && this.environment() === 'sandbox') {
      this.logger.warn(sandboxInProductionWarning('M-Pesa', 'MPESA_ENV'));
    }
  }

  /** True when every credential needed to talk to Daraja is present. */
  isConfigured(): boolean {
    return Boolean(
      this.config.get('MPESA_CONSUMER_KEY', { infer: true }) &&
        this.config.get('MPESA_CONSUMER_SECRET', { infer: true }) &&
        this.config.get('MPESA_SHORTCODE', { infer: true }) &&
        this.config.get('MPESA_PASSKEY', { infer: true }),
    );
  }

  /**
   * True when `stkPush`/`stkQuery` should simulate Daraja instead of calling
   * it — no real credentials, no public callback URL, no Safaricom sandbox
   * account required. Explicit opt-in (`MPESA_MOCK_MODE=true`) rather than an
   * automatic fallback whenever creds are missing, so a genuinely
   * misconfigured deployment still fails loudly instead of silently faking
   * payments. Gated on environment as well as the flag — `envSchema`'s
   * `superRefine` separately refuses to boot in production without real
   * Daraja credentials, so this is defense in depth, not the only guard.
   */
  private isMockMode(): boolean {
    const nodeEnv = this.config.get('NODE_ENV', { infer: true });
    return !isProd(nodeEnv) && this.config.get('MPESA_MOCK_MODE', { infer: true }) === 'true';
  }

  private requireCreds(): {
    consumerKey: string;
    consumerSecret: string;
    shortcode: string;
    passkey: string;
    callbackUrl: string | undefined;
  } {
    const consumerKey = this.config.get('MPESA_CONSUMER_KEY', { infer: true });
    const consumerSecret = this.config.get('MPESA_CONSUMER_SECRET', {
      infer: true,
    });
    const shortcode = this.config.get('MPESA_SHORTCODE', { infer: true });
    const passkey = this.config.get('MPESA_PASSKEY', { infer: true });
    const callbackUrl = this.config.get('MPESA_CALLBACK_URL', { infer: true });

    if (!consumerKey || !consumerSecret || !shortcode || !passkey) {
      throw new PaymentProviderUnavailableException('M-Pesa');
    }
    return { consumerKey, consumerSecret, shortcode, passkey, callbackUrl };
  }

  private environment(): ProviderEnvironment {
    return providerEnvironment(
      this.config.get('NODE_ENV', { infer: true }),
      this.config.get('MPESA_ENV', { infer: true }),
    );
  }

  private baseUrl(): string {
    return MPESA_BASE_URL[this.environment()];
  }

  /**
   * Returns a valid OAuth bearer token, reusing the cached one until ~60s
   * before expiry. Throws `ServiceUnavailableException` if creds are missing or
   * Daraja rejects the request.
   */
  async getAccessToken(): Promise<string> {
    const now = Date.now();
    if (this.tokenCache && this.tokenCache.expiresAt - 60_000 > now) {
      return this.tokenCache.token;
    }

    const { consumerKey, consumerSecret } = this.requireCreds();
    const basic = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl()}/oauth/v1/generate?grant_type=client_credentials`, {
        method: 'GET',
        headers: {
          Authorization: `Basic ${basic}`,
          Accept: 'application/json',
        },
        // Bounded so a payment request cannot outlive its claim (SPEC-11 B-7).
        signal: AbortSignal.timeout(PROVIDER_AUTH_TIMEOUT_MS),
      });
    } catch (e) {
      this.logger.error(`Daraja OAuth request threw: ${(e as Error).message}`);
      throw new PaymentProviderUnavailableException('M-Pesa');
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(`Daraja OAuth failed (${response.status}): ${detail}`);
      throw new PaymentProviderUnavailableException('M-Pesa');
    }

    const body = (await response.json()) as {
      access_token?: string;
      expires_in?: string | number;
    };
    if (!body.access_token) {
      throw new PaymentProviderUnavailableException('M-Pesa');
    }

    // M-5 FIX: guard against NaN — Number() of a non-numeric string produces NaN,
    // which would make every cache hit miss immediately (NaN arithmetic is always NaN).
    const parsedTtl = Number(body.expires_in);
    const ttlSeconds = Number.isFinite(parsedTtl) && parsedTtl > 0 ? parsedTtl : 3599;
    this.tokenCache = {
      token: body.access_token,
      expiresAt: now + ttlSeconds * 1000,
    };
    return body.access_token;
  }

  /**
   * Initiates an STK push (Lipa Na M-Pesa Online). Returns Daraja's
   * Merchant/CheckoutRequestID so the caller can persist them as the
   * idempotency anchor before the async callback arrives.
   */
  async stkPush(params: StkPushParams): Promise<StkPushResponse> {
    if (this.isMockMode()) {
      return this.mockStkPush();
    }

    const { shortcode, passkey, callbackUrl } = this.requireCreds();
    const transactionType =
      this.config.get('MPESA_TRANSACTION_TYPE', { infer: true }) ?? 'CustomerPayBillOnline';
    // PayBill: money lands on the shortcode itself. Buy Goods: `PartyB` is the
    // Till number, which may differ from the store number used to sign.
    const partyB =
      (transactionType === 'CustomerBuyGoodsOnline'
        ? this.config.get('MPESA_PARTY_B', { infer: true })
        : undefined) || shortcode;
    if (!callbackUrl) {
      this.logger.error('MPESA_CALLBACK_URL is empty — STK callback cannot be delivered');
      throw new PaymentProviderUnavailableException('M-Pesa');
    }

    const token = await this.getAccessToken();
    const timestamp = darajaTimestamp();
    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

    // Daraja rejects fractional amounts on the paybill rails; round to whole KES.
    const amount = Math.max(1, Math.round(params.amount));

    const payload = {
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: transactionType,
      Amount: amount,
      PartyA: params.phone,
      PartyB: partyB,
      PhoneNumber: params.phone,
      CallBackURL: callbackUrl,
      AccountReference: params.accountReference.slice(0, 12),
      TransactionDesc: params.transactionDesc.slice(0, 13),
    };

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl()}/mpesa/stkpush/v1/processrequest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        // Generous, but bounded: see PROVIDER_SUBMIT_TIMEOUT_MS.
        signal: AbortSignal.timeout(PROVIDER_SUBMIT_TIMEOUT_MS),
      });
    } catch (e) {
      // A timeout or a dropped connection says nothing about whether Daraja
      // accepted the request — the prompt may be on the handset already.
      this.logger.error(`Daraja STK push threw: ${(e as Error).message}`);
      throw new MpesaPushOutcomeUnknownException();
    }

    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok || body.ResponseCode !== '0') {
      const desc =
        (body.errorMessage as string) ??
        (body.ResponseDescription as string) ??
        `HTTP ${response.status}`;
      this.logger.error(`Daraja STK push rejected: ${desc}`);

      // Only an answer we actually understood proves nothing was sent. A 5xx
      // is a gateway failing, not Daraja declining; a 2xx with no ResponseCode
      // at all is a body we cannot read. Either may hide an accepted push.
      const mayHaveLanded =
        response.status >= 500 || (response.ok && body.ResponseCode === undefined);
      if (mayHaveLanded) throw new MpesaPushOutcomeUnknownException();

      throw new MpesaPushRefusedException();
    }

    return body as unknown as StkPushResponse;
  }

  /**
   * Queries the status of a previously-initiated STK push.
   * Daraja returns ResultCode `0` for success; non-zero (or `1032` for
   * cancelled, `1037` timeout, etc.) indicates failure.
   */
  async stkQuery(checkoutRequestId: string): Promise<StkQueryResponse> {
    if (this.isMockMode() && this.mockPending.has(checkoutRequestId)) {
      return this.mockStkQuery(checkoutRequestId);
    }

    const { shortcode, passkey } = this.requireCreds();
    const token = await this.getAccessToken();
    const timestamp = darajaTimestamp();
    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl()}/mpesa/stkpushquery/v1/query`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: shortcode,
          Password: password,
          Timestamp: timestamp,
          CheckoutRequestID: checkoutRequestId,
        }),
        // Not under a payment claim, but a hung query would still pin a cron
        // run or a customer's status poll indefinitely.
        signal: AbortSignal.timeout(PROVIDER_SUBMIT_TIMEOUT_MS),
      });
    } catch (e) {
      this.logger.error(`Daraja STK query threw: ${(e as Error).message}`);
      throw new PaymentStatusUnavailableException('M-Pesa');
    }

    const body = (await response.json().catch(() => ({}))) as StkQueryResponse;

    // Daraja returns 500 with errorCode 500.001.1001 while the push is still
    // "being processed" — surface the parsed body so the caller can treat it as
    // "still pending" rather than a hard failure.
    if (!response.ok && body.ResultCode === undefined) {
      const detail = JSON.stringify(body);
      this.logger.warn(`Daraja STK query non-OK (${response.status}): ${detail}`);
    }

    return body;
  }

  // ── Mock mode ────────────────────────────────────────────────────────────
  //
  // Simulates Daraja closely enough that everything downstream — the pending
  // `mpesa_transactions` row, the checkout page's polling loop, and
  // `PaymentsService.applyMpesaSuccess()` marking the order paid — runs
  // completely unmodified. Only the two network calls that would otherwise
  // reach Safaricom are faked; every other line of the real payment flow,
  // ownership checks included, still executes for real.

  private mockStkPush(): StkPushResponse {
    const checkoutRequestId = `${MOCK_ID_PREFIX}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.mockPending.set(checkoutRequestId, Date.now());
    this.logger.log(
      `MPESA_MOCK_MODE: simulating STK push (${checkoutRequestId}) — resolves in ~${MOCK_PENDING_MS / 1000}s`,
    );
    return {
      MerchantRequestID: `mock-${checkoutRequestId}`,
      CheckoutRequestID: checkoutRequestId,
      ResponseCode: '0',
      ResponseDescription: 'Success. Request accepted for processing',
      CustomerMessage:
        '[TEST MODE] Simulating M-Pesa — no real prompt was sent to your phone. This will confirm automatically in a few seconds.',
    };
  }

  private mockStkQuery(checkoutRequestId: string): StkQueryResponse {
    const startedAt = this.mockPending.get(checkoutRequestId) ?? Date.now();
    const stillPending = Date.now() - startedAt < MOCK_PENDING_MS;

    if (stillPending) {
      // Mirrors Daraja's real "still being processed" shape: no ResultCode at
      // all, which is exactly what `PaymentsService.queryMpesaStatus` already
      // treats as "not resolved yet, keep polling" for a genuine push.
      return {
        ResponseCode: '0',
        ResponseDescription: 'The service request is processed successfully.',
        MerchantRequestID: `mock-${checkoutRequestId}`,
        CheckoutRequestID: checkoutRequestId,
      };
    }

    // Resolved — clean up so this id isn't held in memory forever, and so a
    // second query after resolution takes the real-Daraja code path (moot in
    // practice: the transaction is FINAL by then and `applyMpesaSuccess` is
    // idempotent, but there's no reason to keep faking a closed request).
    this.mockPending.delete(checkoutRequestId);
    this.logger.log(`MPESA_MOCK_MODE: resolving ${checkoutRequestId} as paid`);
    return {
      ResponseCode: '0',
      ResponseDescription: 'The service request is processed successfully.',
      MerchantRequestID: `mock-${checkoutRequestId}`,
      CheckoutRequestID: checkoutRequestId,
      ResultCode: '0',
      ResultDesc: '[TEST MODE] The service request is processed successfully.',
    };
  }
}
