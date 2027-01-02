#!/usr/bin/env bash
# ops/dev/testflight/subir.sh — builds finco's iPhone app, signs it in Apple's cloud, uploads it to TestFlight and puts
# the build in the internal group. Run by .github/workflows/testflight.yml on a macOS runner, never by hand: the API
# key reaches it only through the environment of that job (docs/iphone.md, «TestFlight»).
#
#   bash ops/dev/testflight/subir.sh <tag> [renew]
#
# Environment: FINCO_ASC_KEY (the .p8's text), FINCO_ASC_KEY_ID, FINCO_ASC_ISSUER_ID, FINCO_ASC_TEAM_ID.
# With `renew` the build is the version's code again with a higher build number, and only when the newest build is
# 75 days old (TestFlight drops a build after 90).
set -euo pipefail

TAG="${1:-}"
MODE="${2:-}"
[ -n "$TAG" ] || { echo "usage: bash ops/dev/testflight/subir.sh <tag> [renew]" >&2; exit 2; }
VERSION="$(node scripts/testflight.mjs version "$TAG")"
for N in FINCO_ASC_KEY FINCO_ASC_KEY_ID FINCO_ASC_ISSUER_ID FINCO_ASC_TEAM_ID; do
  [ -n "${!N:-}" ] || { echo "$N is not set" >&2; exit 1; }
done

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
(umask 077; printf '%s' "$FINCO_ASC_KEY" > "$WORK/AuthKey.p8")
export FINCO_ASC_KEY_FILE="$WORK/AuthKey.p8"
unset FINCO_ASC_KEY

RENEW=()
[ "$MODE" != renew ] || RENEW=(--renew)
node scripts/testflight.mjs plan --version "$VERSION" ${RENEW[@]+"${RENEW[@]}"} > "$WORK/plan"
BUILD="$(sed -n 's/^build=//p' "$WORK/plan")"
sed -n 's/^reason=/plan: /p' "$WORK/plan"
if [ -z "$BUILD" ]; then
  [ "$MODE" = renew ] || { echo "plan gave no build number for a release upload" >&2; exit 1; }
  echo "No new build is due yet."
  exit 0
fi
echo "Version $VERSION, build $BUILD"

# The icon is drawn here from scripts/lib/icono-finanzas.mjs: one opaque 1024 px image, none committed.
node scripts/icono-ios.mjs
bash ios/xcodegen/generate.sh "$WORK"

AUTH=(-allowProvisioningUpdates -authenticationKeyPath "$FINCO_ASC_KEY_FILE"
      -authenticationKeyID "$FINCO_ASC_KEY_ID" -authenticationKeyIssuerID "$FINCO_ASC_ISSUER_ID")

# xcodebuild prints the name of a refused signing step but never the key; the log is kept only to name the role.
refused() {
  if grep -q "Cloud signing permission error" "$1"; then
    echo "Apple refused cloud signing: the API key needs the Admin role in App Store Connect (App Manager cannot use cloud-managed distribution certificates)." >&2
  fi
  tail -n 30 "$1" >&2
  exit 1
}

xcodebuild archive -project ios/Finco.xcodeproj -scheme Finco -configuration Release \
  -destination "generic/platform=iOS" -archivePath "$WORK/Finco.xcarchive" "${AUTH[@]}" \
  DEVELOPMENT_TEAM="$FINCO_ASC_TEAM_ID" CODE_SIGN_STYLE=Automatic \
  MARKETING_VERSION="$VERSION" CURRENT_PROJECT_VERSION="$BUILD" > "$WORK/archive.log" 2>&1 || refused "$WORK/archive.log"

# What the export uploads: a build that kept the test host's http rule, a test switch or no icon stops here.
node scripts/testflight.mjs bundle "$WORK/Finco.xcarchive/Products/Applications/Finco.app"

cat > "$WORK/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>$FINCO_ASC_TEAM_ID</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$WORK/Finco.xcarchive" -exportOptionsPlist "$WORK/export.plist" \
  -exportPath "$WORK/export" "${AUTH[@]}" > "$WORK/export.log" 2>&1 || refused "$WORK/export.log"
echo "Upload to TestFlight finished; waiting for Apple to process it."

node scripts/testflight.mjs finish --version "$VERSION" --build "$BUILD"
