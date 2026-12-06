#!/usr/bin/env sh
# «مثال» media for the example lectures (prompt §13): synthetic picture + tones, no real recording.
# Regenerate: sh web/scripts/make-examples.sh   (needs ffmpeg with libx264 + drawtext/harfbuzz)
set -e
cd "$(dirname "$0")/../public/examples"
FONT="${FONT:-C\:/Windows/Fonts/arial.ttf}"
printf 'مثال · تبيان' > label.txt
D=90
ffmpeg -y -hide_banner -loglevel error \
  -f lavfi -i "color=c=0x0D604A:s=640x360:r=15:d=$D" \
  -f lavfi -i "sine=frequency=330:beep_factor=2:sample_rate=22050:duration=$D" \
  -vf "drawtext=fontfile='$FONT':textfile=label.txt:fontcolor=0xF3EFDE:fontsize=56:x=(w-text_w)/2:y=110,\
drawtext=fontfile='$FONT':text='EXAMPLE %{pts\:hms}':fontcolor=white:fontsize=28:x=(w-text_w)/2:y=210" \
  -c:v libx264 -preset veryslow -crf 30 -pix_fmt yuv420p -g 30 -c:a aac -b:a 32k -ac 1 \
  -metadata title="مثال" -movflags +faststart example-lecture.mp4
ffmpeg -y -hide_banner -loglevel error -i example-lecture.mp4 -vn -c:a copy -metadata title="مثال" -movflags +faststart example-lecture.m4a
ffmpeg -y -hide_banner -loglevel error -f lavfi -i "sine=frequency=550:beep_factor=3:sample_rate=22050:duration=$D" \
  -c:a aac -b:a 32k -ac 1 -metadata title="مثال (دبلجة)" -movflags +faststart example-dub-en.m4a
ffmpeg -y -hide_banner -loglevel error -ss 5 -i example-lecture.mp4 -frames:v 1 -q:v 6 example-poster.jpg
rm label.txt
ls -l
