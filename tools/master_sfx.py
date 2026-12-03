# Masters every original in sfx_src/ into sfx_master/*.wav (regenerable, not committed),
# which tools/compress_audio.sh and tools/sprite_sfx.py then encode for shipping.
#
# Measured problems in the generated originals (tools/analyze, Dec 2026) and the fix here:
#   - variants of one sound sat up to 34 dB apart     -> loudness matched per group (RMS of the active part)
#   - peaks over 0 dBFS (clipping once encoded)        -> soft limiter, ceiling -1 dBFS
#   - up to 300 ms of silence before the sound         -> lead trimmed, so it lands on the action
#   - loop seams jumping 2.6 dB / clicking              -> equal-power crossfade of the tail into the head
#   - piercing 2.5-6 kHz and >6 kHz hiss               -> per-group EQ (presence dip, high shelf, low-pass)
#   - DC / rumble                                     -> high-pass on everything
import os, subprocess
import numpy as np
from scipy.signal import lfilter

ROOT = os.path.join(os.path.dirname(__file__), "..")
SRC = os.path.join(ROOT, "sfx_src")
OUT = os.path.join(ROOT, "sfx_master")
SR = 44100
LOOPS = {"blast_loop", "rinse_loop", "soap_loop", "hit_ceramic", "hit_metal", "hit_glass", "hit_rubber", "hit_plush", "ambience"}


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def save(path, x):
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", path], input=pcm, check=True)


# RBJ cookbook biquads.
def biquad(kind, f, q=0.707, gain_db=0.0):
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * f / SR
    c, s = np.cos(w), np.sin(w)
    al = s / (2 * q)
    if kind == "hp":
        b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]; d = [1 + al, -2 * c, 1 - al]
    elif kind == "lp":
        b = [(1 - c) / 2, 1 - c, (1 - c) / 2]; d = [1 + al, -2 * c, 1 - al]
    elif kind == "peak":
        b = [1 + al * a, -2 * c, 1 - al * a]; d = [1 + al / a, -2 * c, 1 - al / a]
    else:  # high shelf
        sq = 2 * np.sqrt(a) * al
        b = [a * ((a + 1) + (a - 1) * c + sq), -2 * a * ((a - 1) + (a + 1) * c), a * ((a + 1) + (a - 1) * c - sq)]
        d = [(a + 1) - (a - 1) * c + sq, 2 * ((a - 1) - (a + 1) * c), (a + 1) - (a - 1) * c - sq]
    return np.array(b) / d[0], np.array(d) / d[0]


EQ = {
    "base": [("hp", 40)],
    "body": [("hp", 60)],
    # Thin, shrill hiss: keep the air but take the needle out of it.
    "hiss": [("hp", 150), ("shelf", 7000, 0.707, -5), ("lp", 13000)],
    # Water on surfaces and crackles: the 2.5-6 kHz presence band is what tires the ear.
    "harsh": [("hp", 90), ("peak", 3500, 1.0, -4), ("shelf", 8000, 0.707, -3)],
    # Wet fabric: a muffled slosh, nothing above ~1.6 kHz.
    "plush": [("hp", 80), ("lp", 1600), ("lp", 1600)],
}

