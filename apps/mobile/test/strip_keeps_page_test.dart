import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:optex_mobile/core/network/api_client.dart';
import 'package:optex_mobile/core/providers.dart';
import 'package:optex_mobile/core/widgets/optex_logo.dart';
import 'package:optex_mobile/features/clinical/state/prescription_outbox.dart';
import 'package:optex_mobile/features/engagement/data/push_service.dart';
import 'package:optex_mobile/features/engagement/domain/notification_category.dart';
import 'package:optex_mobile/features/engagement/state/connectivity_providers.dart';
import 'package:optex_mobile/features/engagement/state/push_providers.dart';
import 'package:optex_mobile/features/engagement/state/version_gate_providers.dart';
import 'package:optex_mobile/features/engagement/ui/engagement_host.dart';
import 'package:optex_mobile/features/ui_kit/launch_splash.dart';

import 'support/fake_http.dart';

class _Connection extends ConnectivityController {
  @override
  ConnectivityStatus build() => ConnectivityStatus.online;

  void set(ConnectivityStatus status) => state = status;
}

class _Push extends PushController {
  @override
  Future<PushState> build() async => const PushState(
    available: false,
    permission: PushPermission.unavailable,
    mutedCategories: <NotificationCategory>{},
    promptedBefore: false,
  );
}

class _Outbox extends PrescriptionOutboxController {
  @override
  OutboxState build() => const OutboxState();

  @override
  void resume() {}
}

class _Gate extends VersionGateController {
  @override
  Future<void> checkOnStart({String? currentLocation}) async {}
}

/// Counts how often it is built from nothing.
class _Page extends StatefulWidget {
  const _Page(this.onStart);

  final VoidCallback onStart;

  @override
  State<_Page> createState() => _PageState();
}

class _PageState extends State<_Page> {
  @override
  void initState() {
    super.initState();
    widget.onStart();
  }

  @override
  Widget build(BuildContext context) =>
      const Scaffold(body: Center(child: Text('the open page')));
}

/// A strip over the page used to build everything under it again, and the
/// opening logo played a second time over whatever was open.
void main() {
  testWidgets('a strip coming and going leaves the page alone', (t) async {
    int starts = 0;
    final Widget page = _Page(() => starts++);
    await t.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(ApiClient(tokens: NoTokens())),
          connectivityProvider.overrideWith(_Connection.new),
          pushControllerProvider.overrideWith(_Push.new),
          prescriptionOutboxProvider.overrideWith(_Outbox.new),
          versionGateProvider.overrideWith(_Gate.new),
        ],
        child: MaterialApp(
          home: EngagementHost(child: LaunchSplash(child: page)),
        ),
      ),
    );
    expect(find.byType(OptexLogo), findsOneWidget);
    await t.pump();
    await t.pump(LaunchSplash.total + const Duration(milliseconds: 100));
    await t.pump();
    expect(find.byType(OptexLogo), findsNothing);
    expect(starts, 1);

    final _Connection connection = ProviderScope.containerOf(
      t.element(find.byType(EngagementHost)),
    ).read(connectivityProvider.notifier) as _Connection;
    for (final ConnectivityStatus status in <ConnectivityStatus>[
      ConnectivityStatus.offline,
      ConnectivityStatus.online,
    ]) {
      connection.set(status);
      await t.pump();
      await t.pump(const Duration(milliseconds: 300));
      expect(
        find.textContaining("You're offline"),
        status == ConnectivityStatus.offline ? findsOneWidget : findsNothing,
      );
      expect(find.byType(OptexLogo), findsNothing);
      expect(find.text('the open page'), findsOneWidget);
      expect(starts, 1);
    }
  });

  testWidgets('a screen reader reads the strip and the page', (t) async {
    final SemanticsHandle handle = t.ensureSemantics();
    await t.pumpWidget(
      ProviderScope(
        overrides: [
          apiClientProvider.overrideWithValue(ApiClient(tokens: NoTokens())),
          connectivityProvider.overrideWith(_Connection.new),
          pushControllerProvider.overrideWith(_Push.new),
          prescriptionOutboxProvider.overrideWith(_Outbox.new),
          versionGateProvider.overrideWith(_Gate.new),
        ],
        // Around the pages, as in the app: every page hides what was drawn
        // before it from screen readers, and that took the strip with it.
        child: MaterialApp(
          builder: (_, Widget? child) => EngagementHost(child: child!),
          home: _Page(() {}),
        ),
      ),
    );
    await t.pump();
    (ProviderScope.containerOf(t.element(find.byType(EngagementHost))).read(
      connectivityProvider.notifier,
    ) as _Connection).set(ConnectivityStatus.offline);
    await t.pump();

    expect(find.semantics.byLabel(RegExp("You're offline")), findsOne);
    expect(find.semantics.byLabel('the open page'), findsOne);
    handle.dispose();
  });
}
