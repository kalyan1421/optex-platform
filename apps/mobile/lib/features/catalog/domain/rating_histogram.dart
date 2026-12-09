import 'review.dart';

/// How many of the returned reviews gave each star rating, 5 down to 1.
///
/// Computed from the reviews the API actually sent (newest first, capped at
/// 50 server-side), not from the aggregate count, so every bar is a real
/// tally. When the list is shorter than the aggregate, [sampleSize] says how
/// many reviews the bars describe.
class RatingHistogram {
  const RatingHistogram._(this._counts, this.sampleSize);

  factory RatingHistogram.from(Iterable<ProductReview> reviews) {
    final List<int> counts = List<int>.filled(5, 0);
    int n = 0;
    for (final ProductReview r in reviews) {
      if (r.rating < 1 || r.rating > 5) continue;
      counts[r.rating - 1]++;
      n++;
    }
    return RatingHistogram._(List<int>.unmodifiable(counts), n);
  }

  final List<int> _counts;

  /// Reviews counted, i.e. those with a 1–5 rating.
  final int sampleSize;

  /// Reviews that gave exactly [stars] (1–5).
  int countFor(int stars) => stars < 1 || stars > 5 ? 0 : _counts[stars - 1];

  /// Share of the sample that gave [stars], 0..1. Zero for an empty sample.
  double shareFor(int stars) =>
      sampleSize == 0 ? 0 : countFor(stars) / sampleSize;

  bool get isEmpty => sampleSize == 0;
}
