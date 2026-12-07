import 'dart:io';

import 'package:camera/camera.dart';
import 'package:flutter/services.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';

/// The two eye centres of one face, in the coordinate space ML Kit reports
/// for the image it was given, plus the head's yaw.
class EyeObservation {
  const EyeObservation({
    required this.eyeA,
    required this.eyeB,
    this.yawDegrees = 0,
  });

  final Offset eyeA;
  final Offset eyeB;
  final double yawDegrees;
}

/// Thin wrapper over ML Kit face detection, landmarks on, fast mode.
///
/// Everything runs on the device: ML Kit's face model is bundled with the
/// app (Android `com.google.mlkit:face-detection`, iOS `MLKitFaceDetection`)
/// and makes no network call. No frame or photo is stored or uploaded.
class FaceTracker {
  FaceTracker()
    : _detector = FaceDetector(
        options: FaceDetectorOptions(
          enableLandmarks: true,
          performanceMode: FaceDetectorMode.fast,
          minFaceSize: 0.15,
        ),
      );

  final FaceDetector _detector;
  bool _closed = false;

  Future<EyeObservation?> process(InputImage image) async {
    if (_closed) return null;
    final List<Face> faces = await _detector.processImage(image);
    return eyesOf(faces);
  }

  Future<EyeObservation?> processFile(String path) =>
      process(InputImage.fromFilePath(path));

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    await _detector.close();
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
