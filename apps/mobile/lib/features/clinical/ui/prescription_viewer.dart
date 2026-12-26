import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pdfx/pdfx.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/theme/app_spacing.dart';
import '../../../core/widgets/async_views.dart';
import '../domain/nairobi_time.dart';
import '../domain/prescription.dart';
import '../state/prescriptions_providers.dart';
import '../../ui_kit/phosphor.dart';
import '../../ui_kit/ui_kit.dart';

/// Opens a prescription file.
///
/// Presented as a plain fullscreen dialog rather than a route, deliberately:
/// `Routes` has no prescription-detail path, and giving one a deep link would
/// mean a URL that resolves to somebody's medical record living in a launcher
/// history. It is reachable only from the list, by the owner, in-session.
Future<void> openPrescriptionViewer(
  BuildContext context,
  Prescription prescription,
) {
  return Navigator.of(context).push<void>(
    MaterialPageRoute<void>(
      fullscreenDialog: true,
      builder: (BuildContext _) =>
          _PrescriptionViewer(prescription: prescription),
    ),
  );
}

/// Renders one prescription from a freshly-minted signed URL.
///
/// ## The rules this screen exists to keep
///
/// 1. **A new URL every time.** `prescriptionDownloadProvider` is an
///    auto-disposed family, so opening this screen always issues a fresh
///    `GET /prescriptions/:id/download` and closing it throws the URL away.
///    Nothing anywhere holds a signed link between viewings.
/// 2. **Nothing touches shared storage.** An image is decoded into Flutter's
///    in-memory `ImageCache` and evicted on the way out. There is no download
///    button, no save-to-gallery, no `path_provider` write. These are medical
///    records; a copy sitting in `/sdcard/Download` outlives every access
///    control the API has.
/// 3. **Expiry is visible.** The link lives for `expiresIn` seconds (60 today,
///    read from the response rather than hardcoded). When it lapses the screen
///    says so and offers to fetch another, instead of showing a broken image.
class _PrescriptionViewer extends ConsumerStatefulWidget {
  const _PrescriptionViewer({required this.prescription});

  final Prescription prescription;

  @override
  ConsumerState<_PrescriptionViewer> createState() =>
      _PrescriptionViewerState();
}

class _PrescriptionViewerState extends ConsumerState<_PrescriptionViewer> {
  /// Every URL this screen has resolved, so all of them can be evicted from the
  /// image cache on the way out — including ones superseded by a refresh.
  final Set<String> _seenUrls = <String>{};

  @override
  void dispose() {
    for (final String url in _seenUrls) {
      // Drops the decoded bytes from the in-memory cache. Fire-and-forget: the
      // widget is already going away and nothing awaits the result.
      NetworkImage(url).evict().ignore();
    }
    super.dispose();
  }

  void _refresh() =>
      ref.invalidate(prescriptionDownloadProvider(widget.prescription.id));

  @override
  Widget build(BuildContext context) {
    final AsyncValue<SignedDownload> async = ref.watch(
      prescriptionDownloadProvider(widget.prescription.id),
    );

    return Scaffold(
      appBar: AppBar(
        title: Text(
          'Prescription · ${formatShortDate(widget.prescription.createdAt)}',
        ),
        actions: <Widget>[
          IconButton(
            tooltip: 'Reload',
            onPressed: async.isLoading ? null : _refresh,
            icon: const Icon(AppIcons.refresh),
          ),
        ],
      ),
      body: async.when(
        loading: () => const _PageSkeleton(caption: 'Opening securely'),
        error: (Object error, StackTrace _) =>
            AppErrorView(error: error, onRetry: _refresh),
        data: (SignedDownload link) {
          _seenUrls.add(link.url);
          return widget.prescription.isPdf
              ? _PdfView(
                  key: ValueKey<String>(link.url),
                  link: link,
                  onRefresh: _refresh,
                )
              : _ImageView(link: link, onRefresh: _refresh);
        },
      ),
    );
  }
}

class _ImageView extends StatelessWidget {
  const _ImageView({required this.link, required this.onRefresh});

  final SignedDownload link;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: <Widget>[
        Expanded(
          child: InteractiveViewer(
            // Prescriptions are photographed at arm's length and the numbers
            // are small; pinch-zoom is the difference between checking a value
            // and squinting at it.
            minScale: 1,
            maxScale: 5,
            child: Center(
              child: Image.network(
                link.url,
                fit: BoxFit.contain,
                loadingBuilder:
                    (
                      BuildContext context,
                      Widget child,
                      ImageChunkEvent? progress,
                    ) {
                      if (progress == null) return child;
                      final int? total = progress.expectedTotalBytes;
                      return _PageSkeleton(
                        caption: total == null
                            ? 'Loading'
                            : '${((progress.cumulativeBytesLoaded / total) * 100).round()}%',
                      );
                    },
                errorBuilder: (BuildContext context, Object _, StackTrace? _) =>
                    _Unreadable(expired: link.isExpired, onRefresh: onRefresh),
              ),
            ),
          ),
        ),
        _ExpiryFooter(link: link),
      ],
    );
  }
}

