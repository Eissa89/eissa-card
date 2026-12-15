#!/usr/bin/env bash
# Encodes the seven raw clips into the files the page loads:
#   out/<id>.mp4      desktop, 1920x1080
#   out/<id>-m.mp4    phone, the middle strip of the same frames, 720x1284
#   out/scene-N.webp  poster = first frame of the desktop clip;  out/scene-N-m.webp = same crop for phones
# usage: encode.sh RAW_DIR OUT_DIR [SHARPEN]   (SHARPEN=1 adds the unsharp pass meant for soft AI footage)
set -euo pipefail
RAW=${1:?raw dir}; OUT=${2:?out dir}; SHARPEN=${3:-0}
IDS=(intro s1 s2 s3 s4 s5 s6)
mkdir -p "$OUT"
VF_D=""; [ "$SHARPEN" = 1 ] && VF_D="-vf unsharp=5:5:0.8:5:5:0.0"
for n in 0 1 2 3 4 5 6; do
  id=${IDS[$n]}
  # desktop
  ffmpeg -y -loglevel error -i "$RAW/$id.mp4" -an $VF_D \
    -c:v libx264 -preset slow -crf 20 -x264-params aq-mode=3 -pix_fmt yuv420p -g 8 -keyint_min 8 -sc_threshold 0 \
    -movflags +faststart "$OUT/$id.mp4"
  # phone: the middle strip of the frame (606 px of 1920, centred on the subject at 64%), scaled to 720 wide
  ffmpeg -y -loglevel error -i "$RAW/$id.mp4" -an -vf "crop=606:1080:926:0,scale=720:-2" \
    -c:v libx264 -preset slow -crf 23 -x264-params aq-mode=3 -pix_fmt yuv420p -g 4 -keyint_min 4 -sc_threshold 0 \
    -movflags +faststart "$OUT/$id-m.mp4"
  # posters: the first frame of each clip
  ffmpeg -y -loglevel error -i "$OUT/$id.mp4" -frames:v 1 -c:v libwebp -quality 80 "$OUT/scene-$n.webp"
  ffmpeg -y -loglevel error -i "$OUT/$id-m.mp4" -frames:v 1 -c:v libwebp -quality 80 "$OUT/scene-$n-m.webp"
  echo "encoded $id"
done
