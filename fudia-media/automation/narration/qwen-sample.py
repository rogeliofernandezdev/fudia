"""Generate a reproducible Ryan sample locally; no voice cloning or API keys."""
import hashlib
import argparse
import importlib.metadata
import json
import os
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
os.environ["HF_HOME"] = str(ROOT / ".cache" / "huggingface")
os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ["HF_HUB_DISABLE_XET"] = "1"


def event(name, **fields):
    print(json.dumps({"event": name, **fields}, ensure_ascii=False), flush=True)


def sha256(file):
    digest = hashlib.sha256()
    with file.open("rb") as stream:
        while block := stream.read(8 * 1024 * 1024):
            digest.update(block)
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--animated", action="store_true")
    args = parser.parse_args()
    import torch
    import numpy as np
    import soundfile as sf
    from huggingface_hub import HfApi, snapshot_download
    from qwen_tts import Qwen3TTSModel

    model_id = "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice"
    model_dir = ROOT / ".cache" / "qwen-model"
    output_dir = ROOT / "output" / "previews"
    output_dir.mkdir(parents=True, exist_ok=True)
    revision_file = model_dir / "fudia-model-provenance.json"
    verified = False
    if revision_file.exists():
        known = json.loads(revision_file.read_text(encoding="utf-8"))
        revision = known["revision"]
        verified = known.get("verified", False) and bool(known.get("files")) and all((model_dir / item["file"]).exists() and sha256(model_dir / item["file"]) == item["sha256"] for item in known.get("files", []))
    else:
        revision = HfApi(token=False).model_info(model_id).sha
    event("qwen_model_preparing", model=model_id, revision=revision)
    if not verified:
        snapshot_download(repo_id=model_id, revision=revision, local_dir=model_dir, token=False)
    if not verified:
        provenance = {"model": model_id, "revision": revision, "license": "Apache-2.0", "weights": [{"file": str(file.relative_to(model_dir)), "sha256": sha256(file)} for file in model_dir.rglob("*.safetensors")]}
        revision_file.write_text(json.dumps(provenance, indent=2), encoding="utf-8")
    text = ("¡Descubre Fudia! Conecta los pedidos de tus clientes, tu cocina y tu caja. ¡Todo en una sola plataforma!" if args.animated else "Descubre Fudia. Conecta los pedidos de tus clientes, tu cocina y tu caja en una sola plataforma.")
    spec = {"text": text, "speaker": "Ryan", "language": "Spanish", "seed": 43 if args.animated else 42, "model": model_id, "revision": revision, "engine": importlib.metadata.version("qwen-tts"), "dtype": "float32", "device": "cpu", "attention": "sdpa", "maxNewTokens": 512, "doSample": True, "topP": .9 if args.animated else .8, "temperature": .8 if args.animated else .7}
    cache_key = hashlib.sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest()
    basename = "ryan-qwen3-spanish-animated" if args.animated else "ryan-qwen3-spanish"
    manifest_file = output_dir / f"{basename}.json"
    output = output_dir / f"{basename}-raw.wav"
    if manifest_file.exists() and output.exists():
        cached = json.loads(manifest_file.read_text(encoding="utf-8"))
        if cached.get("cacheKey") == cache_key and cached.get("audioSha256") == sha256(output):
            event("qwen_sample_cache_hit", seconds=cached["seconds"])
            return
    torch.set_num_threads(4)
    torch.set_num_interop_threads(1)
    torch.manual_seed(spec["seed"])
    event("qwen_model_loading", device="cpu")
    model = Qwen3TTSModel.from_pretrained(str(model_dir), device_map="cpu", dtype=torch.float32, attn_implementation="sdpa", local_files_only=True)
    event("qwen_sample_synthesizing", speaker="Ryan", language="Spanish")
    start = time.monotonic()
    with torch.inference_mode():
        wavs, sr = model.generate_custom_voice(text=text, language="Spanish", speaker="Ryan", do_sample=spec["doSample"], top_p=spec["topP"], temperature=spec["temperature"], max_new_tokens=spec["maxNewTokens"])
    audio = wavs[0]
    duration = len(audio) / sr
    if not np.isfinite(audio).all() or not 1 <= duration <= 30 or float(np.sqrt(np.mean(audio ** 2))) < .00001:
        raise ValueError("qwen_sample_audio_invalid")
    peak = float(np.max(np.abs(audio)))
    if peak > .98:
        audio = audio * (.98 / peak)
    sf.write(output, audio, sr, subtype="PCM_16")
    metadata = {**spec, "cacheKey": cache_key, "sampleRate": sr, "seconds": duration, "generationSeconds": time.monotonic() - start, "audioSha256": sha256(output)}
    manifest_file.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    event("qwen_sample_generated", seconds=metadata["seconds"], generationSeconds=metadata["generationSeconds"])


if __name__ == "__main__":
    main()
