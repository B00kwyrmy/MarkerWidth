# ── MarkerSize R8 keep-rules ──────────────────────────────────────────────────
# R8 shrinking strips unused classes from the native APK (app.npk). React Native's
# own AAR ships consumer keep-rules for its bridge, so we only need to protect the
# parts R8 can't see are used:
#
# 1. This plugin's OWN classes. The Supernote PluginHost instantiates the native
#    ReactPackage by its FULLY-QUALIFIED NAME (com.markersize.SizeStoragePackage,
#    listed in PluginConfig.json's reactPackages) via reflection — if R8 renames or
#    removes it, the SizeStorage native module vanishes and the plugin can't write
#    its size sidecar. Keep everything in the plugin package, un-renamed.
-keep class com.markersize.** { *; }

# 2. The Supernote SDK (sn-plugin-lib) classes the host reaches by reflection.
-keep class com.ratta.** { *; }
-dontwarn com.ratta.**

# 3. React Native native modules — methods exposed to JS via @ReactMethod and
#    modules annotated @ReactModule. (Belt-and-suspenders alongside RN's own rules.)
-keepclassmembers class * { @com.facebook.react.bridge.ReactMethod <methods>; }
-keep @com.facebook.react.module.annotations.ReactModule class * { *; }
-dontwarn com.facebook.**
