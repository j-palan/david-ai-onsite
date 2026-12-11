import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("RESONANCE_DATA", ROOT / "data"))
os.environ.setdefault("HF_HOME", str(ROOT / ".cache" / "huggingface"))
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
TEXT_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
TEXT_REVISION = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
AUDIO_MODEL = "laion/clap-htsat-unfused"
AUDIO_REVISION = "8fa0f1c6d0433df6e97c127f64b2a1d6c0dcda8a"
COLLECTION = "clips"
PREPROCESS_VERSION = "mono-48k-window10-weighted-v2"
