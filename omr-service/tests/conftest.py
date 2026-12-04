import os

# app.py loads omr-service/.env at import; keep the vision fallback disabled
# so tests stay deterministic and offline.
os.environ["OMR_VISION_API_KEY"] = ""
