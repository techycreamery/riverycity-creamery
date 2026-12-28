#!/bin/sh
# Remakes the banner pictures: ./render.sh (all) or ./render.sh summer_sun
cd "$(dirname "$0")" || exit 1
OUT=../../client/src/assets
TMP=$(mktemp -d)
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
[ $# -gt 0 ] || set -- $(grep -oE '^  [a-z_0-9]+\(\) \{' scenes.js | tr -d ' (){')
printf '%s\n' "$@" | xargs -P 4 -I{} "$CHROME" --headless=new --allow-file-access-from-files --user-data-dir="$TMP/{}" --hide-scrollbars --window-size=1400,1400 --virtual-time-budget=6000 --screenshot="$TMP/{}.png" "file://$PWD/index.html#{}" >/dev/null 2>&1
for n in "$@"; do sips -s format jpeg -s formatOptions 82 "$TMP/$n.png" --out "$OUT/$n.jpg" >/dev/null && echo "$n"; done
rm -rf "$TMP"
