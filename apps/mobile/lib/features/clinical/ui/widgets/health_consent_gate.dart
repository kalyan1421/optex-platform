import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/network/api_exception.dart';
import '../../data/health_consent_repository.dart';
import '../../domain/booking_options.dart';
import '../../state/booking_options_providers.dart';

/// Asks for the health-data consent before the first booking, eye-health form
/// or prescription (uploaded or typed in), once per consent version. Returns
/// true when the action may go ahead.
///
/// Fails open: if the status cannot be read (an API without the consents
/// module, a network blip) it returns true and lets the server decide — the
/// API enforces consent itself when `HEALTH_CONSENT_REQUIRED` is on, so a
/// client that skipped the dialog gains nothing.
Future<bool> ensureHealthConsent(BuildContext context, WidgetRef ref) async {
  if (ref.read(healthConsentCacheProvider) != null) return true;

  final HealthConsentRepository repo = ref.read(
    healthConsentRepositoryProvider,
  );
  HealthConsent? consent;
  try {
    consent = await repo.status();
  } catch (_) {
    return true;
  }
  if (consent == null) return true;
  if (consent.accepted) {
    ref.read(healthConsentCacheProvider.notifier).markAccepted(consent.version);
    return true;
  }
  if (!context.mounted) return false;

  final bool? accepted = await showDialog<bool>(
    context: context,
    barrierDismissible: false,
    builder: (BuildContext _) => _HealthConsentDialog(initial: consent!),
  );
  return accepted ?? false;
}

class _HealthConsentDialog extends ConsumerStatefulWidget {
  const _HealthConsentDialog({required this.initial});

  final HealthConsent initial;

  @override
  ConsumerState<_HealthConsentDialog> createState() =>
      _HealthConsentDialogState();
}

class _HealthConsentDialogState extends ConsumerState<_HealthConsentDialog> {
  late HealthConsent _consent = widget.initial;
  bool _busy = false;
  String? _notice;
  String? _error;

  Future<void> _accept() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final HealthConsentRepository repo = ref.read(
      healthConsentRepositoryProvider,
    );
    try {
      await repo.accept(_consent.version);
      ref
          .read(healthConsentCacheProvider.notifier)
          .markAccepted(_consent.version);
      if (mounted) Navigator.of(context).pop(true);
    } catch (error, stack) {
      final ApiException e = ApiException.from(error, stack);
      if (e.code == 'CONSENT_VERSION_OUTDATED') {
        // The text changed while it was being read: show the new version and
        // ask again rather than recording consent to words nobody saw.
        HealthConsent? fresh;
        try {
          fresh = await repo.status();
        } catch (_) {
          fresh = null;
        }
        if (!mounted) return;
        setState(() {
          _busy = false;
          if (fresh != null) _consent = fresh;
          _notice =
              'This notice was updated while you were reading it. '
              'Please review the new version.';
        });
        return;
      }
      if (mounted) {
        setState(() {
          _busy = false;
          _error = e.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return AlertDialog(
      title: Text(_consent.title),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            if (_notice != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  _notice!,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.primary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            for (final String paragraph in _consent.body)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(paragraph, style: theme.textTheme.bodyMedium),
              ),
            if (_error != null)
              Text(
                _error!,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.error,
                ),
              ),
          ],
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(false),
          child: const Text('Not now'),
        ),
        FilledButton(
          onPressed: _busy ? null : _accept,
          child: Text(_busy ? 'Saving…' : _consent.acceptLabel),
        ),
      ],
    );
  }
}
