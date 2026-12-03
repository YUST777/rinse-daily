# Packs every mastered one-shot in sfx_master/ into one file (public/sfx/oneshots.mp3) plus
# public/sfx/oneshots.json {name: [start_s, duration_s]}: one request instead of ~40.
# Loops and music stay separate files (a loop must wrap on its own buffer).
# Called by tools/compress_audio.sh.
import glob, json, os, subprocess, tempfile, wave

ROOT = os.path.join(os.path.dirname(__file__), "..")
SRC = os.path.join(ROOT, "sfx_master")  # mastered wavs (tools/master_sfx.py)
SFX = os.path.join(ROOT, "public", "sfx")
KEEP = {"blast_loop", "rinse_loop", "soap_loop", "hit_ceramic", "hit_metal", "hit_glass", "hit_rubber", "hit_plush", "ambience", "music", "oneshots"}
RATE, GAP = 44100, 0.12  # silence between clips so a pitched-up tail never bleeds into the next

names = sorted(f[:-4] for f in os.listdir(SRC) if f.endswith(".wav") and f[:-4] not in KEEP)
pcm, index, pos = b"", {}, int(RATE * 0.1)
pcm = b"\0\0" * pos  # lead-in: absorbs any decoder delay before the first clip
with tempfile.TemporaryDirectory() as tmp:
    for n in names:
        w = os.path.join(tmp, n + ".wav")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.join(SRC, n + ".wav"), "-ac", "1", "-ar", str(RATE), "-c:a", "pcm_s16le", w], check=True)
        with wave.open(w) as f:
            frames = f.readframes(f.getnframes())
        count = len(frames) // 2
        index[n] = [round(pos / RATE, 4), round(count / RATE, 4)]
        gap = int(RATE * GAP)
        pcm += frames + b"\0\0" * gap
        pos += count + gap
    raw = os.path.join(tmp, "all.wav")
    with wave.open(raw, "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(RATE); f.writeframes(pcm)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-b:a", "64k", os.path.join(SFX, "oneshots.mp3")], check=True)
json.dump(index, open(os.path.join(SFX, "oneshots.json"), "w"), separators=(",", ":"))
assert all(d > 0 for _, d in index.values()), "empty clip"
print(len(index), "clips,", round(pos / RATE, 1), "s,", os.path.getsize(os.path.join(SFX, "oneshots.mp3")) // 1024, "KB")
for n in names:  # shipped inside the sprite now
    p = os.path.join(SFX, n + ".mp3")
    if os.path.exists(p):
        os.remove(p)
