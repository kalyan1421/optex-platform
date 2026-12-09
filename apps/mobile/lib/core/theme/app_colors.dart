import 'package:flutter/material.dart';

/// Brand tokens, lifted from `packages/config/tailwind.preset.js` so the app and
/// the storefront cannot drift apart.
///
/// NOTE: the blue is `#2E3192`, which is what the Tailwind preset actually ships
/// and what its comment marks as matching the Figma swatch. `CLAUDE.md` quotes
/// `#2A3182`; that value appears nowhere in the code and is wrong.
class AppColors {
  const AppColors._();

  static const Color brandBlue = Color(0xFF2E3192);
  static const Color brandRed = Color(0xFFE53935);
  static const Color brandDark = Color(0xFF1A1A2E);

  // Light
  static const Color lightBackground = Color(0xFFFFFFFF);
  static const Color lightSurface = Color(0xFFF7F7FA);
  static const Color lightBorder = Color(0xFFE4E4EC);
  static const Color lightMuted = Color(0xFF6B6B80);

  // Dark
  static const Color darkBackground = Color(0xFF121220);
  static const Color darkSurface = Color(0xFF1E1E32);
  static const Color darkBorder = Color(0xFF2E2E48);
  static const Color darkMuted = Color(0xFFA0A0B8);

  // Status — used by order timelines, stock badges and payment states.
  static const Color success = Color(0xFF2E7D32);
  static const Color warning = Color(0xFFED6C02);
  static const Color danger = brandRed;
  static const Color info = Color(0xFF0288D1);

  // Campaign surfaces: home banners, promo cards and photo tiles. A brighter
  // partner for the brand blue, a near-black for night banners, and pale
  // tints that frame cut-out photos the way a studio backdrop would.
  static const Color brandIndigo = Color(0xFF5156D6);
  static const Color campaignNight = Color(0xFF0E0F26);
  static const Color tintSky = Color(0xFFE8EDFF);
  static const Color tintPeach = Color(0xFFFFECE0);
  static const Color tintMint = Color(0xFFE1F4EA);
  static const Color tintLilac = Color(0xFFEFE8FF);
  static const Color tintSun = Color(0xFFFFF3CC);
  static const Color tintRose = Color(0xFFFFE6EB);

  /// Tile backdrops, used in turn so neighbouring tiles never match.
  static const List<Color> tileTints = <Color>[
    tintSky,
    tintPeach,
    tintMint,
    tintLilac,
    tintSun,
    tintRose,
  ];
}
