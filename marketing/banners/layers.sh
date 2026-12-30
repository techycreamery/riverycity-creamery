#!/bin/sh
# Remakes the pieces the website moves on the banners (BannerMotion.jsx),
# after a change to scenes.js:
# patches (the scene with a piece taken away) and the pieces on their own.
cd "$(dirname "$0")" || exit 1
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
OUT="$PWD/../../client/src/assets/banner_motion" HERE="$PWD"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
mkdir -p "$OUT"
one() { # name scene query crop (w:h:x:y)
  "$CHROME" --headless=new --allow-file-access-from-files --user-data-dir="$TMP/$1" --hide-scrollbars --default-background-color=00000000 --window-size=1400,1400 --virtual-time-budget=6000 --screenshot="$TMP/$1.png" "file://$HERE/index.html#$2?$3" >/dev/null 2>&1
  ffmpeg -loglevel error -y -i "$TMP/$1.png" -vf "crop=$4" "$TMP/$1-cut.png" || return
  # Chrome writes the WebP (it keeps the see-through parts).
  { printf '<body><img src="data:image/png;base64,'; base64 -i "$TMP/$1-cut.png" | tr -d '\n'; printf '" onload="const c=document.createElement(`canvas`);c.width=this.width;c.height=this.height;c.getContext(`2d`).drawImage(this,0,0);document.body.textContent=`WEBP:`+c.toDataURL(`image/webp`,.86).split(`,`)[1]+`:END`">'; } >"$TMP/$1.html"
  "$CHROME" --headless=new --user-data-dir="$TMP/$1" --virtual-time-budget=4000 --dump-dom "file://$TMP/$1.html" 2>/dev/null | sed -n 's/.*WEBP:\(.*\):END.*/\1/p' | base64 -d >"$OUT/$1.webp" && echo "$1"
}
if [ $# = 4 ]; then one "$@"; exit; fi
xargs -P 4 -L 1 "$0" <<'EOF'
turkey_patch thanksgiving_turkey without=head,face 380:400:510:510
turkey_head thanksgiving_turkey only=head 380:400:510:510
pail_patch halloween_pail without=eyes 420:140:490:815
tie_patch fathers_day_tie without=tie,collar 520:1370:440:0
tie_tie fathers_day_tie only=tie 520:1070:440:270
tie_collar fathers_day_tie only=collar 520:470:440:0
sun_patch summer_sun without=rays,sun,waves 1400:1400:0:0
sun_sun summer_sun only=sun 960:960:220:170
cone_patch labor_day_cone without=birds 1120:180:140:180
snowman_patch winter_snowman without=eyes,arm 520:300:600:420
egg_patch easter_egg without=eggs 1300:205:60:1195
EOF
