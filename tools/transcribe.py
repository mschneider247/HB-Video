"""Transcribe people footage for HB-Video captions (local, CPU; nothing leaves the machine).

Writes People/transcripts/<clip>.json: segments with word-level timings, which
People/people.json bites point into (showcase/people.ts reads both).

setup (once):  py -m venv .venv-whisper && .venv-whisper/Scripts/python -m pip install faster-whisper
usage:         .venv-whisper/Scripts/python tools/transcribe.py <footage_dir> [clip.mp4 ...]
               (no clips listed = every .mp4 in the folder)

Whisper hears "Habit Beast" as "have a feast" without a hint, so the initial
prompt names it. Still read each caption line before it ships.
"""
import json, os, subprocess, sys, time
import numpy as np
from faster_whisper import WhisperModel

PROMPT = ("Habit Beast. Hello, my name is Michael. I'm the creator of Habit Beast. "
          "I use Habit Beast every day. Now available on iOS and Android. Ricardo, Kilauea, Pele.")
OUT = os.path.join(os.path.dirname(__file__), "..", "People", "transcripts")


def load_audio(p):
    """16 kHz mono float32 via ffmpeg (PyAV 16 breaks faster-whisper's own decoding)."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0


def main():
    src = sys.argv[1]
    clips = sys.argv[2:] or sorted(f for f in os.listdir(src) if f.lower().endswith(".mp4"))
    os.makedirs(OUT, exist_ok=True)
    model = WhisperModel(os.environ.get("WHISPER_MODEL", "medium.en"), device="cpu", compute_type="int8", cpu_threads=10)
    for name in clips:
        t0 = time.time()
        segs, info = model.transcribe(load_audio(os.path.join(src, name)), language="en", word_timestamps=True,
                                      vad_filter=True, beam_size=5, initial_prompt=PROMPT,
                                      condition_on_previous_text=False)
        rows = [{"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip(),
                 "words": [{"w": w.word.strip(), "s": round(w.start, 2), "e": round(w.end, 2), "p": round(w.probability, 2)}
                           for w in (s.words or [])]} for s in segs]
        with open(os.path.join(OUT, name[:-4] + ".json"), "w", encoding="utf-8") as f:
            json.dump({"clip": name, "duration": round(info.duration, 2), "segments": rows}, f, indent=1)
        print(f"{name}: {' | '.join(r['text'] for r in rows) or '(no speech)'}  [{time.time() - t0:.0f}s]", flush=True)
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
