import 'package:flutter/animation.dart';

/// Corner radii. Cards and sheets share one scale so a screen built by one
/// slice and a sheet opened from another look like the same app.
class AppRadius {
  const AppRadius._();

  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double pill = 999;
}

/// Durations and curves for every animation in the app.
///
/// Kept short on purpose: motion here explains a change (a sheet arriving, a
/// heart filling), it is not decoration. Anything that loops also checks
/// `MediaQuery.disableAnimationsOf` and holds still when the person has asked
/// for reduced motion.
class AppMotion {
  const AppMotion._();

  static const Duration fast = Duration(milliseconds: 150);
  static const Duration medium = Duration(milliseconds: 260);
  static const Duration slow = Duration(milliseconds: 420);

  /// One sweep of the loading shimmer.
  static const Duration shimmer = Duration(milliseconds: 1300);

  /// One float cycle of an empty-state illustration.
  static const Duration float = Duration(milliseconds: 2600);

  /// Delay between items of a staggered list entrance.
  static const Duration stagger = Duration(milliseconds: 45);

  static const Curve enter = Curves.easeOutCubic;
  static const Curve exit = Curves.easeInCubic;
  static const Curve emphasized = Curves.easeOutBack;
}
