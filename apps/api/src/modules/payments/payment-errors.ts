import { ServiceUnavailableException } from '@nestjs/common';

/**
 * Faults on the payment provider's side, in words a customer can act on. The
 * storefront and the app both show a 503's message as it is, so these must
 * never say "authentication failed" or quote the provider: the real reason is
 * logged where it happens.
 *
 * The codes are part of the API contract (C7). Clients use them to decide
 * whether "nothing was charged" is a fact or a guess:
 *
 * - `PAYMENT_NOT_STARTED`: proven. The provider never accepted a payment.
 * - `PAYMENT_OUTCOME_UNKNOWN` (see `MpesaPushOutcomeUnknownException`): the
 *   prompt may be on the handset.
 * - `PAYMENT_STATUS_UNAVAILABLE`: says nothing about the money either way.
 */

/** The provider could not be used at all: not set up, or it refused our login. */
export class PaymentProviderUnavailableException extends ServiceUnavailableException {
  constructor(provider: 'M-Pesa' | 'Pesapal') {
    super({
      code: 'PAYMENT_NOT_STARTED',
      message:
        provider === 'M-Pesa'
          ? 'M-Pesa is not available just now. Please try again in a moment, or pay by card.'
          : 'Card payment is not available just now. Please try again in a moment, or pay with M-Pesa.',
    });
  }
}

/** Safaricom answered, and the answer was no. */
export class MpesaPushRefusedException extends ServiceUnavailableException {
  constructor() {
    super({
      code: 'PAYMENT_NOT_STARTED',
      message:
        'M-Pesa could not send a prompt to that number. Please check the number and try again, or pay by card.',
    });
  }
}

/** Asking how a payment went did not work. */
export class PaymentStatusUnavailableException extends ServiceUnavailableException {
  constructor(provider: 'M-Pesa' | 'Pesapal') {
    super({
      code: 'PAYMENT_STATUS_UNAVAILABLE',
      message: `We could not check your payment with ${provider} just now. Please try again in a moment.`,
    });
  }
}
