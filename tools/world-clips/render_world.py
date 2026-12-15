#!/usr/bin/env python3
"""render_world.py: renders the seven scroll-world clips of THE RED STILLNESS procedurally.

One continuous 56 second film (24 fps, 1920x1080) is defined as a single function of time. It is cut into seven
8 second clips (intro, s1 ... s6). Because every clip is a slice of the same timeline, the last frame of one clip is
exactly the first frame of the next, so the page's seams are invisible and the camera only ever moves forward.

Look: abstract light on near-black, built from the site's own colours (#0D0A09 ground, ember #E26D43, gold, bone; the gold
and the bone are lit a little warmer than the page's #C8A261 / #F5F2EB because dim light on a dark ground reads cooler than
it is). The focal subject always sits at 64% across and 43% down, so the portrait slice used for phones (606 of the 1920
pixels, starting at x = 926) keeps it in the middle, and the left third stays quiet for the page's text (the page mirrors the
footage in Arabic, which puts the quiet side on the right, where Arabic text sits). Every frame is deterministic: the grain is
keyed to the frame number, so a re-render gives identical pixels.

Usage:
  python3 render_world.py --test 0 4 8 12 ...          # contact sheet of single frames (seconds) -> --out
  python3 render_world.py --clip 3 --out raw           # one clip -> raw/s3.mp4
  python3 render_world.py --all --out raw --jobs 2     # all seven clips
Needs: numpy, opencv-python (cv2) and ffmpeg (libx264) on the PATH. About 3 minutes for all seven clips on two cores.
Then encode.sh turns the renders into the files the page loads.
"""
import argparse
import math
import os
import subprocess
import sys
import time

import cv2
import numpy as np

cv2.setNumThreads(1)

W, H = 1920, 1080
A = W / H                      # aspect ratio
FPS = 24
CLIP_SECONDS = 8
CLIP_FRAMES = FPS * CLIP_SECONDS          # frames per clip, not counting the shared seam frame
N_CLIPS = 7
TOTAL_SECONDS = CLIP_SECONDS * N_CLIPS
IDS = ["intro", "s1", "s2", "s3", "s4", "s5", "s6"]
FX, FY = 0.64, 0.43            # the focal point as a fraction of the frame (across, down)
SEAM_HALF = 1.6                # seconds either side of a seam during which two scenes overlap

# ---------------------------------------------------------------- colour (linear light)


def lin(hexstr):
    c = [int(hexstr[i:i + 2], 16) / 255.0 for i in (1, 3, 5)]
    return np.array([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c], np.float32)


C_EMBER = lin("#E26D43")
C_GOLD = lin("#D4934F")       # the old gold of the site, as it looks when it is lit: a touch more amber
C_BONE = lin("#F7E8D6")       # bone, warmed a little so that dim bone does not read as grey-blue
C_RUST = lin("#9A3418")
C_WARM = lin("#B9AB98")       # the warm grey light of scene s4
C_BG = lin("#0D0A09")

# ---------------------------------------------------------------- small helpers


