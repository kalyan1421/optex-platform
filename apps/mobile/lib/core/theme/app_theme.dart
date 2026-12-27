import 'package:flutter/cupertino.dart' show NoDefaultCupertinoThemeData;
import 'package:flutter/material.dart';

import 'app_colors.dart';
import 'app_spacing.dart';

/// Light and dark themes built from the shared brand tokens.
///
/// Both are defined here rather than per-screen so a feature written by one
/// person cannot quietly introduce its own blue.
class AppTheme {
  const AppTheme._();

  static const String fontFamily = 'Montserrat';

  static ThemeData get light => _build(Brightness.light);
  static ThemeData get dark => _build(Brightness.dark);

  static ThemeData _build(Brightness brightness) {
    final bool isDark = brightness == Brightness.dark;

    // Dark has its own seed: the roles not named below (chips, menus, sheets)
    // come from it, and a navy seed tints every one of them blue.
    final ColorScheme scheme = isDark
        ? ColorScheme.fromSeed(
            seedColor: AppColors.darkAccent,
            brightness: brightness,
          ).copyWith(
            primary: AppColors.darkAccent,
            onPrimary: AppColors.darkOnAccent,
            secondary: AppColors.brandRed,
            onSecondary: Colors.white,
            tertiary: AppColors.darkInfo,
            error: AppColors.darkDanger,
            onError: AppColors.darkBackground,
            surface: AppColors.darkSurface,
            onSurface: AppColors.darkText,
            onSurfaceVariant: AppColors.darkMuted,
            surfaceContainerLowest: AppColors.darkBackground,
            surfaceContainerLow: AppColors.darkSurface,
            surfaceContainer: AppColors.darkSurface,
            surfaceContainerHigh: AppColors.darkRaised,
            surfaceContainerHighest: AppColors.darkRaised,
            outlineVariant: AppColors.darkBorder,
          )
        : ColorScheme.fromSeed(
            seedColor: AppColors.brandBlue,
            brightness: brightness,
          ).copyWith(
            primary: AppColors.brandBlue,
            secondary: AppColors.brandRed,
            error: AppColors.brandRed,
            surface: AppColors.lightBackground,
          );

    final Color border = isDark ? AppColors.darkBorder : AppColors.lightBorder;
    final Color muted = isDark ? AppColors.darkMuted : AppColors.lightMuted;

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: scheme,
      fontFamily: fontFamily,
      // On iOS `Switch.adaptive` draws an iOS switch in system green unless it
      // is told to take the theme colour, so the settings and address
      // switches came out green beside navy ones elsewhere.
      cupertinoOverrideTheme: const NoDefaultCupertinoThemeData(
        applyThemeToAll: true,
      ),
      scaffoldBackgroundColor: isDark
          ? AppColors.darkBackground
          : AppColors.lightBackground,
      dividerColor: border,
      appBarTheme: AppBarTheme(
        backgroundColor: isDark
            ? AppColors.darkBackground
            : AppColors.lightBackground,
        foregroundColor: isDark ? AppColors.darkText : AppColors.brandDark,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        centerTitle: false,
        titleTextStyle: TextStyle(
          fontFamily: fontFamily,
          fontSize: 18,
          fontWeight: FontWeight.w600,
          color: isDark ? AppColors.darkText : AppColors.brandDark,
        ),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        color: isDark ? AppColors.darkSurface : AppColors.lightBackground,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(color: border),
        ),
        margin: EdgeInsets.zero,
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          // Height floor only. `Size.fromHeight` looks like it says "at least
          // this tall", but it is Size(double.infinity, h) — so any button
          // placed in a Row demands infinite width and the whole subtree fails
          // to lay out. Screens that want a full-width CTA stretch it
          // themselves; the theme has no business deciding that globally.
          minimumSize: const Size(64, AppSpacing.minTapTarget),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
          ),
          textStyle: const TextStyle(
            fontFamily: fontFamily,
            fontWeight: FontWeight.w600,
            fontSize: 15,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(64, AppSpacing.minTapTarget),
          side: BorderSide(color: border),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
          ),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: isDark ? AppColors.darkSurface : AppColors.lightSurface,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.md,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: scheme.primary, width: 1.5),
        ),
        hintStyle: TextStyle(color: muted, fontFamily: fontFamily),
      ),
      chipTheme: ChipThemeData(
        side: BorderSide(color: border),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
      // Material 3's NavigationBar, not Material 2's BottomNavigationBar.
      // With `useMaterial3: true` the older widget is never built, so
      // BottomNavigationBarThemeData — which this previously set — was dead
      // configuration that anyone styling the shell would have found silently
      // ignored.
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: isDark
            ? AppColors.darkBackground
            : AppColors.lightBackground,
        surfaceTintColor: Colors.transparent,
        indicatorColor: scheme.primary.withValues(alpha: isDark ? 0.24 : 0.12),
        elevation: 3,
        height: 68,
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
        labelTextStyle: WidgetStateProperty.resolveWith<TextStyle>((
          Set<WidgetState> states,
        ) {
          final bool on = states.contains(WidgetState.selected);
          return TextStyle(
            fontFamily: fontFamily,
            fontSize: 12,
            fontWeight: on ? FontWeight.w600 : FontWeight.w500,
            color: on ? scheme.primary : muted,
          );
        }),
        iconTheme: WidgetStateProperty.resolveWith<IconThemeData>(
          (Set<WidgetState> states) => IconThemeData(
            size: 24,
            color: states.contains(WidgetState.selected)
                ? scheme.primary
                : muted,
          ),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    );
  }
}
