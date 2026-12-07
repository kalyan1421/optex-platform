import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/theme/app_spacing.dart';
import '../../domain/branch.dart';

/// OpenStreetMap view of every branch that has coordinates.
///
/// Branches without coordinates are simply not plotted — they stay in the list
/// below, with directions via their Maps link. Nothing is geocoded on device.
///
/// Tiles come from the public OSM tile server; its usage policy requires the
/// attribution (shown bottom-right, tappable) and an identifying user agent
/// package name. A high-traffic launch should move to a commercial or
/// self-hosted tile provider.
class BranchMap extends StatelessWidget {
  const BranchMap({super.key, required this.branches, required this.onTap});

  /// Only branches with [Branch.hasCoordinates]; the caller filters.
  final List<Branch> branches;
  final ValueChanged<Branch> onTap;

  static const double height = 240;
  static const LatLng _kenya = LatLng(0.0236, 37.9062);

  MapOptions _options() {
    final List<LatLng> points = <LatLng>[
      for (final Branch b in branches) LatLng(b.lat!, b.lng!),
    ];
    if (points.length == 1) {
      return MapOptions(initialCenter: points.first, initialZoom: 14);
    }
    if (points.isEmpty) {
      return const MapOptions(initialCenter: _kenya, initialZoom: 6);
    }
    return MapOptions(
      initialCameraFit: CameraFit.coordinates(
        coordinates: points,
        padding: const EdgeInsets.all(AppSpacing.xl),
        maxZoom: 13,
      ),
      interactionOptions: const InteractionOptions(
        flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);

    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: SizedBox(
        height: height,
        child: FlutterMap(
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
                    width: 40,
                    height: 40,
                    alignment: Alignment.topCenter,
                    child: Semantics(
                      button: true,
                      label: b.name,
                      child: GestureDetector(
                        onTap: () => onTap(b),
                        child: Icon(
                          Icons.location_on_rounded,
                          size: 40,
                          color: theme.colorScheme.primary,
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
        ),
      ),
    );
  }
}
