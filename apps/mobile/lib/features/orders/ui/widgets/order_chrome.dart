/// Shared presentation for the orders slice: status colours and lines, chips,
/// section cards, thumbnails and date formatting.
///
/// Turning `dispatched` into "On its way" and a colour is *presentation of* a
/// server value, not inference about it — the app never decides what an order's
/// status is, only how it looks. Unknown values fall through to a neutral style
/// with the raw value humanised, so a status added server-side renders sensibly
/// on an old build instead of showing nothing.
library;

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../catalog/ui/widgets/product_image.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../catalog/domain/catalog_image.dart';
import '../../../clinical/domain/nairobi_time.dart';
import '../../../commerce/domain/lens_summary.dart';
import '../../domain/order_tracking.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';

/// `pending_payment` -> `Pending payment`.
String humanizeStatus(String raw) {
  final String cleaned = raw.replaceAll('_', ' ').trim();
  if (cleaned.isEmpty) return 'Unknown';
  return cleaned[0].toUpperCase() + cleaned.substring(1).toLowerCase();
}

/// `payment_method` for display.
///
/// Not run through [humanizeStatus], which would render the client's own
/// payment brands as "Mpesa" and "Cod". `cod` still appears on historical
/// orders even though checkout no longer offers it (CLIENT-ANSWERS E6), so it
/// has to render properly too.
String paymentMethodLabel(String? method) => switch (method) {
  null => 'Not recorded',
  'mpesa' => 'M-Pesa',
  'pesapal' => 'Pesapal (card)',
  'cod' => 'Cash on delivery',
  final String other => humanizeStatus(other),
};

// Order times are shown in Nairobi time, the same clock as tracking stamps
// and appointments, whatever time zone the phone is set to.
String formatOrderDate(DateTime? when) =>
    when == null ? 'Date unavailable' : formatShortDate(when);

String formatOrderDateTime(DateTime? when) =>
    when == null ? 'Date unavailable' : formatStageStamp(when);

/// "December 2026" — the heading over a month of order history.
String formatOrderMonth(DateTime? when) => when == null
    ? 'Earlier'
    : DateFormat('MMMM y').format(nairobiWallClock(when));

/// The lens names on a line without the price — "Single vision + Anti-glare".
/// The price is already inside the line total, so repeating it in a chip
/// beside the total reads as an extra charge.
String lensNames(LensSummary lens) => <String>[
  lens.visionName,
  ...lens.coatings.map((({String name, num priceKes}) c) => c.name),
].where((String s) => s.trim().isNotEmpty).join(' + ');

/// The one plain sentence that says where an order is, for a status strip.
String orderStatusLine(String status) => switch (status) {
  'pending_payment' => 'Waiting for your payment',
  'received' => 'We have your order',
  'processing' => 'Getting your order ready',
  'dispatched' => 'On its way',
  'delivered' => 'Delivered',
  'cancelled' => 'Cancelled',
  final String other => humanizeStatus(other),
};

/// Colour + icon for an `order_status` value.
({Color color, IconData icon}) orderStatusStyle(
  String status,
  ColorScheme scheme,
) => switch (status) {
  'pending_payment' => (
    color: AppColors.warning,
    icon: PhosphorIconsLight.hourglassMedium,
  ),
  'received' => (
    color: AppColors.info.toneFor(scheme.brightness),
    icon: PhosphorIconsLight.package,
  ),
  'processing' => (
    color: AppColors.info.toneFor(scheme.brightness),
    icon: PhosphorIconsLight.wrench,
  ),
  'dispatched' => (color: scheme.primary, icon: PhosphorIconsLight.truck),
  'delivered' => (
    color: AppColors.success.toneFor(scheme.brightness),
    icon: PhosphorIconsLight.checkCircle,
  ),
  'cancelled' => (
    color: AppColors.danger.toneFor(scheme.brightness),
    icon: PhosphorIconsLight.xCircle,
  ),
  _ => (color: scheme.outline, icon: PhosphorIconsLight.info),
};

