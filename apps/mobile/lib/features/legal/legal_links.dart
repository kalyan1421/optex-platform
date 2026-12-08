import 'package:url_launcher/url_launcher.dart';

import '../../core/env/app_env.dart';
import '../../core/widgets/app_messenger.dart';

/// The public web pages the stores and the law expect the app to link to.
///
/// The text lives on the web app (one source of truth, editable without an
/// app release); the app only opens it.
enum LegalPage {
  privacy('Privacy policy', '/privacy'),
  terms('Terms of service', '/terms'),
  returns('Returns & refunds', '/returns'),
  delivery('Delivery information', '/delivery'),
  warranty('Warranty', '/warranty'),
  faq('Frequently asked questions', '/faq'),
  accountDeletion('Delete your account (web)', '/account-deletion');

  const LegalPage(this.label, this.path);

  final String label;
  final String path;

  Uri get uri => webUri(path);
}

/// [path] on the configured web origin. Tolerates a trailing slash on
/// `OPTEX_WEB_URL`.
Uri webUri(String path, {String base = AppEnv.webBaseUrl}) =>
    Uri.parse(resolveMediaUrl(path, base: base)!);

/// Opens [uri] in an in-app browser tab (Custom Tab / SFSafariViewController),
/// falling back to the external browser.
Future<void> openWebPage(Uri uri) async {
  try {
    if (await launchUrl(uri, mode: LaunchMode.inAppBrowserView)) return;
    if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
  } catch (_) {
    // Fall through to the message below.
  }
  showAppMessage(
    "Couldn't open ${uri.host}. Check your connection.",
    isError: true,
  );
}
