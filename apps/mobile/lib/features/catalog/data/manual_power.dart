/// A prescription the customer types in (`POST /prescriptions/manual`,
/// migration 0108), plus the scales the form offers.
///
/// Ranges and steps mirror `ManualPrescriptionDto` and the cross-field rules
/// mirror `manual-prescription.rules.ts` in the API, so a mistake is shown
/// beside the field instead of coming back as a 400. The API checks again.
library;

/// The values a prescription can hold, as the form offers them.
abstract final class PowerScale {
  static const double step = 0.25;
  static const double sphereMin = -20;
  static const double sphereMax = 20;
  static const double cylMin = -6;
  static const double cylMax = 6;
  static const int axisMin = 0;
  static const int axisMax = 180;
  static const double addMin = 0.25;
  static const double addMax = 4;
  static const double pdStep = 0.5;
  static const double pdMin = 50;
  static const double pdMax = 80;
  static const double pdEyeMin = 25;
  static const double pdEyeMax = 40;

  /// Every sphere from −20.00 to +20.00 in 0.25 steps.
  static final List<double> spheres = _range(sphereMin, sphereMax, step);

  /// Every cylinder from −6.00 to +6.00 in 0.25 steps, without 0.00 —
  /// "no cylinder" is the toggle being off.
  static final List<double> cylinders = _range(
    cylMin,
    cylMax,
    step,
  ).where((double v) => v != 0).toList(growable: false);

  /// Reading additions from +0.25 to +4.00.
  static final List<double> adds = _range(addMin, addMax, step);

  /// Pupillary distance for both eyes, 50–80 mm in 0.5 mm steps.
  static final List<double> pds = _range(pdMin, pdMax, pdStep);

  /// Pupillary distance per eye, 25–40 mm in 0.5 mm steps.
  static final List<double> pdsPerEye = _range(pdEyeMin, pdEyeMax, pdStep);

  static List<double> _range(double from, double to, double by) {
    final int count = ((to - from) / by).round();
    return List<double>.generate(
      count + 1,
      (int i) => from + i * by,
      growable: false,
    );
  }
}

/// "+1.25", "−0.50", "0.00" — always signed, as prescriptions are written,
/// with a true minus sign. A dash for no value.
String formatPower(double? value) {
  if (value == null) return '—';
  if (value == 0) return '0.00';
  final String digits = value.abs().toStringAsFixed(2);
  return value > 0 ? '+$digits' : '−$digits';
}

/// "90°", or a dash.
String formatAxis(int? value) => value == null ? '—' : '$value°';

/// "62", "31.5", or a dash.
String formatPd(double? value) {
  if (value == null) return '—';
  return value == value.roundToDouble()
      ? value.toStringAsFixed(0)
      : value.toStringAsFixed(1);
}

/// What the customer typed. `right` is OD and `left` is OS on paper.
class ManualPowerInput {
  const ManualPowerInput({
    this.sphereRight,
    this.sphereLeft,
    this.cylRight,
    this.cylLeft,
    this.axisRight,
    this.axisLeft,
    this.addRight,
    this.addLeft,
    this.pd,
    this.pdRight,
    this.pdLeft,
  });

  final double? sphereRight;
  final double? sphereLeft;
  final double? cylRight;
  final double? cylLeft;
  final int? axisRight;
  final int? axisLeft;
  final double? addRight;
  final double? addLeft;
  final double? pd;
  final double? pdRight;
  final double? pdLeft;

  /// Problems in plain words, empty when the input can be sent.
  List<String> problems() {
    final List<String> out = <String>[];
    if (sphereRight == null || sphereLeft == null) {
      out.add('Choose the sphere (SPH) for both eyes.');
    }
    for (final (String eye, double? cyl, int? axis)
        in <(String, double?, int?)>[
          ('right', cylRight, axisRight),
          ('left', cylLeft, axisLeft),
        ]) {
      final bool hasCyl = cyl != null && cyl != 0;
      if (hasCyl && axis == null) {
        out.add('Add the axis for your $eye eye. It goes with the cylinder.');
      }
      if (axis != null && !hasCyl) {
        out.add('Add the cylinder (CYL) for your $eye eye, or clear its axis.');
      }
      if (axis != null &&
          (axis < PowerScale.axisMin || axis > PowerScale.axisMax)) {
        out.add('The axis for your $eye eye must be between 0 and 180.');
      }
    }
    final int perEye = <double?>[pdRight, pdLeft].nonNulls.length;
    if (pd != null && perEye > 0) {
      out.add('Give your PD as one number or one per eye, not both.');
    } else if (perEye == 1) {
      out.add('Give the PD for both eyes.');
    }
    return out;
  }

  bool get isValid => problems().isEmpty;

  /// The body of `POST /prescriptions/manual`. An axis without a cylinder is
  /// left out; [problems] stops one from getting this far.
  Map<String, dynamic> toJson() {
    final bool cylR = cylRight != null && cylRight != 0;
    final bool cylL = cylLeft != null && cylLeft != 0;
    return <String, dynamic>{
      'sphere_od': sphereRight,
      'sphere_os': sphereLeft,
      if (cylR) 'cyl_od': cylRight,
      if (cylL) 'cyl_os': cylLeft,
      if (cylR && axisRight != null) 'axis_od': axisRight,
      if (cylL && axisLeft != null) 'axis_os': axisLeft,
      if (addRight != null) 'add_od': addRight,
      if (addLeft != null) 'add_os': addLeft,
      if (pd != null) 'pd': pd,
      if (pdRight != null) 'pd_od': pdRight,
      if (pdLeft != null) 'pd_os': pdLeft,
    };
  }
}
