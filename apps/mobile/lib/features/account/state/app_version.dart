import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';

/// "Version 1.4.0 (52)" for the account footer, or null when the platform
/// cannot say (tests, an unusual embedder). A footer with no version line is
/// better than one that reads "unknown".
final FutureProvider<String?> appVersionProvider = FutureProvider<String?>((
  Ref ref,
) async {
  try {
    final PackageInfo info = await PackageInfo.fromPlatform();
    if (info.version.isEmpty) return null;
    return info.buildNumber.isEmpty
        ? 'Version ${info.version}'
        : 'Version ${info.version} (${info.buildNumber})';
  } catch (_) {
    return null;
  }
});
