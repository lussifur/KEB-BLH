#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="$(cd "$ROOT_DIR/.." && pwd)"
JAVA_HOME="${JAVA_HOME:-/Library/Java/JavaVirtualMachines/jdk-17.jdk/Contents/Home}"
ANDROID_HOME="${ANDROID_HOME:-/usr/local/share/android-commandlinetools}"
BUILD_TOOLS="$ANDROID_HOME/build-tools/34.0.0"
PLATFORM_JAR="$ANDROID_HOME/platforms/android-34/android.jar"

OUT_DIR="$REPO_DIR/frontend/public/downloads"
WORK_DIR="$ROOT_DIR/build"
KEYSTORE="$ROOT_DIR/keb-release.jks"
FINAL_APK="$OUT_DIR/keb-member-rooms.apk"
: "${KEB_ANDROID_KEYSTORE_PASSWORD:?Set KEB_ANDROID_KEYSTORE_PASSWORD to sign the Android app}"

rm -rf "$WORK_DIR"
mkdir -p "$WORK_DIR/gen" "$WORK_DIR/obj" "$WORK_DIR/dex" "$WORK_DIR/res/mipmap-xhdpi" "$OUT_DIR"

cp "$REPO_DIR/frontend/public/branding/emblem-seal.png" "$WORK_DIR/res/mipmap-xhdpi/ic_launcher.png"
cp -R "$ROOT_DIR/res/values" "$WORK_DIR/res/"

if [ ! -f "$KEYSTORE" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias kebrooms \
    -keyalg RSA -keysize 2048 -validity 3650 \
    -storepass "$KEB_ANDROID_KEYSTORE_PASSWORD" -keypass "$KEB_ANDROID_KEYSTORE_PASSWORD" \
    -dname "CN=KEB AOA, OU=Member Portal, O=KEB Accounts Officers Association, L=Bengaluru, ST=Karnataka, C=IN" >/dev/null 2>&1
fi

"$BUILD_TOOLS/aapt2" compile --dir "$WORK_DIR/res" -o "$WORK_DIR/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$WORK_DIR/unaligned.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$ROOT_DIR/AndroidManifest.xml" \
  --java "$WORK_DIR/gen" \
  -A "$ROOT_DIR/assets" \
  "$WORK_DIR/res.zip"

"$JAVA_HOME/bin/javac" --release 11 \
  -classpath "$PLATFORM_JAR" \
  -d "$WORK_DIR/obj" \
  "$WORK_DIR/gen/org/kebaoa/rooms/R.java" \
  "$ROOT_DIR"/src/org/kebaoa/rooms/*.java

"$BUILD_TOOLS/d8" \
  --min-api 24 \
  --lib "$PLATFORM_JAR" \
  --output "$WORK_DIR/dex" \
  "$WORK_DIR"/obj/org/kebaoa/rooms/*.class

(cd "$WORK_DIR/dex" && zip -qj "$WORK_DIR/unaligned.apk" classes.dex)
"$BUILD_TOOLS/zipalign" -f -p 4 "$WORK_DIR/unaligned.apk" "$WORK_DIR/aligned.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias kebrooms \
  --ks-pass env:KEB_ANDROID_KEYSTORE_PASSWORD \
  --key-pass env:KEB_ANDROID_KEYSTORE_PASSWORD \
  --out "$FINAL_APK" \
  "$WORK_DIR/aligned.apk"

"$BUILD_TOOLS/apksigner" verify "$FINAL_APK"
ls -lh "$FINAL_APK"
