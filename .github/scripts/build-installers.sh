#!/usr/bin/env bash
# The double-click installers with a version filled in, and their zips, in dist/.
# Used by the release (release.yml) and by the Windows check (windows-installer.yml), so what
# is tested is packed exactly as what is released.
#
#   build-installers.sh 1.40.0
set -euo pipefail

VERSION="${1:?usage: build-installers.sh <version>}"

mkdir -p dist
sed "s/@@TAZRIM_VERSION@@/$VERSION/" "installer/Install Tazrim.command" > "dist/Install Tazrim.command"
chmod +x "dist/Install Tazrim.command"
sed "s/@@TAZRIM_VERSION@@/$VERSION/" installer/install-tazrim.ps1 > dist/install-tazrim.ps1
cp "installer/Install Tazrim.bat" dist/
if grep -q "@@TAZRIM_VERSION@@" dist/*; then echo "::error::an installer still has the version placeholder"; exit 1; fi

# The zips keep the Mac file executable (a loose download loses that, and Finder then refuses to open it)
cd dist
zip -X "Install-Tazrim-Mac.zip" "Install Tazrim.command"
zip -X "Install-Tazrim-Windows.zip" "Install Tazrim.bat" install-tazrim.ps1
