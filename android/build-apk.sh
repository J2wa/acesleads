#!/usr/bin/env bash
set -euo pipefail

: "${ANDROID_JAR:?Set ANDROID_JAR to the Android API 36 android.jar}"
: "${ANDROID_BUILD_TOOLS:?Set ANDROID_BUILD_TOOLS to the Android SDK 36.0.0 Build Tools directory}"
: "${JSOUP_JAR:?Set JSOUP_JAR to jsoup-1.20.1.jar}"
: "${ACES_ANDROID_KEYSTORE:?Set ACES_ANDROID_KEYSTORE to the signing keystore path}"
: "${ACES_ANDROID_KEY_ALIAS:?Set ACES_ANDROID_KEY_ALIAS to the signing key alias}"
: "${ACES_ANDROID_KEY_PASSWORD:?Set ACES_ANDROID_KEY_PASSWORD to the keystore password}"

output="${1:?Provide an absolute output APK path}"
[[ "$output" = /* ]]
cd -- "$(dirname -- "$0")"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work"/{classes,dex,parser,assets/licenses}

# D8 processes Java 8 classes for Android. The jar also includes Java 9 module metadata.
unzip -p "$JSOUP_JAR" META-INF/jsoup/LICENSE > "$work/assets/licenses/jsoup.txt"
unzip -q "$JSOUP_JAR" 'org/jsoup/*' -d "$work/parser"
(cd "$work/parser" && zip -qr "$work/jsoup-android.jar" org)

"$ANDROID_BUILD_TOOLS/aapt2" compile --dir res -o "$work/res.zip"
"$ANDROID_BUILD_TOOLS/aapt2" link -I "$ANDROID_JAR" --manifest AndroidManifest.xml \
    --java "$work/generated" -A "$work/assets" -o "$work/unsigned.apk" "$work/res.zip"

source_files=(src/com/acesintelligence/leads/*.java "$work/generated/com/acesintelligence/leads/R.java")
if [[ -n "${ECJ_JAR:-}" ]]; then
    java -jar "$ECJ_JAR" -1.8 -proc:none -classpath "$ANDROID_JAR:$work/jsoup-android.jar" \
        -d "$work/classes" "${source_files[@]}"
else
    javac -source 8 -target 8 -classpath "$ANDROID_JAR:$work/jsoup-android.jar" \
        -d "$work/classes" "${source_files[@]}"
fi
(cd "$work/classes" && zip -qr "$work/launcher.jar" com)
"$ANDROID_BUILD_TOOLS/d8" --release --min-api 26 --lib "$ANDROID_JAR" \
    --output "$work/dex" "$work/launcher.jar" "$work/jsoup-android.jar"
(cd "$work/dex" && zip -q -0 "$work/unsigned.apk" classes.dex)
"$ANDROID_BUILD_TOOLS/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"
"$ANDROID_BUILD_TOOLS/apksigner" sign --ks "$ACES_ANDROID_KEYSTORE" \
    --ks-key-alias "$ACES_ANDROID_KEY_ALIAS" --ks-pass env:ACES_ANDROID_KEY_PASSWORD \
    --out "$output" "$work/aligned.apk"
"$ANDROID_BUILD_TOOLS/apksigner" verify --verbose --print-certs "$output"
