import 'dart:io';
import 'dart:math' as math;

import 'package:camera/camera.dart';
import 'package:flutter/services.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';

/// The two eye centres of one face, in the coordinate space ML Kit reports
/// for the image it was given, and which way the head faces.
class EyeObservation {
  const EyeObservation({
    required this.eyeA,
    required this.eyeB,
    this.yawDegrees = 0,
    this.pitchDegrees = 0,
  });

  final Offset eyeA;
  final Offset eyeB;

  /// Positive: turned to the right of the picture.
  final double yawDegrees;

  /// Positive: looking up.
  final double pitchDegrees;

  /// Straight enough to measure the face.
  bool get isStraight => yawDegrees.abs() < 10 && pitchDegrees.abs() < 12;
}

/// Thin wrapper over ML Kit face detection, landmarks on: fast mode for the
/// live camera, accurate mode for a single photo.
///
/// Everything runs on the device: ML Kit's face model is bundled with the
/// app (Android `com.google.mlkit:face-detection`, iOS `MLKitFaceDetection`)
/// and makes no network call. No frame or photo is stored or uploaded.
class FaceTracker {
  FaceTracker();

  static FaceDetector _open(FaceDetectorMode mode) => FaceDetector(
    options: FaceDetectorOptions(
      enableLandmarks: true,
      performanceMode: mode,
      minFaceSize: 0.15,
    ),
  );

  late final FaceDetector _live = _open(FaceDetectorMode.fast);
  FaceDetector? _still;

  /// Also gives the outline of the face. Slower, so it is only asked now and
  /// then, until the face has been measured.
  FaceDetector? _outline;
  bool _closed = false;

  Future<EyeObservation?> process(InputImage image) async {
    if (_closed) return null;
    return eyesOf(await _live.processImage(image));
  }

  Future<EyeObservation?> processFile(String path) async {
    if (_closed) return null;
    final FaceDetector still = _still ??= _open(FaceDetectorMode.accurate);
    return eyesOf(await still.processImage(InputImage.fromFilePath(path)));
  }

  /// The outline of the nearest face, in the same space as [process].
  Future<List<Offset>> outline(InputImage image) async {
    if (_closed) return const <Offset>[];
    final FaceDetector detector = _outline ??= FaceDetector(
      options: FaceDetectorOptions(enableContours: true, minFaceSize: 0.15),
    );
    final List<Face> faces = await detector.processImage(image);
    if (faces.isEmpty) return const <Offset>[];
    final Face nearest = faces.reduce(
      (Face a, Face b) => a.boundingBox.width >= b.boundingBox.width ? a : b,
    );
    return <Offset>[
      for (final math.Point<int> p
          in nearest.contours[FaceContourType.face]?.points ??
              const <math.Point<int>>[])
        Offset(p.x.toDouble(), p.y.toDouble()),
    ];
  }

  Future<List<Offset>> outlineOfFile(String path) =>
      outline(InputImage.fromFilePath(path));

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    await _live.close();
    await _still?.close();
    await _outline?.close();
  }
}

/// The largest face that has both eye landmarks.
EyeObservation? eyesOf(List<Face> faces) {
  Face? best;
  for (final Face f in faces) {
    final bool hasEyes =
        f.landmarks[FaceLandmarkType.leftEye] != null &&
        f.landmarks[FaceLandmarkType.rightEye] != null;
    if (!hasEyes) continue;
    final double area = f.boundingBox.width * f.boundingBox.height;
    if (best == null ||
        area > best.boundingBox.width * best.boundingBox.height) {
      best = f;
    }
  }
  if (best == null) return null;
  final FaceLandmark l = best.landmarks[FaceLandmarkType.leftEye]!;
  final FaceLandmark r = best.landmarks[FaceLandmarkType.rightEye]!;
  return EyeObservation(
    eyeA: Offset(l.position.x.toDouble(), l.position.y.toDouble()),
    eyeB: Offset(r.position.x.toDouble(), r.position.y.toDouble()),
    yawDegrees: best.headEulerAngleY ?? 0,
    pitchDegrees: best.headEulerAngleX ?? 0,
  );
}

/// [live] moved from the preview onto a camera still of the same moment.
///
/// Both show the middle of the same view and share its long side. The front
/// camera's preview is [mirrored]; its still is not.
EyeObservation eyesOnStill(
  EyeObservation live, {
  required Size preview,
  required Size still,
  required bool mirrored,
}) {
  final double k = math.min(
    still.width / preview.width,
    still.height / preview.height,
  );
  Offset move(Offset p) {
    final double dx = (p.dx - preview.width / 2) * k;
    return Offset(
      still.width / 2 + (mirrored ? -dx : dx),
      still.height / 2 + (p.dy - preview.height / 2) * k,
    );
  }

  return EyeObservation(
    eyeA: move(live.eyeA),
    eyeB: move(live.eyeB),
    yawDegrees: mirrored ? -live.yawDegrees : live.yawDegrees,
    pitchDegrees: live.pitchDegrees,
  );
}

const Map<DeviceOrientation, int> _orientationDegrees =
    <DeviceOrientation, int>{
      DeviceOrientation.portraitUp: 0,
      DeviceOrientation.landscapeLeft: 90,
      DeviceOrientation.portraitDown: 180,
      DeviceOrientation.landscapeRight: 270,
    };

/// The rotation to hand ML Kit for a stream frame (official example logic).
int streamRotationDegrees(
  CameraDescription camera,
  DeviceOrientation deviceOrientation,
) {
  final int sensor = camera.sensorOrientation;
  if (Platform.isIOS) return sensor;
  final int device = _orientationDegrees[deviceOrientation] ?? 0;
  return camera.lensDirection == CameraLensDirection.front
      ? (sensor + device) % 360
      : (sensor - device + 360) % 360;
}

/// Wraps a camera stream frame for ML Kit, or null for a format it cannot
/// read (the controller asks for NV21 on Android and BGRA on iOS).
InputImage? inputImageFromCameraImage(CameraImage image, int rotationDegrees) {
  final InputImageRotation? rotation = InputImageRotationValue.fromRawValue(
    rotationDegrees,
  );
  final InputImageFormat? format = InputImageFormatValue.fromRawValue(
    image.format.raw as int,
  );
  if (rotation == null || format == null) return null;
  if (Platform.isAndroid && format != InputImageFormat.nv21) return null;
  if (Platform.isIOS && format != InputImageFormat.bgra8888) return null;
  if (image.planes.length != 1) return null;
  final Plane plane = image.planes.first;
  return InputImage.fromBytes(
    bytes: plane.bytes,
    metadata: InputImageMetadata(
      size: Size(image.width.toDouble(), image.height.toDouble()),
      rotation: rotation,
      format: format,
      bytesPerRow: plane.bytesPerRow,
    ),
  );
}

/// Stream format to request from the camera plugin for ML Kit.
ImageFormatGroup get mlKitStreamFormat =>
    Platform.isIOS ? ImageFormatGroup.bgra8888 : ImageFormatGroup.nv21;
