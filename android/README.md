# ACES Leads for Android

The native Android pilot uses the existing ACES Leads workspace and mailbox APIs over HTTPS. Sign in with a work email and ACES Leads password. The Android Keystore protects the locally stored session. Passwords are supplied at sign-in and the app keeps only the session cookie.

The Inbox includes message previews, search, filters, and a reader that extracts readable text from HTML and encoded messages. The app shows attachment names available in the inbox record. Use the reply form to prepare a message and open an installed email app to review and send it.

## Build

Install a JDK, Android SDK platform 36, and Android SDK Build Tools 36.0.0. Download [jsoup 1.20.1](https://repo.maven.apache.org/maven2/org/jsoup/jsoup/1.20.1/jsoup-1.20.1.jar) from Maven Central.

Set `ANDROID_JAR` to the platform jar, `ANDROID_BUILD_TOOLS` to the Build Tools directory, and `JSOUP_JAR` to the downloaded jar. Provide `ACES_ANDROID_KEYSTORE`, `ACES_ANDROID_KEY_ALIAS`, and `ACES_ANDROID_KEY_PASSWORD` from the signing environment. Run `bash android/build-apk.sh /absolute/path/ACES-Leads.apk` from the repository root.

Keep the signing key outside the repository and reuse it for updates to the same installed package.
