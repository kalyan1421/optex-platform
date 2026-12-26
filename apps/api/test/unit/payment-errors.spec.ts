import { MpesaPushOutcomeUnknownException } from '../../src/modules/payments/mpesa.service';
import {
  MpesaPushRefusedException,
  PaymentProviderUnavailableException,
  PaymentStatusUnavailableException,
} from '../../src/modules/payments/payment-errors';

/** What reaches a customer's screen when a payment provider lets us down. */
describe('payment provider faults', () => {
  const faults = [
    [new PaymentProviderUnavailableException('M-Pesa'), 'PAYMENT_NOT_STARTED'],
    [new PaymentProviderUnavailableException('Pesapal'), 'PAYMENT_NOT_STARTED'],
    [new MpesaPushRefusedException(), 'PAYMENT_NOT_STARTED'],
    [new MpesaPushOutcomeUnknownException(), 'PAYMENT_OUTCOME_UNKNOWN'],
    [new PaymentStatusUnavailableException('M-Pesa'), 'PAYMENT_STATUS_UNAVAILABLE'],
    [new PaymentStatusUnavailableException('Pesapal'), 'PAYMENT_STATUS_UNAVAILABLE'],
  ] as const;

  it.each(faults)('%s answers 503 with a stable code', (fault, code) => {
    expect(fault.getStatus()).toBe(503);
    expect(fault.getResponse()).toMatchObject({ code });
  });

  it.each(faults)('%s says nothing about how the shop is set up', (fault) => {
    const { message } = fault.getResponse() as { message: string };
    expect(message).not.toMatch(/configured|authentication|callback|IPN|STK|HTTP|submission/i);
    expect(message.endsWith('.')).toBe(true);
  });
});
