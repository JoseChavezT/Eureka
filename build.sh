#!/usr/bin/env bash
# Compila EUREKA.apk a partir de web/eureka.html
# Requisitos (Ubuntu): apt-get install -y android-sdk-platform-23 android-sdk-build-tools apksigner zipalign default-jdk python3 zip unzip curl
# Lector de texto nativo: ML Kit (el mismo del APK PalletFlow Pesaje), librerías en app/libs/mlkit (AAR de Google Maven).
set -euo pipefail
cd "$(dirname "$0")"

SDK="${ANDROID_SDK:-/usr/lib/android-sdk}"
BT="$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)"
JAR="$SDK/platforms/android-23/android.jar"
source version.properties
KS="${EUREKA_KEYSTORE:-keystore/eureka.jks}"
KS_PASS="${EUREKA_KEYSTORE_PASS:-eureka2026}"
R8="tools/r8/r8-8.5.35.jar"
[ -f "$R8" ] || { mkdir -p tools/r8; curl -sfL -o "$R8" https://dl.google.com/dl/android/maven2/com/android/tools/r8/8.5.35/r8-8.5.35.jar; }

OUT=build
rm -rf "$OUT"; mkdir -p "$OUT"/{assets,gen,classes,aar,dex,apk/lib/arm64-v8a,libjars}

echo "==> Preparando HTML"
cp -r app/src/main/assets/. "$OUT/assets/"
python3 tools/prepare_html.py "$OUT/assets"

echo "==> Librerías (ML Kit)"
for f in app/libs/mlkit/*.aar; do n=$(basename "$f" .aar); mkdir -p "$OUT/aar/$n"; unzip -q -o "$f" -d "$OUT/aar/$n"; done
i=0
for d in "$OUT"/aar/*; do
  [ -f "$d/classes.jar" ] && cp "$d/classes.jar" "$OUT/libjars/$(basename "$d").jar"
  for j in "$d"/libs/*.jar; do [ -f "$j" ] && { i=$((i+1)); cp "$j" "$OUT/libjars/$(basename "$d")-$i.jar"; }; done
  for so in "$d"/jni/arm64-v8a/*.so; do [ -f "$so" ] && cp "$so" "$OUT/apk/lib/arm64-v8a/"; done
done
cp app/libs/mlkit/*.jar "$OUT/libjars/"
MLASSETS="$OUT/aar/text-recognition-16.0.1/assets"
LIBCP=$(ls "$OUT"/libjars/*.jar | tr '\n' ':')

echo "==> Recursos"
"$BT/aapt2" compile --dir app/src/main/res -o "$OUT/res.zip"
"$BT/aapt2" compile --dir "$OUT/aar/play-services-basement-18.4.0/res" -o "$OUT/res-gms.zip"
"$BT/aapt2" link -I "$JAR" \
  --manifest app/src/main/AndroidManifest.xml \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  --extra-packages com.google.android.gms.common \
  --java "$OUT/gen" -A "$OUT/assets" -A "$MLASSETS" \
  -o "$OUT/unsigned.apk" "$OUT/res.zip" "$OUT/res-gms.zip"

echo "==> Java"
javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -cp "$LIBCP" -d "$OUT/classes" \
  $(find app/src/main/java "$OUT/gen" -name '*.java') -Xlint:-options
(cd "$OUT/classes" && zip -q -r ../app-classes.jar .)
java -cp "$R8" com.android.tools.r8.D8 --release --min-api 24 --lib "$JAR" --output "$OUT/dex" \
  "$OUT/app-classes.jar" "$OUT"/libjars/*.jar 2>&1 | grep -v "^Warning" | grep -iv "missing class\|is not found\|desugar" | head -20 || true
ls "$OUT"/dex/classes*.dex >/dev/null
(cd "$OUT/dex" && zip -q -j ../unsigned.apk classes*.dex)
(cd "$OUT/apk" && zip -q -r ../unsigned.apk lib)

echo "==> Firmando"
"$BT/zipalign" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
mkdir -p dist
APK="dist/EUREKA-v${VERSION_NAME}.apk"
"$BT/apksigner" sign --ks "$KS" --ks-pass "pass:$KS_PASS" --ks-key-alias eureka --out "$APK" "$OUT/aligned.apk"
"$BT/apksigner" verify "$APK"
echo "==> Listo: $APK ($(du -h "$APK" | cut -f1))"
