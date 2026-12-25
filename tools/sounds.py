"""Cuts the glass sounds out of the recordings named in assets/sounds/CREDITS.md.
   python3 tools/sounds.py <folder with r1.wav .. r4.wav>      (needs ffmpeg and numpy)"""
import os, subprocess, sys
import numpy as np

R = 48000
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "sounds")

# name: recording, start and length in seconds, speed (higher = smaller piece of glass), loudest point
CUTS = {
    "on1": ("r3", 0.197, 0.34, 1.22, 0.8), "on2": ("r2", 0.376, 0.165, 1.12, 0.8), "on3": ("r1", 0.156, 0.34, 1.1, 0.8), "on4": ("r4", 0.646, 0.168, 0.94, 0.8),
    "off1": ("r2", 0.586, 0.2, 1.1, 0.5), "off2": ("r2", 0.376, 0.12, 0.82, 0.42),
}
for name, (source, start, length, speed, peak) in CUTS.items():
    # Phone speakers cannot play the low part, it only makes them rattle.
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", os.path.join(sys.argv[1], source + ".wav"), "-af",
                          f"highpass=f=280,treble=g=3:f=3500,asetrate=44100*{speed},aresample={R}", "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).copy()[int(start / speed * R):int((start + length) / speed * R)]
    x[:96] *= np.linspace(0, 1, 96)
    fade = int(len(x) * 0.45); x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
    x = np.concatenate([x / np.abs(x).max() * peak, np.zeros(R // 20, np.float32)]).astype("<f4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(R), "-ac", "1", "-i", "-", "-map_metadata", "-1", "-c:a", "aac", "-b:a", "128k", os.path.join(OUT, name + ".m4a")], input=x.tobytes(), check=True)
