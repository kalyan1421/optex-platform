import 'package:intl/intl.dart';

/// Opening hours for one weekday: `[open, close]` as 24h `HH:MM`, or null when
/// the branch is closed that day (`BranchHoursDto`).
class DayHours {
  const DayHours({required this.open, required this.close});

  final String open;
  final String close;

  /// `"09:00"` -> minutes since midnight, or null when unparseable. Bad data
  /// is treated as "we don't know", never as midnight.
  static int? _minutes(String hhmm) {
    final List<String> parts = hhmm.split(':');
    if (parts.length != 2) return null;
    final int? h = int.tryParse(parts[0]);
    final int? m = int.tryParse(parts[1]);
    if (h == null || m == null || h > 23 || m > 59) return null;
    return h * 60 + m;
  }

  int? get openMinutes => _minutes(open);
  int? get closeMinutes => _minutes(close);

  /// `"9:00 AM"`, or the raw string when it does not parse.
  String get openDisplay => _format(open) ?? open;

  /// `"6:00 PM"`, or the raw string when it does not parse.
  String get closeDisplay => _format(close) ?? close;

  /// `"9:00 AM – 6:00 PM"`. Falls back to the raw strings if either side does
  /// not parse, which is still more useful than hiding the row.
  String get display {
    final String? o = _format(open);
    final String? c = _format(close);
    if (o == null || c == null) return '$open – $close';
    return '$o – $c';
  }

  static String? _format(String hhmm) {
    final int? mins = _minutes(hhmm);
    if (mins == null) return null;
    final DateTime t = DateTime(2000, 1, 1, mins ~/ 60, mins % 60);
    return DateFormat.jm().format(t);
  }

  static DayHours? fromJson(dynamic value) {
    if (value is! List || value.length < 2) return null;
    final String open = value[0].toString();
    final String close = value[1].toString();
    if (open.isEmpty || close.isEmpty) return null;
    return DayHours(open: open, close: close);
  }
}

/// A week of opening hours, keyed by `DateTime.weekday` (1 = Monday).
class BranchHours {
  const BranchHours(this._byWeekday);

  final Map<int, DayHours> _byWeekday;

  static const List<String> _keys = <String>[
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
    'sun',
  ];

  static const List<String> _labels = <String>[
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ];

  bool get isEmpty => _byWeekday.isEmpty;

  DayHours? forWeekday(int weekday) => _byWeekday[weekday];

  /// Whether the branch lists hours on [weekday] (1 = Monday, 7 = Sunday).
  bool opensOn(int weekday) => _byWeekday[weekday] != null;

  static String labelFor(int weekday) => _labels[weekday - 1];

  /// All seven days in order, so a closed day renders as "Closed" rather than
  /// disappearing from the list.
  List<(int weekday, DayHours? hours)> get week => <(int, DayHours?)>[
    for (int d = 1; d <= 7; d++) (d, _byWeekday[d]),
  ];

  /// Whether the branch is open at [now]. Null when the day has no hours data
  /// at all — "unknown" and "closed" are different answers and only one of
  /// them should be shown as a red chip.
  bool? isOpenAt(DateTime now) {
    if (isEmpty) return null;
    final DayHours? today = _byWeekday[now.weekday];
    if (today == null) return false;
    final int? open = today.openMinutes;
    final int? close = today.closeMinutes;
    if (open == null || close == null) return null;
    final int mins = now.hour * 60 + now.minute;
    // A close time at or before the open time means the branch trades past
    // midnight; treat the window as wrapping rather than as always-closed.
    if (close <= open) return mins >= open || mins < close;
    return mins >= open && mins < close;
  }

  factory BranchHours.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const BranchHours(<int, DayHours>{});
    final Map<int, DayHours> out = <int, DayHours>{};
    for (int i = 0; i < _keys.length; i++) {
      final DayHours? day = DayHours.fromJson(json[_keys[i]]);
      if (day != null) out[i + 1] = day;
    }
    return BranchHours(out);
  }
}

/// Open, closed, or not knowable from the data we have.
enum OpenState { open, closed, unknown }

/// What a branch card says about right now: a headline ("Open now") and a
/// detail ("until 6:00 PM"), worked out from the weekly hours and any closure
/// known for today.
class BranchStatus {
  const BranchStatus(this.state, this.headline, [this.detail]);

  final OpenState state;
  final String headline;
  final String? detail;

  /// [now] is Nairobi wall-clock time. [closure] is today's closure reason,
  /// which overrides the weekly hours.
  static BranchStatus of(BranchHours hours, DateTime now, {String? closure}) {
    if (closure != null) {
      return BranchStatus(OpenState.closed, 'Closed today', closure);
    }
    if (hours.isEmpty) {
      return const BranchStatus(
        OpenState.unknown,
        'Hours not listed',
        'call ahead',
      );
    }
    final DayHours? today = hours.forWeekday(now.weekday);
    final bool? open = hours.isOpenAt(now);
    if (open == null) {
      return BranchStatus(
        OpenState.unknown,
        'Today',
        today?.display ?? 'call ahead',
      );
    }
    if (open) {
      return BranchStatus(
        OpenState.open,
        'Open now',
        'until ${today!.closeDisplay}',
      );
    }
    final int mins = now.hour * 60 + now.minute;
    final int? opensAt = today?.openMinutes;
    if (today != null && opensAt != null && mins < opensAt) {
      return BranchStatus(
        OpenState.closed,
        'Closed now',
        'opens ${today.openDisplay}',
      );
    }
    for (int ahead = 1; ahead <= 7; ahead++) {
      final int weekday = (now.weekday - 1 + ahead) % 7 + 1;
      final DayHours? next = hours.forWeekday(weekday);
      if (next == null) continue;
      final String day = ahead == 1
          ? 'tomorrow'
          : BranchHours.labelFor(weekday);
      return BranchStatus(
        OpenState.closed,
        today == null ? 'Closed today' : 'Closed now',
        'opens $day ${next.openDisplay}',
      );
    }
    return const BranchStatus(OpenState.closed, 'Closed now');
  }
}

