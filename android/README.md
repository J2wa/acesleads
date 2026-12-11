# ACES Leads Android pilot

The launcher opens the existing web workspace through a browser session. Chrome verifies the signing certificate against the Digital Asset Links statement before showing the workspace full-screen. A browser tab remains available when verification or the browser's Trusted Web Activity support is unavailable.

## Build

Install a JDK, Android SDK platform 36, and Android SDK Build Tools 36.0.0. Download [AndroidX Browser 1.8.0](https://dl.google.com/dl/android/maven2/androidx/browser/browser/1.8.0/browser-1.8.0.aar) from Google Maven.

Set `ANDROID_JAR` to the platform jar, `ANDROID_BUILD_TOOLS` to the Build Tools directory, and `ANDROID_BROWSER_AAR` to the downloaded AAR. Provide `ACES_ANDROID_KEYSTORE`, `ACES_ANDROID_KEY_ALIAS`, and `ACES_ANDROID_KEY_PASSWORD` from the signing environment. Run `bash android/build-apk.sh /absolute/path/ACES-Leads.apk` from the repository root.

Publish the APK's signing fingerprint in `public/.well-known/assetlinks.json` when the signer changes. Store the keystore outside the repository and reuse it for updates to the same installed package.
