import 'dart:convert';

/// Mirrors `AuthUserView` in `apps/api/src/modules/auth/dto/auth-views.ts`.
///
/// Every field except `id` is nullable server-side, and a social signup really
/// can arrive without a name, so nothing here is made non-null for convenience.
class AuthUser {
  const AuthUser({
    required this.id,
    this.email,
    this.fullName,
    this.role,
    this.branchId,
    this.permissions = const <String>[],
  });

  final String id;
  final String? email;
  final String? fullName;

  /// Staff role from `app_metadata.role`. **Null for every customer**, which is
  /// the normal case in this app — customers are not in `staff_users` at all.
  final String? role;
  final String? branchId;

  /// Only `GET /auth/me` populates this; login/signup/refresh return the
  /// slimmer `AuthUserView`.
  final List<String> permissions;

  /// A display name that never renders as "null". Falls back to the local part
  /// of the email, then to a neutral label.
  String get displayName {
    if (fullName != null && fullName!.trim().isNotEmpty) {
      return fullName!.trim();
    }
    final String? mail = email;
    if (mail != null && mail.contains('@')) return mail.split('@').first;
    return 'There';
  }

  /// The customer an access token was issued to, read from the token itself.
  ///
  /// Lets the app know who is signed in the moment it starts, with no call to
  /// the server. For display and for keeping one customer's data apart from
  /// another's on this phone only: the server checks every token itself.
  /// Null when [token] is not a token we can read.
  static AuthUser? fromAccessToken(String? token) {
    final List<String> parts = (token ?? '').split('.');
    if (parts.length != 3) return null;
    try {
      final Object? claims = jsonDecode(
        utf8.decode(base64Url.decode(base64Url.normalize(parts[1]))),
      );
      if (claims is! Map<String, dynamic>) return null;
      final Object? id = claims['sub'];
      if (id is! String || id.isEmpty) return null;
      final Object? meta = claims['user_metadata'];
      final Object? name = meta is Map ? meta['full_name'] : null;
      final Object? email = claims['email'];
      return AuthUser(
        id: id,
        email: email is String && email.isNotEmpty ? email : null,
        fullName: name is String ? name : null,
      );
    } on FormatException {
      return null;
    }
  }

  /// [newer], keeping what it leaves out. `GET /auth/me` never sends a name.
  AuthUser updatedWith(AuthUser newer) => AuthUser(
    id: newer.id,
    email: newer.email ?? email,
    fullName: newer.fullName ?? fullName,
    role: newer.role,
    branchId: newer.branchId,
    permissions: newer.permissions,
  );

  factory AuthUser.fromJson(Map<String, dynamic> json) => AuthUser(
    id: json['id'] as String,
    email: json['email'] as String?,
    fullName: json['fullName'] as String?,
    role: json['role'] as String?,
    branchId: json['branchId'] as String?,
    permissions:
        (json['permissions'] as List<dynamic>?)
            ?.map((dynamic e) => e.toString())
            .toList() ??
        const <String>[],
  );
}

/// Mirrors `SessionView`.
class AuthSession {
  const AuthSession({
    required this.accessToken,
    required this.refreshToken,
    required this.expiresIn,
  });

  final String accessToken;
  final String refreshToken;
  final int expiresIn;

  factory AuthSession.fromJson(Map<String, dynamic> json) => AuthSession(
    accessToken: json['accessToken'] as String,
    refreshToken: json['refreshToken'] as String,
    expiresIn: (json['expiresIn'] as num?)?.toInt() ?? 3600,
  );
}

/// Mirrors `AuthResult`.
///
/// [session] is null in exactly one case: signup when email confirmation is
/// enabled. The UI must handle it as "check your inbox", not as a failure.
class AuthResult {
  const AuthResult({required this.user, this.session});

  final AuthUser user;
  final AuthSession? session;

  bool get needsEmailConfirmation => session == null;

  factory AuthResult.fromJson(Map<String, dynamic> json) => AuthResult(
    user: AuthUser.fromJson(json['user'] as Map<String, dynamic>),
    session: json['session'] == null
        ? null
        : AuthSession.fromJson(json['session'] as Map<String, dynamic>),
  );
}