def sstep(a, b, x):
    t = np.clip((np.asarray(x, np.float32) - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def sstep_s(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def grid(w, h):
    """Coordinates relative to the focal point, in units of the frame height. Shapes (1,w) and (h,1)."""
    px = ((np.arange(w, dtype=np.float32) + 0.5) / w - FX) * A
    py = (np.arange(h, dtype=np.float32) + 0.5) / h - FY
    return px[None, :], py[:, None]


PX, PY = grid(W, H)
R2 = PX * PX + PY * PY
R = np.sqrt(R2)
HW, HH = W // 2, H // 2                      # half resolution, for smooth fields
HPX, HPY = grid(HW, HH)
QW, QH = W // 4, H // 4                      # quarter resolution, for smoke
QPX, QPY = grid(QW, QH)


def up(a, w=W, h=H):
    return cv2.resize(a, (w, h), interpolation=cv2.INTER_LINEAR)


# value noise on a 256x256 table
_TAB = np.random.default_rng(7).random((256, 256), dtype=np.float32)


def vnoise(x, y):
    xi = np.floor(x).astype(np.int32)
    yi = np.floor(y).astype(np.int32)
    fx = x - xi
    fy = y - yi
    fx = fx * fx * (3 - 2 * fx)
    fy = fy * fy * (3 - 2 * fy)
    x0, x1 = xi & 255, (xi + 1) & 255
    y0, y1 = yi & 255, (yi + 1) & 255
    a = _TAB[y0, x0]
    b = _TAB[y0, x1]
    c = _TAB[y1, x0]
    d = _TAB[y1, x1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(x, y, octaves=4):
    s = 0.0
    amp = 0.5
    for o in range(octaves):
        s = s + amp * vnoise(x * (2 ** o) + 17.3 * o, y * (2 ** o) - 9.1 * o)
        amp *= 0.5
    return s


def add_gauss(img, cx, cy, sigma, amp):
    """Adds a small round glow at pixel position (cx, cy). img is a float32 (H,W) array."""
    r = int(sigma * 4.0 + 2)
    x0, x1 = max(0, int(cx) - r), min(W, int(cx) + r + 1)
    y0, y1 = max(0, int(cy) - r), min(H, int(cy) + r + 1)
    if x0 >= x1 or y0 >= y1:
        return
    xx = (np.arange(x0, x1, dtype=np.float32) + 0.5 - cx)[None, :]
    yy = (np.arange(y0, y1, dtype=np.float32) + 0.5 - cy)[:, None]
    img[y0:y1, x0:x1] += amp * np.exp(-(xx * xx + yy * yy) / (sigma * sigma))


# ---------------------------------------------------------------- the camera: one slow forward drift

_TG = np.linspace(0.0, TOTAL_SECONDS, TOTAL_SECONDS * 100 + 1)


def _rate(t):
    v = 0.040
    v = v * (1.0 - 0.78 * np.exp(-((t - 36.0) / 1.9) ** 2))   # s4: the camera rests on the seam
    v = v * (1.0 - sstep(51.0, 56.0, t))                       # s6: comes to a stop
    return v


_VI = np.concatenate([[0.0], np.cumsum(_rate(_TG[1:])) * 0.01])


def vint(t):
    return float(np.interp(t, _TG, _VI))


def zoom(i, t):
    """How much scene i has grown since it began to fade in. Same speed for every scene: one steady drift."""
    ref = max(0.0, CLIP_SECONDS * i - SEAM_HALF)
    return math.exp(vint(t) - vint(ref))


def weight(i, t):
    rise = 1.0 if i == 0 else sstep_s(CLIP_SECONDS * i - SEAM_HALF, CLIP_SECONDS * i + SEAM_HALF, t)
    fall = 1.0 if i == N_CLIPS - 1 else 1.0 - sstep_s(CLIP_SECONDS * (i + 1) - SEAM_HALF, CLIP_SECONDS * (i + 1) + SEAM_HALF, t)
    return rise * fall


# ---------------------------------------------------------------- scene 0: a thin line of ember light, a horizon


def scene_intro(t):
    z = zoom(0, t)
    u = t / 8.0
    wc = 0.0016 * z * (1 + 6 * u * u)
    wb1 = 0.020 * z * (1 + 4 * u * u)
    wb2 = 0.080 * z * (1 + 3 * u * u)
    sx = lerp(0.95, 0.15, float(sstep(0.0, 1.0, u ** 1.2)))
    along = 0.10 + 0.90 * np.exp(-(PX / sx) ** 2)               # (1,W) brightest at the focus
    py = PY
    core = np.exp(-(py / wc) ** 2)
    prof = 1.5 * core + 0.42 * np.exp(-(py / wb1) ** 2) + 0.10 * np.exp(-np.abs(py) / wb2)
    ember = prof * along
    # a brighter oval of light where the line is hottest
    hot = np.exp(-(PX / (0.13 * z)) ** 2 - (py / (0.020 * z * (1 + 4 * u * u))) ** 2)
    ember = ember + 0.50 * hot
    bone = 0.38 * core * along * along + 0.40 * hot * hot
    return {"ember": ember, "bone": bone}


# ---------------------------------------------------------------- scene s1: one ember point, with sparks and smoke

_RS = np.random.default_rng(11)
_SPARK = [(_RS.uniform(0, 2 * math.pi), _RS.uniform(0.04, 0.2), _RS.uniform(0.012, 0.05), _RS.uniform(6, 11), _RS.uniform(0, 11), _RS.uniform(0.18, 0.6)) for _ in range(46)]


def scene_s1(t):
    z = zoom(1, t)
    breath = 1.0 + 0.10 * math.sin(2 * math.pi * t / 3.4)
    rc = 0.0105 * z * breath
    core = np.exp(-R2 / (rc * rc))
    mid = 1.0 / (1.0 + R2 / (0.05 * z) ** 2) ** 1.5
    halo = 1.0 / (1.0 + R2 / (0.24 * z) ** 2) ** 1.2
    # smoke that catches a little of the light, drawn at quarter resolution
    qr2 = QPX * QPX + QPY * QPY
    n = fbm((QPX / z) * 2.3 + 0.05 * t, (QPY / z) * 2.3 - 0.035 * t)
    n = np.clip((n - 0.30) * 2.4, 0.0, 1.0)
    smoke = up(0.22 * n * n * np.exp(-(np.sqrt(qr2) / (0.24 * z)) ** 1.3).astype(np.float32), W, H)
    ember = 0.60 * mid + 0.085 * halo + smoke
    bone = 1.85 * core + 0.10 * mid
    # sparks drifting slowly outward
    sp = np.zeros((H, W), np.float32)
    for (ang, r0, drift, life, phase, amp) in _SPARK:
        age = ((t + phase) % life) / life
        rr = (r0 + drift * (t + phase) * 0.9 + 0.35 * age ** 1.4) * z * 0.9
        cx = (FX + math.cos(ang) * rr / A) * W
        cy = (FY + math.sin(ang) * rr) * H
        fade = math.sin(math.pi * age) ** 1.6
        add_gauss(sp, cx, cy, 2.2 + 1.2 * z, amp * fade * 0.9)
    return {"ember": ember + sp, "bone": bone}


# ---------------------------------------------------------------- scene s2: heavy folds of rust-red cloth

_FOLD_F = np.array([9.0, 17.0, 29.0, 47.0], np.float32)
_FOLD_A = np.array([1.0, 0.52, 0.26, 0.12], np.float32)
_FOLD_P = np.array([0.4, 2.1, 4.0, 1.3], np.float32)


def fold_field(px, py, t, z, flat, base_deg, depth):
    """Height field of the folds and its gradient. flat in 0..1 turns the diagonal folds into horizontal bands."""
    qx = px / z
    qy = py / z
    qx2 = qx + 0.20 * np.sin(1.7 * qy + 0.07 * t + depth) + 0.10 * np.sin(3.1 * qy - 0.05 * t)
    qy2 = qy + 0.16 * np.sin(1.3 * qx + 0.9 - 0.06 * t)
    h = 0.0
    gx = 0.0
    gy = 0.0
    for k in range(4):
        th = lerp(math.radians(base_deg) + k * 0.16, math.pi / 2, flat)
        c, s = math.cos(th), math.sin(th)
        ph = _FOLD_P[k] + (0.10 + 0.04 * k) * t + depth
        arg = _FOLD_F[k] * (qx2 * c + qy2 * s) + ph
        h = h + _FOLD_A[k] * np.sin(arg)
        d = _FOLD_A[k] * _FOLD_F[k] * np.cos(arg)
        gx = gx + d * c
        gy = gy + d * s
    return h, gx / z, gy / z


def scene_s2(t):
    z = zoom(2, t)
    u = (t - 8.0 * 2) / 8.0
    flat = float(sstep(0.62, 1.25, u))
    out_r = np.zeros((HH, HW), np.float32)
    out_e = np.zeros((HH, HW), np.float32)
    r = np.sqrt(HPX * HPX + HPY * HPY)
    for depth, zz, gain, base in ((0.0, z, 1.0, 34.0), (3.3, z * z * 1.25, 0.55, 28.0)):
        h, gx, gy = fold_field(HPX, HPY, t, zz, flat, base, depth)
        s = 0.045
        nx, ny, nz = -s * gx, -s * gy, 1.0
        inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
        # light sits above the focal point
        lx, ly, lz = -HPX, -HPY, 0.28
        li = 1.0 / np.sqrt(lx * lx + ly * ly + lz * lz)
        ndl = np.maximum((nx * lx + ny * ly + nz * lz) * inv * li, 0.0)
        hx, hy, hz = lx * li, ly * li, lz * li + 1.0
        hi = 1.0 / np.sqrt(hx * hx + hy * hy + hz * hz)
        ndh = np.maximum((nx * hx + ny * hy + nz * hz) * inv * hi, 0.0)
        fall = 1.0 / (1.0 + (r / (0.34 * zz ** 0.5)) ** 2) ** 1.5
        out_r += gain * 0.80 * (ndl ** 1.5) * fall * (0.45 + 0.55 * np.clip(0.5 + 0.18 * h, 0, 1))
        out_e += gain * 0.62 * (ndh ** 30) * fall
    return {"rust": up(out_r), "ember": up(out_e)}


# ---------------------------------------------------------------- scene s3: bands of light tearing sideways

_RT = np.random.default_rng(23)
_STRIPS = []
_y = -0.58
while _y < 0.70:
    hgt = float(_RT.uniform(0.010, 0.050))
    _STRIPS.append({
        "y0": _y, "y1": _y + hgt,
        "b": float(np.exp(_RT.normal(-0.55, 0.65))),
        "gold": bool(_RT.random() < 0.22),
        "dir": 1.0 if _RT.random() < 0.5 else -1.0,
        "v": float(_RT.uniform(0.018, 0.10)),
        "g": [(float(_RT.uniform(-0.25, 0.25)), float(_RT.uniform(0.06, 0.30)), float(_RT.uniform(0.4, 1.0))) for _ in range(2)],
        "jump": float(_RT.uniform(0, 8)),
    })
    _y += hgt


def scene_s3(t):
    z = zoom(3, t)
    tl = t - 8.0 * 3
    still = float(sstep(5.0, 7.6, tl))                     # the bands slow down and go still at the end
    ember = np.zeros((H, W), np.float32)
    gold = np.zeros((H, W), np.float32)
    px = PX[0]
    env = np.exp(-(px / (0.46 * z ** 0.5)) ** 2)
    for s in _STRIPS:
        ra = int(round((FY + s["y0"] / z) * H))
        rb = int(round((FY + s["y1"] / z) * H))
        ra, rb = max(0, ra), min(H, rb)
        if rb <= ra:
            continue
        slide = s["dir"] * s["v"] * (1 - 0.92 * still) * (tl + 2.0)
        # a soft sideways jump now and then, never a flash
        jp = 0.12 * float(sstep_s(0.0, 0.5, ((tl + s["jump"]) % 3.4) - 1.4)) * s["dir"] * (1 - still)
        line = np.zeros(W, np.float32)
        for (c0, sg, a) in s["g"]:
            line += a * np.exp(-((px - (c0 + slide + jp) * z) / (sg * z)) ** 2)
        line *= env * s["b"]
        tgt = gold if s["gold"] else ember
        tgt[ra:rb, :] += line[None, :]
    # smear a little vertically so the bands bleed into each other
    ember = cv2.GaussianBlur(ember, (0, 0), sigmaX=0.1, sigmaY=5.0)
    gold = cv2.GaussianBlur(gold, (0, 0), sigmaX=0.1, sigmaY=5.0)
    # a thin vertical line of light appears as the bands settle
    seam = np.exp(-(PX / 0.0016) ** 2) * np.exp(-(PY / 0.60) ** 4) * float(sstep(5.2, 8.0, tl)) * 0.9
    return {"ember": 0.84 * ember + 0.10 * gold + seam, "gold": 0.12 * gold, "bone": 0.1 * seam}


# ---------------------------------------------------------------- scene s4: a hard vertical split, black and warm light


def scene_s4(t):
    z = zoom(4, t)
    u = (t - 8.0 * 4) / 8.0
    px = PX                                                   # (1,W)
    py = PY                                                   # (H,1)
    ws = 0.0016 * z * (1 + 2.5 * float(sstep(0.0, 0.5, u)))
    soft = float(sstep(0.60, 1.05, u))                        # after the pause the seam melts into the light
    envy = np.exp(-(py / 0.62) ** 4)                          # (H,1)
    seam = 1.25 * np.exp(-(px / ws) ** 2) + 0.38 * np.exp(-(px / (7 * ws)) ** 2)
    lit = (1.0 + 0.9 * sstep(0.0, 0.12, px))
    glow = 0.20 * np.exp(-np.abs(px) / (0.05 * z)) * lit
    seam_total = (seam * (1 - 0.65 * soft) + glow) * envy
    # the warm grey light to the right of the seam, brightest near it
    edge = sstep(-0.004 - 0.20 * soft, 0.004 + 0.20 * soft, px)
    lum = (0.125 + 0.175 * np.exp(-np.maximum(px, 0) / 0.40)) * edge
    lum = lum * (0.45 + 0.55 * float(sstep(0.0, 0.35, u)))
    lum = lum * np.exp(-(py / 0.55) ** 2)
    lum = lum * (1.0 - 0.55 * float(sstep(0.82, 1.2, u)))
    return {"ember": seam_total, "warm": lum, "bone": 0.12 * seam_total}


# ---------------------------------------------------------------- scene s5: a grid of small ember dots, flown through

_DOT_K = 3


def scene_s5(t):
    u = (t - 8.0 * 5) / 8.0
    curve = 1.6 * float(sstep(0.45, 1.15, u))
    px = PX / (1.0 + curve * R2)
    py = PY / (1.0 + curve * R2)
    cam = vint(t) * 5.0
    ember = np.zeros((H, W), np.float32)
    gold = np.zeros((H, W), np.float32)
    bone = np.zeros((H, W), np.float32)
    env = np.exp(-(PX / 0.30) ** 2) * np.exp(-(PY / 0.46) ** 2)
    far = _DOT_K * 1.4
    for k in range(_DOT_K):
        d = 0.70 + ((k * 1.4 - cam) % far)
        s = 1.0 / d
        a = 0.115 * s
        sig = max(0.0085 * s, 0.0012)
        ux = px / a
        uy = py / a
        fx = ux - np.round(ux)
        fy = uy - np.round(uy)
        d2 = (fx * fx + fy * fy) * (a * a)
        fade = float(sstep_s(0.70, 1.15, d)) * (1.0 - float(sstep_s(far - 0.3, far + 0.7, d))) * math.exp(-0.30 * (d - 0.70))
        amp = fade * (0.0085 * s / sig) ** 2 if sig > 0.0085 * s else fade
        layer = amp * np.exp(-d2 / (sig * sig))
        (gold if k % 3 == 1 else ember).__iadd__(layer * 1.9)
        bone += layer * layer * 0.9
    # dots light up out of the glow of the scene before, and gather toward a bright core at the end
    core = np.exp(-R2 / (0.012 ** 2)) * float(sstep(0.55, 1.1, u)) * 1.2
    return {"ember": ember * env * 1.15 + 0.10 * np.exp(-R2 / 0.05) * float(sstep(0.3, 1.0, u)), "gold": gold * env, "bone": bone * env + core}


# ---------------------------------------------------------------- scene s6: rings around a bright core, coming to rest

_Q = 1.34
_LQ = math.log(_Q)


def _ring_phase(t):
    """How far the rings have travelled. Slows to a stop at the end."""
    tg = np.linspace(0.0, t, max(2, int(t * 20) + 1))
    sp = 0.30 * (1.0 - sstep(49.0, 56.0, tg))
    return float(np.trapezoid(sp, tg))


def scene_s6(t):
    z = zoom(6, t)
    phi = _ring_phase(t)
    rr = np.maximum(R * 1.04, 1e-4)
    s = np.log(rr / 0.035) / _LQ - phi
    f = s - np.floor(s + 0.5)                              # distance to the nearest ring, in ring spacings
    width = 0.075
    ring = np.exp(-(f / width) ** 2)
    env = np.exp(-(rr / 0.40) ** 2) * (1.0 - np.exp(-(rr / 0.05) ** 2))
    breath = 1.0 + 0.05 * math.sin(2 * math.pi * t / 4.2) * (1 - float(sstep(50, 55, t)))
    rc = 0.0125 * breath
    core = np.exp(-R2 / (rc * rc))
    mid = 1.0 / (1.0 + R2 / 0.05 ** 2) ** 1.5
    halo = 1.0 / (1.0 + R2 / 0.26 ** 2) ** 1.2
    return {"ember": 0.46 * ring * env + 0.50 * mid + 0.10 * halo, "gold": 0.08 * ring * env, "bone": 1.7 * core + 0.12 * mid}


SCENES = [scene_intro, scene_s1, scene_s2, scene_s3, scene_s4, scene_s5, scene_s6]

# ---------------------------------------------------------------- compositing, bloom, grade, dither

_XF = ((PX / A) + FX).astype(np.float32)                           # across the frame, 0..1
_MASK = (0.10 + 0.90 * sstep(0.10, 0.50, _XF)).astype(np.float32)   # (1,W): the left third stays quiet for the text
_VIGN = (1.0 - 0.38 * np.clip(((PX + 0.0) ** 2 / (A * 0.62) ** 2 + (PY + 0.0) ** 2 / 0.78 ** 2), 0, 1.6)).astype(np.float32)
_BGLIN = C_BG.copy()
_LUT = None


def _make_lut():
    x = np.linspace(0.0, 1.0, 65536, dtype=np.float64)
    s = np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.power(x, 1 / 2.4) - 0.055)
    return (s * 255.0).astype(np.float32)


_NOISE = None


def _noise_bank():
    rng = np.random.default_rng(99)
    return [(rng.random((H, W, 1), dtype=np.float32) - rng.random((H, W, 1), dtype=np.float32)) for _ in range(6)]


def compose(t, k):
    global _LUT, _NOISE
    if _LUT is None:
        _LUT = _make_lut()
        _NOISE = _noise_bank()
    layers = {"ember": np.zeros((H, W), np.float32), "gold": np.zeros((H, W), np.float32),
              "bone": np.zeros((H, W), np.float32), "rust": np.zeros((H, W), np.float32), "warm": np.zeros((H, W), np.float32)}
    for i, fn in enumerate(SCENES):
        w = weight(i, t)
        if w < 1e-3:
            continue
        for name, arr in fn(t).items():
            layers[name] += (w * arr) * (_MASK if arr.shape[-1] == W else 1.0)
    img = np.empty((H, W, 3), np.float32)
    for c in range(3):
        img[:, :, c] = (layers["ember"] * C_EMBER[c] + layers["gold"] * C_GOLD[c] + layers["bone"] * C_BONE[c]
                        + layers["rust"] * C_RUST[c] + layers["warm"] * C_WARM[c])
    img *= _VIGN[:, :, None]
    # bloom: what is bright spills a little light around itself, in two sizes
    lum = img.max(axis=2)
    bright = np.maximum(lum - 0.45, 0.0)[:, :, None] * (img / np.maximum(lum, 1e-4)[:, :, None])
    b1 = cv2.resize(bright, (W // 8, H // 8), interpolation=cv2.INTER_AREA)
    b1 = cv2.GaussianBlur(b1, (0, 0), 2.6)
    b2 = cv2.resize(b1, (W // 32, H // 32), interpolation=cv2.INTER_AREA)
    b2 = cv2.GaussianBlur(b2, (0, 0), 2.0)
    img += 0.22 * cv2.resize(b1, (W, H), interpolation=cv2.INTER_LINEAR) + 0.14 * cv2.resize(b2, (W, H), interpolation=cv2.INTER_LINEAR)
    img += _BGLIN[None, None, :]
    # soft shoulder instead of a hard clip, then to display values
    img = img / (1.0 + 0.55 * img) * 1.0
    idx = np.clip(img * 65535.0, 0, 65535).astype(np.uint16)
    srgb = _LUT[idx]
    nz = np.roll(_NOISE[k % 6], shift=(k * 37) % H, axis=0)
    out = np.clip(srgb + 0.85 * nz + 0.5, 0, 255).astype(np.uint8)
    return out


def frame_time(k):
    return k / FPS


def render_frame(k):
    return compose(frame_time(k), k)


# ---------------------------------------------------------------- command line


def clip_frame_range(i):
    return range(i * CLIP_FRAMES, (i + 1) * CLIP_FRAMES + 1)      # 193 frames: the last one is the next clip's first


def render_clip(i, outdir, crf=12):
    os.makedirs(outdir, exist_ok=True)
    path = os.path.join(outdir, IDS[i] + ".mp4")
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "-", "-an", "-c:v", "libx264", "-preset", "medium", "-crf", str(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", path]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    t0 = time.time()
    for n, k in enumerate(clip_frame_range(i)):
        p.stdin.write(render_frame(k).tobytes())
        if n % 24 == 0:
            print(f"[{IDS[i]}] frame {n}/{CLIP_FRAMES + 1}  {time.time() - t0:.0f}s", flush=True)
    p.stdin.close()
    p.wait()
    print(f"[{IDS[i]}] done in {time.time() - t0:.0f}s -> {path}", flush=True)
    return path


def _job(args):
    return render_clip(*args)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--test", nargs="*", type=float, help="seconds to render as single frames")
    ap.add_argument("--clip", type=int)
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--out", default="out")
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--crf", type=int, default=12)
    ap.add_argument("--cols", type=int, default=4)
    a = ap.parse_args()
    if a.test is not None:
        os.makedirs(a.out, exist_ok=True)
        tiles = []
        for ts in a.test:
            k = int(round(ts * FPS))
            t0 = time.time()
            fr = render_frame(k)
            print(f"t={ts:6.2f}s  frame {k}  {time.time() - t0:.2f}s", flush=True)
            cv2.imwrite(os.path.join(a.out, f"t{ts:05.1f}.png"), cv2.cvtColor(fr, cv2.COLOR_RGB2BGR))
            th = cv2.resize(fr, (480, 270), interpolation=cv2.INTER_AREA)
            cv2.putText(th, f"{ts:.1f}s", (8, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)
            tiles.append(th)
        cols = a.cols
        rows = (len(tiles) + cols - 1) // cols
        sheet = np.zeros((rows * 270, cols * 480, 3), np.uint8)
        for n, th in enumerate(tiles):
            sheet[(n // cols) * 270:(n // cols + 1) * 270, (n % cols) * 480:(n % cols + 1) * 480] = th
        cv2.imwrite(os.path.join(a.out, "sheet.png"), cv2.cvtColor(sheet, cv2.COLOR_RGB2BGR))
        return
    if a.clip is not None:
        render_clip(a.clip, a.out, a.crf)
        return
    if a.all:
        import multiprocessing as mp
        with mp.get_context("fork").Pool(a.jobs) as pool:
            for r in pool.imap_unordered(_job, [(i, a.out, a.crf) for i in range(N_CLIPS)]):
                pass
        return
    ap.print_help()


if __name__ == "__main__":
    main()