/// Colour + icon for a `payment_status` value.
({Color color, IconData icon}) paymentStatusStyle(
  String status,
  ColorScheme scheme,
) => switch (status) {
  'paid' => (
    color: AppColors.success.toneFor(scheme.brightness),
    icon: PhosphorIconsLight.sealCheck,
  ),
  'pending' => (
    color: AppColors.warning,
    icon: PhosphorIconsLight.hourglassMedium,
  ),
  'failed' => (
    color: AppColors.danger.toneFor(scheme.brightness),
    icon: PhosphorIconsLight.warningCircle,
  ),
  'refunded' => (
    color: AppColors.info.toneFor(scheme.brightness),
    icon: PhosphorIconsLight.arrowCounterClockwise,
  ),
  'partially_refunded' => (
    color: AppColors.info.toneFor(scheme.brightness),
    icon: PhosphorIconsLight.arrowCounterClockwise,
  ),
  _ => (color: scheme.outline, icon: PhosphorIconsLight.info),
};

/// A small tinted pill. Kept flat and bordered rather than filled so several
/// can sit side by side without shouting over the order number.
class StatusChip extends StatelessWidget {
  const StatusChip({
    super.key,
    required this.label,
    required this.color,
    this.icon,
    this.dense = false,
  });

  final String label;
  final Color color;
  final IconData? icon;
  final bool dense;

  @override
  Widget build(BuildContext context) {
    final TextStyle? style =
        (dense
                ? Theme.of(context).textTheme.labelSmall
                : Theme.of(context).textTheme.labelMedium)
            ?.copyWith(color: color, fontWeight: FontWeight.w600);

    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: dense ? AppSpacing.sm : AppSpacing.sm + AppSpacing.xs,
        vertical: dense ? AppSpacing.xs : AppSpacing.xs + 2,
      ),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (icon != null) ...<Widget>[
            Icon(icon, size: dense ? 12 : 14, color: color),
            const SizedBox(width: AppSpacing.xs),
          ],
          // On a second line rather than cut, at a large text size.
          Flexible(child: Text(label, style: style)),
        ],
      ),
    );
  }
}

/// Chip for the order's fulfilment status.
class OrderStatusChip extends StatelessWidget {
  const OrderStatusChip({super.key, required this.status, this.dense = false});

  final String status;
  final bool dense;

  @override
  Widget build(BuildContext context) {
    final ({Color color, IconData icon}) style = orderStatusStyle(
      status,
      Theme.of(context).colorScheme,
    );
    return StatusChip(
      label: humanizeStatus(status),
      color: style.color,
      icon: style.icon,
      dense: dense,
    );
  }
}

/// Chip for the order's payment status.
class PaymentStatusChip extends StatelessWidget {
  const PaymentStatusChip({
    super.key,
    required this.paymentStatus,
    this.dense = false,
  });

  final String paymentStatus;
  final bool dense;

  @override
  Widget build(BuildContext context) {
    final ({Color color, IconData icon}) style = paymentStatusStyle(
      paymentStatus,
      Theme.of(context).colorScheme,
    );
    return StatusChip(
      label: 'Payment: ${humanizeStatus(paymentStatus).toLowerCase()}',
      color: style.color,
      icon: style.icon,
      dense: dense,
    );
  }
}

/// A tinted band that says where an order is: icon, colour and one plain line,
/// with an optional second line under it (a date, a deadline).
class StatusStrip extends StatelessWidget {
  const StatusStrip({
    super.key,
    required this.status,
    this.detail,
    this.trailing,
  });

  final String status;
  final String? detail;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ({Color color, IconData icon}) style = orderStatusStyle(
      status,
      theme.colorScheme,
    );
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm + AppSpacing.xs,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: style.color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(AppRadius.sm),
      ),
      child: Row(
        children: <Widget>[
          Icon(style.icon, size: 20, color: style.color),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  orderStatusLine(status),
                  key: const Key('order-status-line'),
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: style.color,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                if (detail != null)
                  Text(
                    detail!,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
              ],
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }
}

/// A white card with a hairline border, the shape every block on the order
/// screens sits in.
class OrderPanel extends StatelessWidget {
  const OrderPanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(AppSpacing.md),
  });

  final Widget child;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Container(
      width: double.infinity,
      padding: padding,
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: theme.dividerColor),
      ),
      child: child,
    );
  }
}

/// A titled card. Every block on the detail and tracking screens uses one, so
/// they line up without each screen re-inventing padding.
class SectionCard extends StatelessWidget {
  const SectionCard({
    super.key,
    required this.title,
    required this.child,
    this.icon,
    this.trailing,
  });

  final String title;
  final Widget child;
  final IconData? icon;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return OrderPanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              if (icon != null) ...<Widget>[
                Icon(icon, size: 20, color: theme.colorScheme.primary),
                const SizedBox(width: AppSpacing.sm),
              ],
              Expanded(
                child: Text(
                  title,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              ?trailing,
            ],
          ),
          const SizedBox(height: AppSpacing.sm + AppSpacing.xs),
          child,
        ],
      ),
    );
  }
}

