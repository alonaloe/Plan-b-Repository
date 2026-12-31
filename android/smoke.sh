#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
tools="$sdk/build-tools/35.0.0"; platform="$sdk/platforms/android-35/android.jar"
out="$(pwd)/android-build/smoke"; mkdir -p "$out"/{classes,dex}
"$tools/aapt2" link -I "$platform" --manifest android/smoke/AndroidManifest.xml -o "$out/test-res.apk"
javac -encoding UTF-8 -source 8 -target 8 -classpath "$platform" -d "$out/classes" android/smoke/com/planb/smoke/StartupSmoke.java
jar cf "$out/test.jar" -C "$out/classes" .
"$tools/d8" --lib "$platform" --min-api 26 --output "$out/dex" "$out/test.jar"
(cd "$out/dex"; zip -q -0 "$out/test-res.apk" classes*.dex)
"$tools/zipalign" -f 4 "$out/test-res.apk" "$out/test-aligned.apk"
# Disposable CI key only; release/testing-device key is never on GitHub.
keytool -genkeypair -keystore "$out/ci.p12" -storetype PKCS12 -storepass planb-ci-test -keypass planb-ci-test -alias smoke -keyalg RSA -keysize 2048 -validity 2 -dname "CN=Plan-B CI Disposable" >/dev/null 2>&1
for name in app test; do
  input="$out/test-aligned.apk"; [[ "$name" == app ]] && input="$(pwd)/android-build/artifact/Plan-B-Android-unsigned.apk"
  "$tools/apksigner" sign --ks "$out/ci.p12" --ks-pass pass:planb-ci-test --ks-key-alias smoke --out "$out/$name.apk" "$input"
  "$tools/apksigner" verify "$out/$name.apk"
done
adb="$sdk/platform-tools/adb"
"$adb" install --no-incremental "$out/app.apk"
"$adb" install --no-incremental "$out/test.apk"
"$adb" shell input keyevent 82
# No connected PC or user data. The test verifies the actual app offline.
"$adb" shell svc wifi disable
"$adb" shell svc data disable
version="$(sed -n 's/.*android:versionCode="\([0-9][0-9]*\)".*/\1/p' android/AndroidManifest.xml)"
test -n "$version"
for phase in normal reopen; do
  "$adb" shell am force-stop com.planb.personal
  "$adb" shell am instrument -w -r -e phase "$phase" -e expectedVersion "$version" com.planb.smoke/.StartupSmoke | tee "$out/$phase.log"
  grep -q '^PASS:' "$out/$phase.log" || grep -q 'INSTRUMENTATION_RESULT: stream=PASS:' "$out/$phase.log"
  grep -q 'INSTRUMENTATION_CODE: -1' "$out/$phase.log"
  if grep -Eq 'FAIL:|INSTRUMENTATION_FAILED|Process crashed' "$out/$phase.log"; then exit 1; fi
done
echo 'PASS: Android emulator startup and recovery, two independent processes.'
