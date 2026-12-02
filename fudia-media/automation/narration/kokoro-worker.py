"""CPU-only Kokoro synthesis; reads public scripts, never application credentials."""
import json
import os
import re
import sys
from pathlib import Path

os.environ.setdefault("OMP_NUM_THREADS", "4")
import numpy as np
import onnxruntime as ort
import soundfile as sf
from kokoro_onnx import Kokoro


def caption_groups(words):
    groups, current = [], []
    for word in words:
        if current and len(" ".join(current + [word])) > 52:
            groups.append(current)
            current = []
        current.append(word)
        if len(current) >= 9 or re.search(r"[.!?;]$", word):
            groups.append(current)
            current = []
    if current:
        groups.append(current)
    return groups


def synthesize(model, text, voice, speed):
    audio, sr, timings = model.create_timed(text, voice=voice, speed=speed, lang="es", trim=True)
    words = text.split()
    spans, active = [], None
    for timing in timings:
        if timing.phoneme.isspace():
            if active:
                spans.append(active)
                active = None
        else:
            active = [timing.start if active is None else active[0], timing.end]
    if active:
        spans.append(active)
    if len(spans) == len(words):
        cues, offset = [], 0
        for group in caption_groups(words):
            first, last = offset, offset + len(group) - 1
            cues.append({"text": " ".join(group), "start": float(spans[first][0]), "end": float(spans[last][1])})
            offset = last + 1
        return audio, sr, cues, "model_phoneme_timings"
    # Different G2P word boundaries: synthesize caption phrases separately so
    # subtitle boundaries follow measured audio rather than estimated word speed.
    pieces, cues, offset = [], [], 0.0
    for group in caption_groups(words):
        phrase = " ".join(group)
        piece, sr = model.create(phrase, voice=voice, speed=speed, lang="es", trim=True)
        duration = len(piece) / sr
        cues.append({"text": phrase, "start": offset, "end": offset + duration})
        pieces.append(piece)
        silence = np.zeros(round(sr * .10), dtype=np.float32)
        pieces.append(silence)
        offset += duration + .10
    return np.concatenate(pieces[:-1]), sr, cues, "measured_phrase_boundaries"


def main():
    config = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(config["model"], sess_options=options, providers=["CPUExecutionProvider"])
    model = Kokoro.from_session(session, config["voices"])
    if config["voice"] not in model.get_voices():
        raise ValueError("kokoro_spanish_voice_unavailable")
    for job in config["jobs"]:
        audio, sr, cues, alignment = synthesize(model, job["text"], config["voice"], config["speed"])
        sf.write(job["output"], audio, sr, subtype="PCM_16")
        Path(job["metadata"]).write_text(json.dumps({"duration": len(audio) / sr, "sampleRate": sr, "cues": cues, "alignment": alignment}, ensure_ascii=False), encoding="utf-8")
        print(json.dumps({"event": "kokoro_scene_generated", "id": job["id"], "seconds": round(len(audio) / sr, 3)}), flush=True)


if __name__ == "__main__":
    main()
