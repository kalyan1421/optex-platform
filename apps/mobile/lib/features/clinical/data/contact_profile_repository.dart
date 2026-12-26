import '../../../core/network/api_client.dart';
import '../domain/clinical_json.dart';

/// Just enough of `GET /me` to pre-fill a clinical form.
///
/// Deliberately a local, minimal read rather than a dependency on the account
/// slice: pre-filling a name and phone number must never be able to break
/// because another feature reshaped its own profile model, and this slice has
/// no business knowing about addresses or profile editing.
class ContactProfile {
  const ContactProfile({this.fullName, this.phone, this.email});

  final String? fullName;
  final String? phone;
  final String? email;

  factory ContactProfile.fromJson(Map<String, dynamic> json) => ContactProfile(
    fullName: asText(json['full_name']),
    phone: asText(json['phone']),
    email: asText(json['email']),
  );
}

class ContactProfileRepository {
  const ContactProfileRepository(this._api);

  final ApiClient _api;

  /// The caller's profile. Throws when it cannot be read.
  ///
  /// Pre-fill is a convenience, so no screen waits for this or shows its
  /// failure; the customer can type the fields themselves. But "could not be
  /// read" is not "has no phone number": the booking wizard saves a number to
  /// an account that has none, and used to write over the real one.
  Future<ContactProfile> load() async =>
      ContactProfile.fromJson(await _api.get<Map<String, dynamic>>('/me'));
}
