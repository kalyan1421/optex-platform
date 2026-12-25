import 'package:flutter/material.dart';

import '../../../../core/models/money.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/checkout_draft.dart';
import '../../domain/delivery_options.dart';

/// Delivery fee for a zone-priced choice (SPEC-12 F): a home delivery whose
/// county falls in a configured zone, or a pickup station. Also carries the
/// same-day switch when that zone offers it right now.
///
/// Display only — `place_order` prices the order and refuses a same-day
/// choice after the cutoff. Never shown when no zones are configured; the
/// existing [DeliveryQuoteCard] covers that case unchanged.
class ZoneDeliveryCard extends StatelessWidget {
  const ZoneDeliveryCard({
    super.key,
    required this.options,
    required this.option,
    required this.subtotalKes,
    required this.county,
    required this.sameDay,
    required this.onSameDayChanged,
    this.stationId,
  });

  final DeliveryOptions options;
  final DeliveryOption option;
  final num subtotalKes;
  final String county;
  final String? stationId;
  final bool sameDay;
  final ValueChanged<bool> onSameDayChanged;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool isStation = option == DeliveryOption.station;
    final DeliveryZone? zone = isStation
        ? options.zone(options.station(stationId)?.zoneId)
        : options.zoneForCounty(county);
    final bool sameDayOffered = !isStation && (zone?.sameDayOffered ?? false);
    final num? fee = options.feeFor(
      option: option,
      subtotalKes: subtotalKes,
      county: county,
      stationId: stationId,
      sameDay: sameDay && sameDayOffered,
    );

    // A Material, so the switch row's press ripple shows on it.
    return Material(
      key: const Key('zone-delivery-card'),
      color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.4),
      borderRadius: BorderRadius.circular(AppRadius.lg),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: <Widget>[
                Flexible(
                  child: Text(
                    isStation
                        ? 'Pickup station${zone == null ? '' : ' · ${zone.name}'}'
                        : 'Delivery${zone == null ? '' : ' · ${zone.name}'}',
                    style: theme.textTheme.bodyMedium,
                  ),
                ),
                Text(
                  fee == null
                      ? 'Choose a station'
                      : fee == 0
                      ? 'Free'
                      : formatKes(fee),
                  key: const Key('zone-delivery-fee'),
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
            if (zone?.freeFromKes != null) ...<Widget>[
              const SizedBox(height: AppSpacing.xs),
              Text(
                'Free from ${formatKes(zone!.freeFromKes!)}'
                '${sameDayOffered ? ' (same-day fee still applies)' : ''}.',
                style: theme.textTheme.bodySmall,
              ),
            ],
            if (sameDayOffered) ...<Widget>[
              const SizedBox(height: AppSpacing.xs),
              SwitchListTile(
                key: const Key('checkout-same-day'),
                contentPadding: EdgeInsets.zero,
                value: sameDay,
                onChanged: onSameDayChanged,
                title: const Text('Same-day delivery'),
                subtitle: Text(
                  <String>[
                    if ((zone!.sameDayFeeKes ?? 0) > 0)
                      '+${formatKes(zone.sameDayFeeKes!)}',
                    if (zone.sameDayCutoff != null)
                      'order before ${zone.sameDayCutoff} (Nairobi time)',
                  ].join(' · '),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