/// A label/value row, used for money breakdowns and payment details.
class DetailRow extends StatelessWidget {
  const DetailRow({
    super.key,
    required this.label,
    required this.value,
    this.emphasised = false,
    this.valueColor,
  });

  final String label;
  final String value;
  final bool emphasised;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final TextStyle? labelStyle = emphasised
        ? theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)
        : theme.textTheme.bodyMedium?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          );
    final TextStyle? valueStyle = emphasised
        ? theme.textTheme.titleMedium?.copyWith(
            fontWeight: FontWeight.w700,
            color: valueColor ?? theme.colorScheme.onSurface,
          )
        : theme.textTheme.bodyMedium?.copyWith(
            fontWeight: FontWeight.w600,
            color: valueColor,
          );

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Expanded(child: Text(label, style: labelStyle)),
          const SizedBox(width: AppSpacing.md),
          Flexible(
            child: Text(value, style: valueStyle, textAlign: TextAlign.right),
          ),
        ],
      ),
    );
  }
}

/// Product thumbnail with its own loading and failure states.
///
/// The history list gets one real image per order (the first line's), so it
/// passes the item count as [badge]; the detail screen has a URL per line.
class ProductThumb extends StatelessWidget {
  const ProductThumb({super.key, this.imageUrl, this.size = 56, this.badge});

  final String? imageUrl;
  final double size;

  /// Rendered over the bottom-right corner — the history list uses it for the
  /// number of items behind the one picture it has.
  final String? badge;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final BorderRadius radius = BorderRadius.circular(AppRadius.md);
    final String? url = resolveProductImageUrl(imageUrl);

    final Widget fallback = Icon(
      PhosphorIconsLight.eyeglasses,
      size: size * 0.46,
      color: theme.colorScheme.outline,
    );

    return SizedBox(
      width: size,
      height: size,
      child: Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: theme.brightness == Brightness.dark
                    ? AppColors.darkSurface
                    : AppColors.lightSurface,
                borderRadius: radius,
                border: Border.all(color: theme.dividerColor),
              ),
              child: ClipRRect(
                borderRadius: radius,
                child: (url == null || url.isEmpty)
                    ? Center(child: fallback)
                    : ProductPicture(
                        url: url,
                        cacheWidth:
                            (size * MediaQuery.devicePixelRatioOf(context))
                                .ceil(),
                        placeholder: Center(child: fallback),
                        error: Center(child: fallback),
                      ),
              ),
            ),
          ),
          if (badge != null)
            Positioned(
              right: -4,
              bottom: -4,
              child: Container(
                constraints: const BoxConstraints(minWidth: 20),
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                decoration: BoxDecoration(
                  color: theme.colorScheme.primary,
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                  border: Border.all(
                    color: theme.colorScheme.surface,
                    width: 2,
                  ),
                ),
                child: Text(
                  badge!,
                  textAlign: TextAlign.center,
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.onPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// A small muted icon + text pair: "Paid with M-Pesa", "Same-day delivery".
class MetaLine extends StatelessWidget {
  const MetaLine({
    super.key,
    required this.icon,
    required this.text,
    this.color,
    this.bold = false,
  });

  final IconData icon;
  final String text;
  final Color? color;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final Color tone = color ?? theme.colorScheme.onSurfaceVariant;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        FirstLineIcon(
          icon,
          size: 16,
          style: theme.textTheme.bodySmall,
          color: tone,
        ),
        const SizedBox(width: AppSpacing.xs + 2),
        Expanded(
          child: Text(
            text,
            style: theme.textTheme.bodySmall?.copyWith(
              color: tone,
              fontWeight: bold ? FontWeight.w600 : null,
            ),
          ),
        ),
      ],
    );
  }
}

/// A small tinted pill naming a line's lenses. Unlike a plain tag it gives
/// way to the space it has: a long lens name ends in an ellipsis instead of
/// pushing past the edge of a narrow card.
class LensChip extends StatelessWidget {
  const LensChip({super.key, required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: 3,
      ),
      decoration: BoxDecoration(
        color: scheme.primary.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(AppIcons.power, size: 13, color: scheme.primary),
          const SizedBox(width: AppSpacing.xs),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: scheme.primary,
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