/// Mirrors `BranchRow` (`apps/api/src/modules/branches/branches.service.ts`).
class Branch {
  const Branch({
    required this.id,
    required this.slug,
    required this.name,
    required this.hours,
    required this.isActive,
    this.address,
    this.phone,
    this.lat,
    this.lng,
    this.town,
    this.mapsUrl,
  });

  final String id;
  final String slug;
  final String name;
  final String? address;
  final String? phone;
  final double? lat;
  final double? lng;

  /// Town/city (migration 0076).
  final String? town;

  /// Client-supplied map share link; the directions target when the branch
  /// has no coordinates.
  final String? mapsUrl;
  final BranchHours hours;
  final bool isActive;

  bool get hasCoordinates => lat != null && lng != null;

  factory Branch.fromJson(Map<String, dynamic> json) => Branch(
    id: json['id'] as String,
    slug: json['slug'] as String? ?? '',
    name: json['name'] as String? ?? 'Branch',
    address: json['address'] as String?,
    phone: json['phone'] as String?,
    lat: (json['lat'] as num?)?.toDouble(),
    lng: (json['lng'] as num?)?.toDouble(),
    town: json['town'] as String?,
    mapsUrl: json['maps_url'] as String?,
    hours: BranchHours.fromJson(json['hours'] as Map<String, dynamic>?),
    isActive: json['is_active'] as bool? ?? true,
  );
}

/// A branch paired with how far away it is, in metres. [distanceMetres] is
/// null whenever we have no fix or the branch has no coordinates.
class BranchDistance {
  const BranchDistance({required this.branch, this.distanceMetres});

  final Branch branch;
  final double? distanceMetres;

  /// `"1.4 km"` / `"320 m"`. Null when unknown, so the caller can omit the
  /// line entirely rather than print a placeholder.
  String? get distanceLabel {
    final double? d = distanceMetres;
    if (d == null) return null;
    if (d < 1000) return '${d.round()} m away';
    return '${(d / 1000).toStringAsFixed(d < 10000 ? 1 : 0)} km away';
  }
}

/// What the locator's search box and filter chips currently ask for.
///
/// Every option is built from data the API actually returns: the hours map
/// (open now, open on Sunday) and the branch's town. There is no county on a
/// branch row, so the area chips are towns.
class BranchFilter {
  const BranchFilter({
    this.query = '',
    this.openNow = false,
    this.openSunday = false,
    this.town,
  });

  final String query;
  final bool openNow;
  final bool openSunday;
  final String? town;

  bool get isActive =>
      query.trim().isNotEmpty || openNow || openSunday || town != null;

  BranchFilter copyWith({
    String? query,
    bool? openNow,
    bool? openSunday,
    String? town,
    bool clearTown = false,
  }) => BranchFilter(
    query: query ?? this.query,
    openNow: openNow ?? this.openNow,
    openSunday: openSunday ?? this.openSunday,
    town: clearTown ? null : (town ?? this.town),
  );

  /// Narrows [branches], keeping their order (distance or A–Z).
  ///
  /// [now] is Nairobi wall-clock time (see `nairobiWallClock`). [closedToday]
  /// holds the closure reasons already known for today — a branch closed for
  /// a public holiday is not "open now", whatever its weekly hours say.
  List<BranchDistance> apply(
    List<BranchDistance> branches, {
    required DateTime now,
    Map<String, String> closedToday = const <String, String>{},
  }) {
    final String q = query.trim().toLowerCase();
    return <BranchDistance>[
      for (final BranchDistance e in branches)
        if (_matches(e.branch, q, now, closedToday)) e,
    ];
  }

  bool _matches(
    Branch b,
    String q,
    DateTime now,
    Map<String, String> closedToday,
  ) {
    if (q.isNotEmpty) {
      final String haystack = <String?>[
        b.name,
        b.address,
        b.town,
      ].whereType<String>().join(' ').toLowerCase();
      if (!haystack.contains(q)) return false;
    }
    if (openNow) {
      if (closedToday.containsKey(b.id)) return false;
      if (b.hours.isOpenAt(now) != true) return false;
    }
    if (openSunday && !b.hours.opensOn(DateTime.sunday)) return false;
    if (town != null && (b.town?.trim() ?? '') != town) return false;
    return true;
  }

  /// Towns worth offering as chips: at least two distinct ones, sorted.
  static List<String> townsOf(Iterable<Branch> branches) {
    final Set<String> towns = <String>{
      for (final Branch b in branches)
        if (b.town?.trim().isNotEmpty ?? false) b.town!.trim(),
    };
    if (towns.length < 2) return const <String>[];
    return towns.toList()..sort();
  }

  /// Whether "Open Sunday" would change anything: some branches open on a
  /// Sunday and some do not.
  static bool sundayMatters(Iterable<Branch> branches) {
    int open = 0;
    int total = 0;
    for (final Branch b in branches) {
      total++;
      if (b.hours.opensOn(DateTime.sunday)) open++;
    }
    return open > 0 && open < total;
  }
}
