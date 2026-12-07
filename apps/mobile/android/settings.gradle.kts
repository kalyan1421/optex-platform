pluginManagement {
    val flutterSdkPath =
        run {
            val properties = java.util.Properties()
            file("local.properties").inputStream().use { properties.load(it) }
            val flutterSdkPath = properties.getProperty("flutter.sdk")
            require(flutterSdkPath != null) { "flutter.sdk not set in local.properties" }
            flutterSdkPath
        }

    includeBuild("$flutterSdkPath/packages/flutter_tools/gradle")

    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

plugins {
    id("dev.flutter.flutter-plugin-loader") version "1.0.0"
    id("com.android.application") version "9.1.0" apply false
    id("org.jetbrains.kotlin.android") version "2.4.0" apply false
    // Processes android/app/google-services.json. Without it the file is inert
    // and FirebaseApp.initializeApp finds no options at runtime.
    id("com.google.gms.google-services") version "4.4.2" apply false
    // Uploads R8 mapping files so Crashlytics stack traces are readable.
    id("com.google.firebase.crashlytics") version "3.0.6" apply false
}

include(":app")
