import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../domain/frame_model.dart';
import '../domain/try_on_asset.dart';

/// Where the bundled copy of the storefront's manifest lives.
const String kTryOnManifestAsset = 'assets/tryon/tryon-manifest.json';

/// The frames that can be tried on. Bundled, so the product page can decide
/// whether to show "Try on" with no network round trip (same as the web).
/// A missing or unreadable asset means no try-on, never an error screen.
final tryOnManifestProvider = FutureProvider<TryOnManifest>((Ref ref) async {
  try {
    return TryOnManifest.parse(
      await rootBundle.loadString(kTryOnManifestAsset),
    );
  } on FlutterError {
    return TryOnManifest.empty;
  }
});

/// Written by `tool/make_tryon_3d.py`.
const String kFrameModelsAsset = 'assets/branding/tryon_frames.json';

/// The frames that can be drawn in 3D. One that is missing here still works:
/// it is drawn with its flat overlay.
final frameModelsProvider = FutureProvider<Map<String, FrameModel>>((
  Ref ref,
) async {
  try {
    return FrameModel.parseAll(await rootBundle.loadString(kFrameModelsAsset));
  } on Object {
    return const <String, FrameModel>{};
  }
});
