#!/bin/bash
# Builds HybridScan.apk without Gradle or Android Studio.
# Ubuntu/Debian: sudo apt-get install -y aapt apksigner zipalign dalvik-exchange android-sdk-platform-23 default-jdk-headless
#
# Signing: set KEYSTORE and KEYSTORE_PASS to use your own key. Without them a local dev key is
# created. Android only installs an update over an existing copy when both use the same key.
set -euo pipefail
cd "$(dirname "$0")"
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
KEYSTORE=${KEYSTORE:-dev.jks}
export KEYSTORE_PASS=${KEYSTORE_PASS:-hybridscan}
rm -rf build && mkdir -p build/classes
javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -classpath "$JAR" -d build/classes src/com/danny/hybridscan/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/classes
aapt package -f -M AndroidManifest.xml -S res -A assets -I "$JAR" --min-sdk-version 26 --target-sdk-version 34 -0 arsc -F build/unsigned.apk
(cd build && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f -p 4 build/unsigned.apk build/aligned.apk
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -storepass:env KEYSTORE_PASS -keypass:env KEYSTORE_PASS -alias app -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=HybridScan"
fi
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --out HybridScan.apk build/aligned.apk
apksigner verify --min-sdk-version 26 HybridScan.apk
echo "Built HybridScan.apk"
