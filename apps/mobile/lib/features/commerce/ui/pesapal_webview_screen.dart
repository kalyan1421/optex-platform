import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../core/theme/app_spacing.dart';
import '../../ui_kit/ui_kit.dart';

/// Whether [url] is the payment provider handing the customer back to us —
/// the signal to close the webview and ask the server for the verdict.
///
/// The finish line is any URL containing `/payment/pesapal/return` (contract
/// C4; the storefront's return route, which the mock test screen also lands
/// on, C9). Also accepted, for older callback URLs: a merchant page carrying
/// Pesapal's `OrderTrackingId` parameter, and any non-web scheme
/// (`optex://…`), which a webview cannot load anyway. Pesapal's own pages and
/// a bank's 3-D Secure page are never a return, so the window is not closed
/// mid-payment.
///
/// What the URL says about the outcome is ignored: the caller re-queries
/// `GET /payments/pesapal/status`.
bool isPesapalReturnUrl(String url) {
  final Uri? uri = Uri.tryParse(url);
  if (uri == null) return false;
  if (uri.scheme.isEmpty) return false;
  if (uri.scheme != 'http' && uri.scheme != 'https') {
    return uri.scheme != 'about' &&
        uri.scheme != 'data' &&
        uri.scheme != 'javascript' &&
        uri.scheme != 'blob';
  }
  if (uri.path.contains('/payment/pesapal/return')) return true;
  if (uri.host.contains('pesapal.com')) return false;
  return uri.queryParameters.keys.any(
    (String key) => key.toLowerCase() == 'ordertrackingid',
  );
}

/// Pesapal's hosted payment page, in an in-app webview.
///
/// This screen collects a payment; it does not decide anything about one.
/// Whatever it navigates to, and however it closes, the caller re-queries
/// `GET /payments/pesapal/status` and takes the server's answer. A redirect
/// URL is a string a browser was told to load — it is not evidence that money
/// moved, and treating it as such is how a payment page becomes a free-money
/// exploit.
///
/// Closing it is therefore always safe: the customer can back out at any
/// point and the app will still find out what really happened.
class PesapalWebViewScreen extends StatefulWidget {
  const PesapalWebViewScreen({super.key, required this.redirectUrl});

  final String redirectUrl;

  @override
  State<PesapalWebViewScreen> createState() => _PesapalWebViewScreenState();
}

class _PesapalWebViewScreenState extends State<PesapalWebViewScreen> {
  late final WebViewController _controller;
  bool _loading = true;
  String? _loadError;

  /// A payment page has been on screen, so the card may have been charged.
  bool _pageShown = false;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageStarted: (String url) {
            // Some platforms do not route the first load or a server-side
            // redirect through onNavigationRequest, so check here too.
            if (isPesapalReturnUrl(url)) {
              _close();
              return;
            }
            if (mounted) {
              setState(() {
                _loading = true;
                _loadError = null;
              });
            }
          },
          onPageFinished: (_) {
            // Also called after a page that failed.
            if (mounted) {
              setState(() {
                _loading = false;
                _pageShown = _pageShown || _loadError == null;
              });
            }
          },
          onWebResourceError: (WebResourceError error) {
            // Sub-resource failures are noisy and mostly harmless; only a
            // failure of the page itself is worth telling the customer about.
            if (error.isForMainFrame == false) return;
            if (mounted) {
              setState(() {
                _loading = false;
                _loadError = _pageShown
                    ? 'This page could not be loaded. Close it, and we will '
                          'check whether your payment went through.'
                    : 'The payment page could not be loaded. '
                          'Close this and try again. Nothing has been charged.';
              });
            }
          },
          onNavigationRequest: (NavigationRequest request) {
            if (isPesapalReturnUrl(request.url)) {
              _close();
              return NavigationDecision.prevent;
            }
            return NavigationDecision.navigate;
          },
        ),
      )
      ..loadRequest(Uri.parse(widget.redirectUrl));
  }

  bool _closed = false;

  void _close() {
    if (!mounted || _closed) return;
    _closed = true;
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Secure payment'),
        leading: IconButton(
          icon: const Icon(AppIcons.close),
          tooltip: 'Close',
          onPressed: _close,
        ),
        bottom: _loading
            ? const PreferredSize(
                preferredSize: Size.fromHeight(2),
                child: LinearProgressIndicator(minHeight: 2),
              )
            : null,
      ),
      body: Column(
        children: <Widget>[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.sm),
            color: theme.colorScheme.surfaceContainerHighest,
            child: Text(
              'Pesapal · ${Uri.tryParse(widget.redirectUrl)?.host ?? ''}',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.outline,
              ),
            ),
          ),
          if (_loadError != null)
            Padding(
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Text(
                _loadError!,
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.error,
                ),
              ),
            ),
          Expanded(child: WebViewWidget(controller: _controller)),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.md),
              child: OutlinedButton(
                onPressed: _close,
                child: const Text("I've finished paying"),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
