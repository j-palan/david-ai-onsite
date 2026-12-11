import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get("RESONANCE_DATA", ROOT / "data"))
os.environ.setdefault("HF_HOME", str(ROOT / ".cache" / "huggingface"))
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
TEXT_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
TEXT_REVISION = "c9745ed1d9f207416be6d2e6f8de32d1f16199bf"
AUDIO_MODEL = "laion/clap-htsat-unfused"
# Resolved revisions are recorded alongside each index build.
COLLECTION = "clips"
PREPROCESS_VERSION = "mono-48k-v1"
