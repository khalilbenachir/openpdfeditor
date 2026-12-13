#!/bin/sh
# Fallback fonts for the spike (all SIL OFL 1.1). Not committed; run once.
set -e
cd "$(dirname "$0")/fonts"
base=https://github.com/google/fonts/raw/main
curl -fsSL -o Arimo.ttf "$base/ofl/arimo/Arimo%5Bwght%5D.ttf"            # metric-compatible with Arial/Helvetica
curl -fsSL -o Tinos-Regular.ttf "$base/ofl/tinos/Tinos-Regular.ttf"      # metric-compatible with Times
curl -fsSL -o Cousine-Regular.ttf "$base/ofl/cousine/Cousine-Regular.ttf" # metric-compatible with Courier
curl -fsSL -o NotoSans.ttf "$base/ofl/notosans/NotoSans%5Bwdth,wght%5D.ttf"
curl -fsSL -o NotoNaskhArabic.ttf "$base/ofl/notonaskharabic/NotoNaskhArabic%5Bwght%5D.ttf"
ls -la
