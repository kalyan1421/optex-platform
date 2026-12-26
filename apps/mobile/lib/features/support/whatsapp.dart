import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/widgets/app_messenger.dart';

/// SPEC-12 F: the shop's WhatsApp support number, from the public
/// `GET /support/contact` → `{ whatsappNumber: string | null }`.
class SupportContactRepository {
  const SupportContactRepository(this._api);

  final ApiClient _api;

  /// The number, or null when it is not set. Errors propagate; the provider
  /// below turns them into "no button".
  Future<String?> whatsappNumber() async {
    final dynamic body = await _api.get<dynamic>(
      '/support/contact',
      auth: false,
    );
    return parseWhatsappNumber(body);
  }
}

/// Digits of a usable WhatsApp number from the endpoint's body, or null.
///
/// `wa.me` wants the international number with no `+`, spaces or dashes.
/// A Kenyan number written locally (`07…`/`01…`) is rewritten to `254…`.
/// Anything with fewer than 9 digits is treated as unset.
String? parseWhatsappNumber(dynamic body) {
  if (body is! Map) return null;
  final Object? raw = body['whatsappNumber'];
  if (raw is! String) return null;
  String digits = raw.replaceAll(RegExp(r'\D'), '');
  if (digits.length == 10 && digits.startsWith('0')) {
    digits = '254${digits.substring(1)}';
  }
  if (digits.length < 9) return null;
  return digits;
}

/// `https://wa.me/<digits>`, optionally with a prefilled message.
Uri whatsappUri(String digits, {String? text}) => Uri.https(
  'wa.me',
  '/$digits',
  text == null || text.isEmpty ? null : <String, String>{'text': text},
);

final Provider<SupportContactRepository> supportContactRepositoryProvider =
    Provider<SupportContactRepository>(
      (Ref ref) => SupportContactRepository(ref.watch(apiClientProvider)),
    );

/// The WhatsApp digits, or null when unset **or on any error** — the button
/// is an extra, never a reason for a screen to fail. Only a real answer is
/// kept: after a failure the next screen that shows the button asks again.
final FutureProvider<String?> whatsappNumberProvider =
    FutureProvider.autoDispose<String?>((Ref ref) async {
      try {
        final String? number = await ref
            .read(supportContactRepositoryProvider)
            .whatsappNumber();
        if (ref.mounted) ref.keepAlive();
        return number;
      } catch (_) {
        return null;
      }
    });

/// "Chat on WhatsApp". Renders nothing until a number is known, and nothing
/// at all when the number is unset or the lookup failed.
class WhatsAppButton extends ConsumerWidget {
  const WhatsAppButton({super.key, this.message, this.label});

  /// Prefilled chat text, e.g. the product being asked about.
  final String? message;
  final String? label;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final String? digits = ref.watch(whatsappNumberProvider).value;
    if (digits == null) return const SizedBox.shrink();
    return OutlinedButton.icon(
      key: const Key('whatsapp-button'),
      onPressed: () => _open(whatsappUri(digits, text: message)),
      icon: const Icon(Icons.chat_outlined),
      label: Text(label ?? 'Chat on WhatsApp'),
    );
  }

  Future<void> _open(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Fall through to the message below.
    }
    showAppMessage("Couldn't open WhatsApp.", isError: true);
  }
}
