import 'dart:math' as math;

import 'checkout_draft.dart';

/// A point on the map, for sorting pickup branches by distance.
typedef GeoPoint = ({double lat, double lng});

/// A branch with its distance from the customer, when that is known.
class BranchOption {
  const BranchOption({required this.branch, this.distanceKm});

  final PickupBranch branch;
  final double? distanceKm;

  /// "850 m" / "2.4 km" / "38 km", or null when the distance is unknown.
  String? get distanceLabel {
    final double? km = distanceKm;
    if (km == null) return null;
    if (km < 1) return '${(km * 1000).round()} m';
    if (km < 10) return '${km.toStringAsFixed(1)} km';
    return '${km.round()} km';
  }
}

/// Great-circle distance in kilometres. Display only: it sorts a short list,
/// so the spherical-earth error (well under 1%) does not matter.
double distanceKm(GeoPoint a, GeoPoint b) {
  const double earthKm = 6371;
  double rad(double deg) => deg * math.pi / 180;
  final double dLat = rad(b.lat - a.lat);
  final double dLng = rad(b.lng - a.lng);
  final double h =
      math.sin(dLat / 2) * math.sin(dLat / 2) +
      math.cos(rad(a.lat)) *
          math.cos(rad(b.lat)) *
          math.sin(dLng / 2) *
          math.sin(dLng / 2);
  return 2 * earthKm * math.asin(math.min(1, math.sqrt(h)));
}

/// The branches matching [query], nearest first when [origin] is known and
/// alphabetical otherwise. Branches without coordinates sink below the ones
/// with a distance rather than disappearing — they are still real shops.
List<BranchOption> branchOptions(
  List<PickupBranch> branches, {
  GeoPoint? origin,
  String query = '',
}) {
  final String q = query.trim().toLowerCase();
  final List<BranchOption> out = <BranchOption>[
    for (final PickupBranch b in branches)
      if (q.isEmpty ||
          b.name.toLowerCase().contains(q) ||
          (b.address ?? '').toLowerCase().contains(q) ||
          (b.town ?? '').toLowerCase().contains(q))
        BranchOption(
          branch: b,
          distanceKm: origin != null && b.hasCoordinates
              ? distanceKm(origin, (lat: b.lat!, lng: b.lng!))
              : null,
        ),
  ];
  out.sort((BranchOption a, BranchOption b) {
    final double? da = a.distanceKm;
    final double? db = b.distanceKm;
    if (da != null && db != null && da != db) return da.compareTo(db);
    if (da != null && db == null) return -1;
    if (da == null && db != null) return 1;
    return a.branch.name.toLowerCase().compareTo(b.branch.name.toLowerCase());
  });
  return out;
}
