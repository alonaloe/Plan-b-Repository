#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[[ -n "$sdk" ]] || { echo 'Android SDK required'; exit 1; }
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
out="$(pwd)/android-build"
rm -rf "$out"
mkdir -p "$out"/{classes,dex,generated,test,artifact}
version="$(sed -n 's/.*android:versionCode="\([0-9][0-9]*\)".*/\1/p' android/AndroidManifest.xml)"
test -n "$version"
mkdir -p "$out/generated/com/planb/personal"
printf 'package com.planb.personal; final class BuildVersion { static final String ALPHA = "%s"; }\n' "$version" > "$out/generated/com/planb/personal/BuildVersion.java"
npm run build
node scripts/prepare-android-assets.mjs "$out/assets"
# JVM-only policy tests first; require no emulator or device data.
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/Policy.java android/src/com/planb/personal/OperaDownloadPolicy.java android/tests/com/planb/personal/PolicyTest.java
java -cp "$out/test" com.planb.personal.PolicyTest
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/Policy.java android/src/com/planb/personal/BrowserContinuity.java android/tests/com/planb/personal/BrowserContinuityTest.java
java -cp "$out/test" com.planb.personal.BrowserContinuityTest
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/ReleaseManifest.java android/src/com/planb/personal/ReleaseChannel.java android/src/com/planb/personal/ReleaseStage.java android/tests/com/planb/personal/ReleaseManifestTest.java
java -cp "$out/test" com.planb.personal.ReleaseManifestTest
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/MemorySearch.java android/tests/com/planb/personal/MemorySearchTest.java
java -cp "$out/test" com.planb.personal.MemorySearchTest
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/LocalModelPolicy.java android/tests/com/planb/personal/LocalModelPolicyTest.java
java -cp "$out/test" com.planb.personal.LocalModelPolicyTest
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/ModelDepot.java android/tests/com/planb/personal/ModelDepotTest.java
java -cp "$out/test" com.planb.personal.ModelDepotTest
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/PortableBackup.java android/tests/com/planb/personal/PortableBackupTest.java
java -cp "$out/test" com.planb.personal.PortableBackupTest
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/ArchiveBlob.java android/tests/com/planb/personal/ArchiveBlobTest.java
java -cp "$out/test" com.planb.personal.ArchiveBlobTest
javac -encoding UTF-8 -d "$out/test" android/src/com/planb/personal/PortableBackup.java android/src/com/planb/personal/BackupFrame.java android/tests/com/planb/personal/BackupFrameTest.java
java -cp "$out/test" com.planb.personal.BackupFrameTest
"$tools/aapt2" compile --dir android/res -o "$out/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml -A "$out/assets" --java "$out/generated" -o "$out/resources.apk" "$out/resources.zip"
mapfile -t sources < <(find android/src "$out/generated" -name '*.java' -type f)
javac -encoding UTF-8 -source 8 -target 8 -classpath "$platform" -d "$out/classes" "${sources[@]}"
jar cf "$out/classes.jar" -C "$out/classes" .
"$tools/d8" --lib "$platform" --min-api 26 --output "$out/dex" "$out/classes.jar"
cp "$out/resources.apk" "$out/unaligned.apk"
(cd "$out/dex"; zip -q -0 "$out/unaligned.apk" classes*.dex)
"$tools/zipalign" -f -p 4 "$out/unaligned.apk" "$out/artifact/Plan-B-Android-unsigned.apk"
"$tools/zipalign" -c 4 "$out/artifact/Plan-B-Android-unsigned.apk"
"$tools/aapt2" dump badging "$out/artifact/Plan-B-Android-unsigned.apk" | tee "$out/artifact/badging.txt"
grep -q "package: name='com.planb.personal' versionCode='$version' versionName='2.5-alpha.$version'" "$out/artifact/badging.txt"
grep -Eq "^(minSdkVersion|sdkVersion):'26'$" "$out/artifact/badging.txt"
# Transfer only the official SDK Build Tools signer, not any key. Creator signs
# locally with a persistent private testing certificate, absent from GitHub.
cp "$tools/lib/apksigner.jar" "$out/artifact/apksigner.jar"
(cd "$out/artifact"; sha256sum Plan-B-Android-unsigned.apk apksigner.jar badging.txt > SHA256SUMS)
echo 'PASS: unsigned APK built, aligned, metadata verified; local signing required.'
