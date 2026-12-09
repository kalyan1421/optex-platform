import 'json.dart';

/// One published customer testimonial, from the public `GET /testimonials`
/// (`TestimonialDto`, SPEC-12 D). Staff curate these in the admin panel; the
/// app shows them as written and never invents one.
class Testimonial {
  const Testimonial({
    required this.id,
    required this.name,
    required this.quote,
    required this.rating,
    this.location,
  });

  final String id;
  final String name;
  final String quote;

  /// 0 to 5, as stored. Clamped so a bad row cannot draw six stars.
  final int rating;
  final String? location;

  /// Up to two initials for the avatar circle, from the name as published.
  String get initials => initialsOf(name);

  /// Null for a row with no quote or no name: there is nothing to show.
  static Testimonial? fromJson(Map<String, dynamic> json) {
    final String quote = asString(json['quote']);
    final String name = asString(json['name']);
    if (quote.isEmpty || name.isEmpty) return null;
    return Testimonial(
      id: asString(json['id']),
      name: name,
      quote: quote,
      rating: (asIntOrNull(json['rating']) ?? 0).clamp(0, 5),
      location: asStringOrNull(json['location']),
    );
  }
}

/// Up to two capital initials from a person's name ("Wanjiru Kamau" → "WK"),
/// or an empty string when there is nothing to take them from.
String initialsOf(String? name) {
  final List<String> parts = (name ?? '')
      .trim()
      .split(RegExp(r'\s+'))
      .where((String p) => p.isNotEmpty)
      .toList(growable: false);
  if (parts.isEmpty) return '';
  String firstRune(String s) => String.fromCharCode(s.runes.first);
  final String first = firstRune(parts.first);
  final String last = parts.length > 1 ? firstRune(parts.last) : '';
  return (first + last).toUpperCase();
}
