#!/usr/bin/env bash
# Builds build/HideNotifications-{lite,strong}.apk.
# Needs a JDK (17+) and ANDROID_HOME with platforms;android-34 and build-tools;34.0.0.
# Signs with $KEYSTORE (password $KEYSTORE_PASS), creating it on first use. Keep that file:
# Android only installs an update signed with the same key.
set -euo pipefail
cd "$(dirname "$0")"
JAR="$ANDROID_HOME/platforms/android-34/android.jar"
BT="$ANDROID_HOME/build-tools/34.0.0"
KEYSTORE="${KEYSTORE:-$PWD/release.keystore}"
export KEYSTORE_PASS="${KEYSTORE_PASS:-hide-notifications}"

rm -rf build && mkdir -p build/gen build/classes build/dex
[ -f "$KEYSTORE" ] || keytool -genkeypair -keystore "$KEYSTORE" -alias key -storepass:env KEYSTORE_PASS \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Hide Notifications"

"$BT/aapt2" compile --dir res -o build/res.zip
sed '/STRONG-BEGIN/,/STRONG-END/d' AndroidManifest.xml > build/lite.xml
cp AndroidManifest.xml build/strong.xml

for v in lite strong; do
  "$BT/aapt2" link -I "$JAR" --manifest "build/$v.xml" --java build/gen \
    --min-sdk-version 30 --target-sdk-version 34 --version-code 1 --version-name "1.0-$v" \
    -o "build/$v.apk" build/res.zip
done

javac -Xlint:all -Xlint:-options --release 11 -cp "$JAR" -d build/classes \
  $(find src build/gen -name '*.java')
"$BT/d8" --release --min-api 30 --lib "$JAR" --output build/dex $(find build/classes -name '*.class')

for v in lite strong; do
  (cd build/dex && zip -q "../$v.apk" classes.dex)
  "$BT/zipalign" -f 4 "build/$v.apk" "build/HideNotifications-$v.apk"
  "$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS "build/HideNotifications-$v.apk"
done
ls -l build/HideNotifications-*.apk
