# R8 keep rules for the OPTEX release build.
# Flutter's own engine rules are added by the Flutter Gradle plugin; these cover
# the plugins that use reflection or JNI.

# Readable Crashlytics stack traces (mapping files are uploaded by the
# Crashlytics Gradle plugin).
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keep public class * extends java.lang.Exception
-renamesourcefileattribute SourceFile

# Firebase (core, messaging, crashlytics, remote config).
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.firebase.**
-dontwarn com.google.android.gms.**

# webview_flutter: JavaScript channels are invoked by name from JS.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class io.flutter.plugins.webviewflutter.** { *; }

# flutter_local_notifications serialises scheduled notifications with Gson.
-keep class com.dexterous.** { *; }
-keep class com.google.gson.reflect.TypeToken { *; }
-keep class * extends com.google.gson.reflect.TypeToken
-keepattributes Signature
-keep,allowobfuscation,allowshrinking class com.google.gson.reflect.TypeToken
-keep,allowobfuscation,allowshrinking class * extends com.google.gson.reflect.TypeToken

# Google Play Core (Flutter deferred components references; not used).
-dontwarn com.google.android.play.core.**
