import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../../ui_kit/phosphor.dart';
import '../../../ui_kit/ui_kit.dart';
import '../../domain/branch.dart';

/// OpenStreetMap view of every branch that has coordinates.
///
/// Branches without coordinates are simply not plotted — they stay in the list
/// view, with directions via their Maps link. Nothing is geocoded on device.
///
/// Tiles come from the public OSM tile server; its usage policy requires the
/// attribution (shown bottom-right, tappable) and an identifying user agent
/// package name. A high-traffic launch should move to a commercial or
/// self-hosted tile provider.
class BranchMap extends StatelessWidget {
  const BranchMap({
    super.key,
    required this.branches,
    required this.onTap,
    this.height,
    this.selectedId,
  });

  /// Only branches with [Branch.hasCoordinates]; the caller filters.
  final List<Branch> branches;
  final ValueChanged<Branch> onTap;

  /// Fixed height, or null to fill whatever the parent gives it.
  final double? height;

  /// The pin drawn larger and in the accent colour.
  final String? selectedId;

  static const LatLng _kenya = LatLng(0.0236, 37.9062);

  MapOptions _options() {
    final List<LatLng> points = <LatLng>[
      for (final Branch b in branches) LatLng(b.lat!, b.lng!),
    ];
    const InteractionOptions interaction = InteractionOptions(
      flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
    );
    if (points.length == 1) {
      return MapOptions(
        initialCenter: points.first,
        initialZoom: 14,
        interactionOptions: interaction,
      );
    }
    if (points.isEmpty) {
      return const MapOptions(
        initialCenter: _kenya,
        initialZoom: 6,
        interactionOptions: interaction,
      );
    }
    return MapOptions(
      initialCameraFit: CameraFit.coordinates(
        coordinates: points,
        padding: const EdgeInsets.all(AppSpacing.xl),
        maxZoom: 13,
      ),
      interactionOptions: interaction,
    );
  }

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;

    final Widget map = FlutterMap(
      options: _options(),
      children: <Widget>[
        TileLayer(
          urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          userAgentPackageName: 'ke.co.optex.mobile',
        ),
        MarkerLayer(
          markers: <Marker>[
            for (final Branch b in branches)
              Marker(
                point: LatLng(b.lat!, b.lng!),
                width: 44,
                height: 44,
                alignment: Alignment.topCenter,
                child: Semantics(
                  button: true,
                  label: b.name,
                  child: GestureDetector(
                    onTap: () => onTap(b),
                    child: AnimatedScale(
                      scale: b.id == selectedId ? 1.15 : 1,
                      duration: AppMotion.fast,
                      child: Icon(
                        PhosphorIconsFill.mapPin,
                        size: 40,
                        color: b.id == selectedId
                            ? scheme.secondary
                            : scheme.primary,
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
        SimpleAttributionLayer.singleLink(
          text: '© OpenStreetMap contributors',
          onTap: () => launchUrl(
            Uri.parse('https://www.openstreetmap.org/copyright'),
            mode: LaunchMode.externalApplication,
          ),
        ),
      ],
    );

    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: Theme.of(context).dividerColor),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(AppRadius.lg),
        child: height == null ? map : SizedBox(height: height, child: map),
      ),
    );
  }
}
