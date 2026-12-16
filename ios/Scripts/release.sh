#!/bin/sh
#  Build the web bundle, archive, export and upload a build to TestFlight.
#
#      npm run ios:release                    sync, archive, export, upload
#      npm run ios:release -- --no-upload     stop after the export
#      npm run ios:release -- --build 7       set the build number first
#
#  Same shape as Hexwalls' Scripts/release.sh, with one difference: this
#  project signs automatically, so the App Store Connect API key is passed to
#  xcodebuild (-allowProvisioningUpdates + -authenticationKey*) and signing
#  does not depend on an Xcode account session.
#
#  Needs (the same three Hexwalls uses):
#      APPLE_API_KEY         path to AuthKey_*.p8
#      APP_STORE_API_KEY     Key ID
#      APP_STORE_API_ISSUER  Issuer ID
set -e
IOS="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$IOS/.." && pwd)"
PROJECT="$IOS/App/App.xcodeproj"
PBX="$PROJECT/project.pbxproj"

UPLOAD=1
BUILD=""
while [ $# -gt 0 ]; do
  case "$1" in
    --no-upload) UPLOAD=0 ;;
    --build) BUILD="$2"; shift ;;
    *) echo "unknown option $1" >&2; exit 1 ;;
  esac
  shift
done

for v in APPLE_API_KEY APP_STORE_API_KEY APP_STORE_API_ISSUER; do
  eval "test -n \"\$$v\"" || { echo "Missing env $v" >&2; exit 1; }
done
test -f "$APPLE_API_KEY" || { echo "APPLE_API_KEY is not a file: $APPLE_API_KEY" >&2; exit 1; }

if [ -n "$BUILD" ]; then
  case "$BUILD" in *[!0-9]*) echo "--build wants a number" >&2; exit 1 ;; esac
  sed -i '' -E "s/CURRENT_PROJECT_VERSION = [0-9]+;/CURRENT_PROJECT_VERSION = $BUILD;/" "$PBX"
fi
VERSION="$(sed -n -E 's/.*MARKETING_VERSION = ([0-9.]+);.*/\1/p' "$PBX" | head -1)"
NUMBER="$(sed -n -E 's/.*CURRENT_PROJECT_VERSION = ([0-9]+);.*/\1/p' "$PBX" | head -1)"
echo "== Hex Rain $VERSION ($NUMBER)"

# A build that fails its own tests is not worth an upload slot.
echo "== test"
cd "$ROOT"
npx vitest run --silent

echo "== web bundle + cap sync"
npm run ios:sync

ARCHIVE="$IOS/build/HexRain.xcarchive"
EXPORT="$IOS/build/export"
rm -rf "$ARCHIVE" "$EXPORT"
mkdir -p "$IOS/build"

echo "== archive"
xcodebuild archive \
  -project "$PROJECT" \
  -scheme App \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  -allowProvisioningUpdates \
  -authenticationKeyPath "$APPLE_API_KEY" \
  -authenticationKeyID "$APP_STORE_API_KEY" \
  -authenticationKeyIssuerID "$APP_STORE_API_ISSUER" \
  2>&1 | tee "$IOS/build/archive.log" | grep -E "error:|ARCHIVE" || true
test -d "$ARCHIVE" || { echo "archive failed" >&2; exit 1; }

echo "== export"
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportOptionsPlist "$IOS/App/ExportOptions.plist" \
  -exportPath "$EXPORT" \
  -allowProvisioningUpdates \
  -authenticationKeyPath "$APPLE_API_KEY" \
  -authenticationKeyID "$APP_STORE_API_KEY" \
  -authenticationKeyIssuerID "$APP_STORE_API_ISSUER" \
  2>&1 | tee "$IOS/build/export.log" | grep -E "error:|EXPORT SUCCEEDED" || true
IPA="$(find "$EXPORT" -name '*.ipa' | head -1)"
test -n "$IPA" || { echo "export produced no ipa" >&2; exit 1; }
echo "  $IPA"

# The web bundle and the plugin registration are both copied in by cap sync,
# not referenced by the project: if either is missing the app launches to a
# blank screen or every native call rejects as UNIMPLEMENTED.
LIST="$(unzip -l "$IPA")"
echo "$LIST" | grep -q "Payload/App.app/public/index.html" \
  || { echo "no web bundle in the ipa" >&2; exit 1; }
echo "$LIST" | grep -q "Payload/App.app/capacitor.config.json" \
  || { echo "no capacitor.config.json in the ipa" >&2; exit 1; }
unzip -p "$IPA" Payload/App.app/capacitor.config.json | grep -q CloudKitPlugin \
  || { echo "local plugins are not registered (patch-cap-plugins did not run)" >&2; exit 1; }
echo "$LIST" | grep -q "Payload/App.app/Assets.car" \
  || { echo "no compiled asset catalogue (app icon) in the ipa" >&2; exit 1; }

if [ "$UPLOAD" = "0" ]; then
  echo "== stopping before upload (--no-upload)"
  exit 0
fi

# altool looks the key up by ID in this directory rather than taking a path.
API_PRIVATE_KEYS_DIR="$(dirname "$APPLE_API_KEY")"
export API_PRIVATE_KEYS_DIR

echo "== validate"
xcrun altool --validate-app -f "$IPA" -t ios \
  --apiKey "$APP_STORE_API_KEY" --apiIssuer "$APP_STORE_API_ISSUER"

echo "== upload"
xcrun altool --upload-app -f "$IPA" -t ios \
  --apiKey "$APP_STORE_API_KEY" --apiIssuer "$APP_STORE_API_ISSUER"

echo "== uploaded Hex Rain $VERSION ($NUMBER)"
