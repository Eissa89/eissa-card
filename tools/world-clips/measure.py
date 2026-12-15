#!/usr/bin/env python3
"""measure.py: measures a set of world clips - where the light sits, whether the left stays quiet, seams, flicker, consistency.

usage: measure.py DIR [--phone]   (DIR holds intro.mp4 s1.mp4 ... s6.mp4, or the -m versions with --phone)
Targets for the page: light centred on 64%/43% of the desktop frame (50%/43% of the phone crop), the left third much dimmer
than the rest, seams above ~40 dB, no frame-to-frame jump above a few levels (a flash would be 10+). Informational for other footage.
"""
import subprocess, sys, json, os
import numpy as np

IDS = ["intro", "s1", "s2", "s3", "s4", "s5", "s6"]
phone = "--phone" in sys.argv
d = sys.argv[1]
suffix = "-m" if phone else ""


def probe(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                                   "stream=width,height,nb_frames,r_frame_rate,duration", "-of", "json", path])
    return json.loads(out)["streams"][0]


def frames(path, w, h, vf=None):
    """Yields frames as float32 (h,w,3) rgb 0..255 at the given size."""
    f = f"scale={w}:{h}:flags=area" + ("," + vf if vf else "")
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", path, "-vf", f, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         stdout=subprocess.PIPE)
    n = w * h * 3
    while True:
        b = p.stdout.read(n)
        if len(b) < n:
            break
        yield np.frombuffer(b, np.uint8).reshape(h, w, 3).astype(np.float32)
    p.wait()


def luma(a):
    return 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]


BG = 0.2126 * 13 + 0.7152 * 10 + 0.0722 * 9
rows = []
first = {}
last = {}
for i, cid in enumerate(IDS):
    path = os.path.join(d, cid + suffix + ".mp4")
    info = probe(path)
    W0, H0 = int(info["width"]), int(info["height"])
    w, h = (W0 // 4, H0 // 4)
    prev = None
    cx = []; cy = []; mean = []; flick = []; slice_share = []; left_ratio = []; safe_share = []; r_over_g = []
    for n, fr in enumerate(frames(path, w, h)):
        L = luma(fr)
        e = np.maximum(L - (BG + 6), 0.0)
        tot = e.sum() + 1e-6
        xs = (np.arange(w) + 0.5) / w
        ys = (np.arange(h) + 0.5) / h
        cx.append(float((e.sum(0) * xs).sum() / tot))
        cy.append(float((e.sum(1) * ys).sum() / tot))
        mean.append(float(L.mean()))
        if not phone:
            # the phone slice of the desktop frame: 31.6% of the width centred at 64%, 82% of it visible on a 390x844 phone
            lo, hi = 0.514, 0.766
            m = (xs >= lo) & (xs <= hi)
            slice_share.append(float(e[:, m].sum() / tot))
            left = L[:, xs < 1 / 3].mean()
            rest = L[:, xs >= 1 / 3].mean()
            left_ratio.append(float(left / (rest + 1e-6)))
        else:
            m = (xs >= 0.15) & (xs <= 0.85)
            vm = (ys >= 0.12) & (ys <= 0.70)
            safe_share.append(float(e[np.ix_(vm, m)].sum() / tot))
        lit = L > BG + 25
        if lit.any():
            r_over_g.append(float(fr[..., 0][lit].mean() / max(fr[..., 1][lit].mean(), 1e-3)))
        if prev is not None:
            flick.append(float(np.abs(L - prev).mean()))
        prev = L
        if n == 0:
            first[cid] = fr
    last[cid] = fr
    r = dict(id=cid, size=f"{W0}x{H0}", frames=int(info.get("nb_frames", 0)), mb=os.path.getsize(path) / 1e6,
             meanL=float(np.mean(mean)), p95=float(np.percentile(mean, 95)),
             cx=(float(np.min(cx)), float(np.max(cx))), cy=(float(np.min(cy)), float(np.max(cy))),
             max_step=float(np.max(flick)), rg=float(np.median(r_over_g)) if r_over_g else 0.0)
    if phone:
        r["safe_min"] = float(np.min(safe_share)); r["safe_mean"] = float(np.mean(safe_share))
    else:
        r["slice_min"] = float(np.min(slice_share)); r["slice_mean"] = float(np.mean(slice_share))
        r["left_ratio_max"] = float(np.max(left_ratio)); r["left_ratio_mean"] = float(np.mean(left_ratio))
    rows.append(r)

for r in rows:
    print(json.dumps(r))
# seams at the working size
print("seams (PSNR of the last frame of one clip against the first of the next, at quarter size):")
for a, b in zip(IDS[:-1], IDS[1:]):
    mse = float(((last[a] - first[b]) ** 2).mean())
    print(f"  {a:>5} -> {b:<3} {10 * np.log10(255 ** 2 / max(mse, 1e-9)):6.1f} dB")