# name prefix -> (target RMS dBFS of the active part, EQ). First match wins.
GROUPS = [
    ("music", -20, "base"),
    ("ambience", -28, "base"),
    ("blast_loop", -20, "harsh"), ("rinse_loop", -20, "harsh"), ("soap_loop", -21, "harsh"),
    ("hit_plush", -24, "plush"), ("hit_", -22, "harsh"),
    ("spray_start", -24, "hiss"), ("spray_stop", -25, "hiss"), ("foam_attack", -24, "base"),
    ("bubble", -26, "base"), ("tick", -26, "base"),
    ("chunk_pop", -25, "harsh"), ("clean_squeak", -26, "harsh"), ("grime_crackle", -27, "harsh"), ("drips", -27, "harsh"), ("soap_dissolve", -28, "harsh"),
    ("footstep", -28, "body"), ("step_metal", -28, "body"), ("land", -27, "body"), ("jump", -28, "body"), ("rustle", -28, "body"),
    ("coin", -25, "hiss"), ("sparkle", -26, "hiss"), ("star", -24, "hiss"), ("purchase", -24, "hiss"),
    ("popup", -24, "harsh"), ("button", -24, "base"), ("invalid", -24, "base"),
    ("part_done", -22, "base"), ("milestone", -22, "base"),
    ("shine_sweep", -22, "harsh"), ("round_done", -21, "base"), ("shift_done", -21, "base"), ("start_job", -22, "base"),
]


def group(name):
    for prefix, target, eq in GROUPS:
        if name.startswith(prefix):
            return target, eq
    return -24, "base"


def eq(x, chain):
    for band in EQ[chain]:
        b, a = biquad(*band)
        x = lfilter(b, a, x)
    return x


def active_rms(x):
    win = int(SR * 0.05)
    n = len(x) // win
    if n == 0:
        return np.sqrt(np.mean(x**2)) + 1e-12
    r = np.sqrt(np.mean(x[: n * win].reshape(n, win) ** 2, axis=1))
    on = r[r > r.max() * 10 ** (-30 / 20)]  # windows within 30 dB of the loudest
    return np.sqrt(np.mean(on**2)) + 1e-12


def limit(x, ceiling=10 ** (-1 / 20), knee=0.7):
    # Soft clip above knee*ceiling: transparent below, smooth tanh into the ceiling.
    t = ceiling * knee
    y = x.copy()
    over = np.abs(x) > t
    y[over] = np.sign(x[over]) * (t + (ceiling - t) * np.tanh((np.abs(x[over]) - t) / (ceiling - t)))
    return y


def trim(x):
    env = np.abs(x)
    # Start where the sound really begins (-24 dB re peak: generated clips carry a hissy
    # lead-in above -40 dB), keeping 8 ms before it; the tail keeps everything above -50 dB.
    head = np.where(env > env.max() * 10 ** (-24 / 20))[0]
    tail = np.where(env > env.max() * 10 ** (-50 / 20))[0]
    start = max(0, head[0] - int(SR * 0.008))
    end = min(len(x), tail[-1] + int(SR * 0.03))
    y = x[start:end].copy()
    fi, fo = int(SR * 0.006), min(int(SR * 0.03), len(y) // 2)
    y[:fi] *= np.linspace(0, 1, fi)
    y[-fo:] *= np.linspace(1, 0, fo) ** 2
    return y


def seamless(x, xf_s=0.4):
    # Equal-power crossfade: the loop's tail fades out over its head, so the wrap is continuous.
    xf = int(SR * xf_s)
    out = x[: len(x) - xf].copy()
    k = np.linspace(0, np.pi / 2, xf)
    out[:xf] = x[len(x) - xf :] * np.cos(k) + x[:xf] * np.sin(k)
    return out


def master(name):
    x = load(os.path.join(SRC, name + ".mp3"))
    if name == "hit_plush":
        x = load(os.path.join(SRC, "hit_rubber.mp3"))  # the generated plush loop was pure hiss
    target, chain = group(name)
    x = eq(x - x.mean(), chain)
    if name in LOOPS:
        x = seamless(x)
    elif name != "music":
        x = trim(x)
    x *= 10 ** (target / 20) / active_rms(x)
    return limit(x)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    names = sorted(f[:-4] for f in os.listdir(SRC) if f.endswith(".mp3"))
    for n in names:
        y = master(n)
        save(os.path.join(OUT, n + ".wav"), y)
        assert np.abs(y).max() <= 10 ** (-1 / 20) + 1e-6, n  # self-check: never over the ceiling
    print(len(names), "sounds mastered into sfx_master/")
