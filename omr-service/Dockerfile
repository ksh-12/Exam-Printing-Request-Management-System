# OMR Service — deployed on Render.com (or any Docker host).
# Local dev keeps using .venv + uvicorn; this file is only for deployment.
FROM python:3.12-slim

# OpenCV headless still needs libGL-free runtime libs on slim images.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
# Skip the test-only deps at the bottom of requirements.txt.
RUN pip install --no-cache-dir \
    fastapi==0.115.5 \
    starlette==0.41.3 \
    "pydantic==2.10.3" \
    "pydantic-core==2.27.1" \
    "annotated-types==0.7.0" \
    "typing-extensions==4.12.2" \
    "uvicorn==0.32.1" \
    "click==8.1.7" \
    "h11==0.14.0" \
    "colorama==0.4.6" \
    "python-multipart==0.0.17" \
    "numpy==2.1.3" \
    "opencv-python-headless==4.10.0.84" \
    "pymupdf==1.24.14" \
    "pillow==11.0.0"

COPY app.py .
COPY omr ./omr

# Render injects $PORT; default 8001 for other Docker hosts.
ENV PORT=8001
EXPOSE 8001

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT}"]
