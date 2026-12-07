import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import 'ui/compare_screen.dart';

/// The compare slice's routes. Mounted in the Shop branch by
/// `core/router/feature_routes.dart`. Public: comparing frames needs no account.
List<RouteBase> compareRoutes() => <RouteBase>[
  GoRoute(path: Routes.compare, builder: (_, _) => const CompareScreen()),
];