/// Renders a PDF prescription in-process (SPEC-12 F).
///
/// The signed URL is fetched into memory and handed to `pdfx`, so rule 2 above
/// still holds: nothing is written to disk. If the download or the render
/// fails (an expired link, a damaged file), it falls back to [_PdfHandoff].
class _PdfView extends StatefulWidget {
  const _PdfView({super.key, required this.link, required this.onRefresh});

  final SignedDownload link;
  final VoidCallback onRefresh;

  @override
  State<_PdfView> createState() => _PdfViewState();
}

class _PdfViewState extends State<_PdfView> {
  PdfControllerPinch? _controller;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final Response<List<int>> res =
          await Dio(BaseOptions(connectTimeout: const Duration(seconds: 15)))
              .get<List<int>>(
                widget.link.url,
                options: Options(
                  responseType: ResponseType.bytes,
                  receiveTimeout: const Duration(seconds: 20),
                ),
              );
      final List<int>? bytes = res.data;
      if (bytes == null || bytes.isEmpty) throw StateError('empty file');
      final PdfControllerPinch controller = PdfControllerPinch(
        document: PdfDocument.openData(Uint8List.fromList(bytes)),
      );
      if (!mounted) {
        controller.dispose();
        return;
      }
      setState(() => _controller = controller);
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_failed) {
      return _PdfHandoff(link: widget.link, onRefresh: widget.onRefresh);
    }
    final PdfControllerPinch? controller = _controller;
    if (controller == null) {
      return const _PageSkeleton(caption: 'Loading PDF');
    }
    return Column(
      children: <Widget>[
        Expanded(
          child: PdfViewPinch(
            controller: controller,
            onDocumentError: (Object _) {
              if (mounted) setState(() => _failed = true);
            },
          ),
        ),
        _ExpiryFooter(link: widget.link),
      ],
    );
  }
}

/// Fallback when the PDF cannot be shown in the app: hand the signed URL to
/// the system browser, and tell the customer so before it happens (the
/// browser may keep its own copy, outside anything OPTEX controls).
class _PdfHandoff extends StatelessWidget {
  const _PdfHandoff({required this.link, required this.onRefresh});

  final SignedDownload link;
  final VoidCallback onRefresh;

  Future<void> _open(BuildContext context) async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    bool ok = false;
    try {
      ok = await launchUrl(
        Uri.parse(link.url),
        mode: LaunchMode.externalApplication,
      );
    } catch (_) {
      ok = false;
    }
    if (!ok) {
      messenger.showSnackBar(
        const SnackBar(content: Text('No app on this phone can open a PDF.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Icon(
            PhosphorIconsLight.filePdf,
            size: 56,
            color: theme.colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: AppSpacing.md),
          Text(
            'This prescription is a PDF',
            textAlign: TextAlign.center,
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            'This PDF could not be shown in the app, so it will open in your browser. '
            'Your browser may keep a copy — close the tab when you are done.',
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: AppSpacing.lg),
          FilledButton.icon(
            onPressed: () => _open(context),
            icon: const Icon(PhosphorIconsLight.arrowSquareOut),
            label: const Text('Open in browser'),
          ),
          const SizedBox(height: AppSpacing.sm),
          OutlinedButton.icon(
            onPressed: onRefresh,
            icon: const Icon(AppIcons.refresh),
            label: const Text('Get a new link'),
          ),
          const SizedBox(height: AppSpacing.md),
          _ExpiryFooter(link: link),
        ],
      ),
    );
  }
}

/// The picture did not arrive: its link ran out, or the connection dropped.
class _Unreadable extends StatelessWidget {
  const _Unreadable({required this.expired, required this.onRefresh});

  final bool expired;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) => AnimatedEmptyState(
    art: EmptyArt.prescriptions,
    title: expired
        ? 'That link has expired'
        : 'We could not open your prescription',
    message: expired
        ? 'Prescription links last a minute for your safety. '
              'Fetch a new one to keep reading.'
        : 'Check your connection, then try again.',
    action: FilledButton.icon(
      onPressed: onRefresh,
      icon: const Icon(AppIcons.refresh),
      label: Text(expired ? 'Get a new link' : 'Try again'),
    ),
  );
}

class _ExpiryFooter extends StatelessWidget {
  const _ExpiryFooter({required this.link});

  final SignedDownload link;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: <Widget>[
          Icon(
            AppIcons.shield,
            size: 14,
            color: theme.colorScheme.onSurfaceVariant,
          ),
          const SizedBox(width: AppSpacing.xs),
          Flexible(
            child: Text(
              'Private link, valid for ${link.expiresIn} seconds. '
              'Nothing is saved to this phone.',
              style: theme.textTheme.labelSmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// A page-shaped shimmer while the signed link or the file itself loads.
class _PageSkeleton extends StatelessWidget {
  const _PageSkeleton({required this.caption});

  final String caption;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Semantics(
      label: caption,
      liveRegion: true,
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: <Widget>[
            const Flexible(
              child: AspectRatio(
                aspectRatio: 0.72,
                child: Shimmer(child: ShimmerBox(radius: AppRadius.lg)),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            ExcludeSemantics(
              child: Text(
                caption,
                style: theme.textTheme.labelMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
