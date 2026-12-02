"""Local Ryan synthesis with measured phrase timing and resumable scene files."""
import hashlib
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"


def event(name, **fields):
    print(json.dumps({"event": name, **fields}), flush=True)


def sha256(file):
    digest = hashlib.sha256()
    with Path(file).open("rb") as stream:
        while block := stream.read(8 * 1024 * 1024):
            digest.update(block)
    return digest.hexdigest()


def phrases(text):
    # Sentence boundaries preserve the emphasis used in the approved Ryan sample.
    sentences = re.split(r"(?<=[.!?])\s+", text.strip())
    result = []
    for sentence in sentences:
        current = []
        for word in sentence.split():
            if current and len(" ".join(current + [word])) > 78:
                result.append(" ".join(current))
                current = []
            current.append(word)
        if current:
            result.append(" ".join(current))
    return result


def main():
    import numpy as np
    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel

    config = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    model_dir = Path(config["model"])
    proof = json.loads((model_dir / "fudia-model-provenance.json").read_text(encoding="utf-8"))
    if not proof.get("verified") or proof["revision"] != config["revision"] or not proof.get("files"):
        raise ValueError("qwen_verified_model_required")
    for item in proof["files"]:
        file = (model_dir / item["file"]).resolve()
        if not file.is_relative_to(model_dir.resolve()) or sha256(file) != item["sha256"]:
            raise ValueError("qwen_model_checksum_mismatch")
    torch.set_num_threads(4)
    torch.set_num_interop_threads(1)
    event("qwen_model_loading")
    model = Qwen3TTSModel.from_pretrained(str(model_dir), device_map="cpu", dtype=torch.float32, attn_implementation="sdpa", local_files_only=True)
    for job in config["jobs"]:
        torch.manual_seed(config["seed"])
        groups = phrases(job["text"])
        pieces, cues, offset = [], [], 0.0
        for index, phrase in enumerate(groups):
            event("qwen_phrase_started", id=job["id"], phrase=index + 1, phrases=len(groups))
            with torch.inference_mode():
                wavs, sr = model.generate_custom_voice(text=phrase, language=config["language"], speaker=config["voiceId"], do_sample=True, top_p=config["topP"], temperature=config["temperature"], max_new_tokens=config["maxNewTokens"])
            audio = wavs[0]
            seconds = len(audio) / sr
            if not np.isfinite(audio).all() or not .2 <= seconds <= 30 or float(np.sqrt(np.mean(audio ** 2))) < .00001:
                raise ValueError("qwen_generated_audio_invalid")
            cues.append({"text": phrase, "start": offset, "end": offset + seconds})
            pieces.append(audio)
            offset += seconds
            if index < len(groups) - 1:
                pause = np.zeros(round(sr * .12), dtype=np.float32)
                pieces.append(pause)
                offset += len(pause) / sr
        audio = np.concatenate(pieces)
        peak = float(np.max(np.abs(audio)))
        if peak > .98:
            audio *= .98 / peak
        output = Path(job["output"])
        sf.write(output, audio, sr, subtype="PCM_16")
        data = {"key": job["key"], "audioSha256": sha256(output), "duration": len(audio) / sr, "sampleRate": sr, "cues": cues, "alignment": "measured_phrase_boundaries"}
        metadata = Path(job["metadata"])
        temp = metadata.with_suffix(".tmp")
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        temp.replace(metadata)
        event("qwen_scene_generated", id=job["id"], key=job["key"], seconds=data["duration"])


if __name__ == "__main__":
    main()
