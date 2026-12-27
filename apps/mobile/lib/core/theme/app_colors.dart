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

  // Dark: warm charcoal with a champagne-gold accent, and no blue anywhere
  // (owner, 2026-12-27). The brand navy cannot be read on a dark page.
  static const Color darkBackground = Color(0xFF131211);
  static const Color darkSurface = Color(0xFF1F1D1B);
  static const Color darkRaised = Color(0xFF2B2825);
  static const Color darkBorder = Color(0xFF3A3631);
  static const Color darkMuted = Color(0xFFB0A99F);
  static const Color darkText = Color(0xFFF4F0EA);
  static const Color darkAccent = Color(0xFFE6C287);
  static const Color darkOnAccent = Color(0xFF2A1E08);

  // Status — used by order timelines, stock badges and payment states.
  static const Color success = Color(0xFF2E7D32);
  static const Color warning = Color(0xFFED6C02);
  static const Color danger = brandRed;
  static const Color info = Color(0xFF0288D1);

  // The same three, light enough to read as small text on a dark page.
  static const Color darkSuccess = Color(0xFF81C784);
  static const Color darkDanger = Color(0xFFFF8A7A);
  static const Color darkInfo = Color(0xFF7CC7B8);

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

  /// The same tiles in dark mode: mid earth tones, light enough for a black
  /// frame to show and dark enough for white words.
  static const Color darkClay = Color(0xFF7A5F4E);
  static const Color darkOlive = Color(0xFF6E6647);
  static const Color darkSage = Color(0xFF5F6B58);
  static const Color darkTaupe = Color(0xFF6E655B);
  static const Color darkRose = Color(0xFF7A5A56);
  static const List<Color> darkTileTints = <Color>[
    darkTaupe,
    darkClay,
    darkSage,
    darkRose,
    darkOlive,
  ];

  /// The tile backdrop at place [i] in a row.
  static Color tileTint(Brightness brightness, int i) =>
      brightness == Brightness.dark
      ? darkTileTints[i % darkTileTints.length]
      : tileTints[i % tileTints.length];

  /// Campaign and header cards that carry white words.
  static const Color darkBronze = Color(0xFF6B5230);
  static List<Color> hero(Brightness brightness) =>
      brightness == Brightness.dark
      ? const <Color>[darkBronze, Color(0xFF2A2119)]
      : <Color>[brandBlue, Color.lerp(brandBlue, brandDark, 0.4)!];
  static List<Color> night(Brightness brightness) =>
      brightness == Brightness.dark
      ? const <Color>[Color(0xFF2A2119), darkBronze]
      : const <Color>[campaignNight, brandBlue];
}

/// Picks the dark partner of a status or brand colour when the page is dark,
/// and leaves every other colour alone.
extension AppTone on Color {
  Color tone(BuildContext context) => toneFor(Theme.of(context).brightness);

  Color toneFor(Brightness brightness) {
    if (brightness != Brightness.dark) return this;
    return switch (this) {
      AppColors.success => AppColors.darkSuccess,
      AppColors.danger => AppColors.darkDanger,
      AppColors.info => AppColors.darkInfo,
      AppColors.brandBlue => AppColors.darkAccent,
      AppColors.brandDark => AppColors.darkText,
      _ => this,
    };
  }
}
