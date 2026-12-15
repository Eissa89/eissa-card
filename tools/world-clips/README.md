# World clips

The seven clips of the `/world/` page (`world/assets/vid/*.mp4`) and their posters (`world/assets/scene-*.webp`) are made here.
They are **rendered, not filmed and not AI-generated**: abstract light on the site's own near-black, following the visual plan of
THE RED STILLNESS (a thin horizon line, one ember, heavy diagonal folds, tearing bands, a vertical seam between black and warm grey,
a lattice of dots, rings that settle).

Two decisions shaped it:

* **One film, cut into seven.** The whole story is a single 56-second camera move; each clip is an 8-second slice. The last frame
  of a clip is the first frame of the next, so the seams cannot jump and the look cannot drift between scenes.
* **One render, two crops.** The subject always sits at 64% across and 43% down the desktop frame. Phones get the middle strip of
  that same frame (606 of the 1920 pixels, 720 x 1284 after scaling), which has the subject in its centre. No second set of
  clips was needed. The left third of the desktop frame stays quiet because the page's text sits there (the page mirrors the footage
  in Arabic, so the quiet side is then on the right).

## Rebuild

Needs Python 3 with `numpy` and `opencv-python`, and `ffmpeg` with libx264 and libwebp.

```bash
cd tools/world-clips
python3 render_world.py --test 0 8 16 24 32 40 48 56 --out /tmp/look   # look at single frames first (contact sheet in /tmp/look)
python3 render_world.py --all --out /tmp/raw --jobs 2                  # the seven clips, high quality (about 3 minutes on two cores)
./encode.sh /tmp/raw /tmp/out                                           # desktop clips, phone clips and posters
cp /tmp/out/*.mp4 ../../world/assets/vid/ && cp /tmp/out/*.webp ../../world/assets/
python3 measure.py /tmp/out && python3 measure.py /tmp/out --phone      # where the light sits, seams, flicker
```

Frames are deterministic, so a re-render gives the same pixels. What the encoder writes is what `world/world.js` lists:

| File | What | Encode |
|------|------|--------|
| `intro.mp4` ... `s6.mp4` | desktop, 1920 x 1080, 24 fps, 8 s | `crf 20`, `aq-mode=3` (keeps the dark gradients clean), keyframe every 8 frames so scrubbing is quick |
| `intro-m.mp4` ... `s6-m.mp4` | phones, 720 x 1284, the middle strip of the same frames | `crop=606:1080:926:0`, `crf 23`, keyframe every 4 frames |
| `scene-0.webp` ... `scene-6.webp` and `scene-0-m.webp` ... | posters, the first frame of each clip | shown until the clip is ready, and on Save-Data / reduced motion |

Size: about 15.5 MB for the seven desktop clips and 7.9 MB for the seven phone clips, so a phone downloads half as much.

## Changing the look, or using other footage

* The look is in `render_world.py` (one function per scene; the palette is at the top). Change it, re-run the three commands above.
* **Real footage** (AI-generated or filmed) can replace any clip: keep the file names, encode with `./encode.sh raw out 1` (the `1`
  adds a light sharpening pass that soft AI footage needs), and crop the phone version around the subject. If the subject is at
  fraction `FX` of the frame width, the crop is `crop=606:1080:<FX*1920 - 303>:0` (at `FX = 0.64` that is 926; edit it in `encode.sh`).
  If the new clips have the subject somewhere else, check `object-position` in `world/world.css` and `MIRROR_IN_RTL` in `world/world.js`.
* `measure.py` prints, per clip: where the light's centre sits, how much of it falls in the phone slice, how dim the left third is,
  the largest frame-to-frame jump (a flash would be 10 or more) and the seam match between neighbouring clips.
