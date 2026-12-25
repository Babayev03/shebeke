#!/bin/sh
# Builds Shebeke and installs it on a connected iPhone.
#   TEAM=<Apple team id> DEVICE=<udid> tools/phone.sh
set -e
cd "$(dirname "$0")/.."
[ -d ios/Pods ] || npx expo prebuild -p ios
cd ios
xcodebuild -workspace Shebeke.xcworkspace -scheme Shebeke -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath build -allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Automatic COMPILER_INDEX_STORE_ENABLE=NO -quiet
xcrun devicectl device install app --device "$DEVICE" build/Build/Products/Release-iphoneos/Shebeke.app
