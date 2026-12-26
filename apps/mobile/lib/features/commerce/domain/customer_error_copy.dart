import '../../../core/network/api_exception.dart';

/// Customer-facing copy for the stable API error codes a shopper can hit
/// (contract C7), mirroring `apps/web/lib/errors.js`. Branch on `code`, never
/// on message text. Payment codes with order-specific wording stay in
/// `paymentErrorCopy`.
const Map<String, String> _copy = <String, String>{
  'PROMO_CODES_DISABLED': 'Promo codes are not available right now.',
  'LENS_OPTION_UNAVAILABLE':
      'A lens option you picked is no longer offered. Use "Change lenses" '
      'to choose again.',
  'LENS_COATINGS_NEED_LENS':
      'Lens coatings need a lens. Choose a lens type or remove the coatings.',
  'PRESCRIPTION_REQUIRED':
      'These lenses need a prescription. Pick a saved one, upload one, or '
      'choose to send it later.',
  'PRESCRIPTION_NOT_FOUND':
      'We could not find that prescription on your account. Please choose '
      'another or upload it again.',
  'PICKUP_UNAVAILABLE':
      'Branch pickup is not available right now. Please choose home delivery.',
  'COD_DISABLED':
      'Cash on delivery is not available right now. Please pay with M-Pesa '
      'or card.',
  'STAFF_ACCOUNT':
      'This is a staff account. Please use a personal customer account to '
      'shop.',
  'AUTH_RATE_LIMITED': 'Too many attempts. Please wait a minute and try again.',
  'ALREADY_PAID': 'This order has already been paid.',
};

/// Our copy for [code], or null to use the server's message.
String? customerCopyForCode(String? code) => code == null ? null : _copy[code];

/// One sentence for any failed customer-side call.
String customerErrorCopy(ApiException e) =>
    customerCopyForCode(e.code) ?? e.message;

/// [customerErrorCopy] for an add that goes out under a request id: when it may
/// have worked although it failed, says that trying again is safe.
String addErrorCopy(ApiException e) => e.outcomeUnknown
    ? '${customerErrorCopy(e)} Trying again will not add it twice.'
    : customerErrorCopy(e);
