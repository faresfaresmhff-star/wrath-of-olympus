#!/usr/bin/env bash
set -euo pipefail

ROOT="/home/antigravity/wrath-of-olympus"
ANDROID="$ROOT/android"
WEB="$ROOT/web"
BUILD="$ROOT/build"
SDK="/opt/android-sdk"
BT="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"

rm -rf "$BUILD"
mkdir -p "$BUILD/gen" "$BUILD/obj" "$BUILD/apk" "$BUILD/assets/www"

# Copy web game into APK assets/www/
cp -r "$WEB"/* "$BUILD/assets/www/"

# 1. Compile Android resources with aapt2
"$BT/aapt2" compile --dir "$ANDROID/res" -o "$BUILD/res.zip"

# 2. Link resources + manifest + assets -> unsigned base APK & R.java
"$BT/aapt2" link \
  -o "$BUILD/base.apk" \
  -I "$PLATFORM" \
  --manifest "$ANDROID/AndroidManifest.xml" \
  --java "$BUILD/gen" \
  -A "$BUILD/assets" \
  --auto-add-overlay \
  "$BUILD/res.zip"

# 3. Compile Java sources
find "$ANDROID/src" "$BUILD/gen" -name "*.java" > "$BUILD/sources.txt"
javac -source 11 -target 11 -cp "$PLATFORM" -d "$BUILD/obj" @"$BUILD/sources.txt"

# 4. Dex bytecode with d8
"$BT/d8" --lib "$PLATFORM" --output "$BUILD/apk" $(find "$BUILD/obj" -name "*.class")

# 5. Add classes.dex to base.apk
cp "$BUILD/base.apk" "$BUILD/unaligned.apk"
(cd "$BUILD/apk" && zip -q -u "$BUILD/unaligned.apk" classes.dex)

# 6. Zipalign 4-byte boundary
"$BT/zipalign" -f -p 4 "$BUILD/unaligned.apk" "$BUILD/aligned.apk"

# 7. Generate debug keystore if absent and sign APK (v1 + v2 + v3)
KEYSTORE="$ROOT/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass android -keypass android \
    -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=WrathOfOlympus,O=MythicGames,C=GR" >/dev/null 2>&1
fi

OUT_APK="$ROOT/WrathOfOlympus.apk"
"$BT/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --out "$OUT_APK" \
  "$BUILD/aligned.apk"

# 8. Verify signature & display APK summary
"$BT/apksigner" verify --verbose "$OUT_APK" | head -n 12
ls -lh "$OUT_APK"
