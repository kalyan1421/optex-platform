import java.io.FileInputStream
import java.net.URI
import java.util.Base64
import java.util.Properties

plugins {
    id("com.android.application")
    id("com.google.gms.google-services")
    id("com.google.firebase.crashlytics")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Release signing. `android/key.properties` (git-ignored, never committed)
// holds storeFile / storePassword / keyAlias / keyPassword for the upload key.
// Template and instructions: apps/mobile/README.md ("Android signing").
val keystorePropertiesFile = rootProject.file("key.properties")
val keystoreProperties = Properties()
val hasReleaseKeystore = keystorePropertiesFile.exists()
if (hasReleaseKeystore) {
    FileInputStream(keystorePropertiesFile).use { keystoreProperties.load(it) }
}

// App Links host (Android intent filters, see AndroidManifest.xml). Derived
// from the same `--dart-define=OPTEX_WEB_URL=...` the Dart code reads, so the
// host the app claims and the host it builds links for cannot drift apart.
// Flutter hands dart-defines to Gradle as a comma-separated list of base64
// `KEY=VALUE` strings. Override explicitly with `-PoptexWebHost=example.com`.
// Changing the host also needs the matching assetlinks.json on that host; see
// apps/mobile/README.md ("App Links / Universal Links").
val defaultWebHost = "optex-staging.vercel.app"
val optexWebHost: String = (project.findProperty("optexWebHost") as String?)
    ?: (project.findProperty("dart-defines") as String?)
        ?.split(",")
        ?.mapNotNull { encoded ->
            runCatching {
                String(Base64.getDecoder().decode(encoded), Charsets.UTF_8)
            }.getOrNull()
        }
        ?.firstOrNull { it.startsWith("OPTEX_WEB_URL=") }
        ?.substringAfter("=")
        ?.let { runCatching { URI(it).host }.getOrNull() }
        ?.takeIf { it.isNotBlank() }
    ?: defaultWebHost

android {
    namespace = "ke.co.optex.mobile"
    // Pinned explicitly rather than inherited from the Flutter SDK, so a
    // Flutter upgrade cannot silently move the target API under Play's policy.
    compileSdk = 36
    ndkVersion = flutter.ndkVersion

    compileOptions {
        // flutter_local_notifications (P0-10) uses java.time, which does not
        // exist below API 26. Desugaring back-fills it for our minSdk 24 floor;
        // without it the build fails outright at CheckAarMetadata.
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "ke.co.optex.mobile"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        // SPEC-11 P0-13. StatCounter Kenya (Aug 2026) puts Android 11+ at
        // 83.8% of mobile traffic and Android 13-16 at 61.2%, so API 24 is
        // already the conservative floor — not a compromise for old devices.
        minSdk = 24
        targetSdk = 36
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["optexWebHost"] = optexWebHost
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
                storeFile = keystoreProperties.getProperty("storeFile")?.let { file(it) }
                storePassword = keystoreProperties.getProperty("storePassword")
            }
        }
    }

    buildTypes {
        release {
            if (hasReleaseKeystore) {
                signingConfig = signingConfigs.getByName("release")
            } else {
                // Lets `flutter run --release` work on a dev machine, but a
                // debug-signed bundle is rejected by Play — so say so loudly.
                logger.warn(
                    "\n" +
                        "WARNING: android/key.properties not found — the RELEASE build is " +
                        "signed with the DEBUG key.\n" +
                        "WARNING: Play Console will reject this bundle. See apps/mobile/README.md " +
                        "(Android signing).\n",
                )
                signingConfig = signingConfigs.getByName("debug")
            }
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }
}

dependencies {
    // Required by isCoreLibraryDesugaringEnabled above.
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
