# ── Build stage ───────────────────────────────────────────────
FROM python:3.12.16-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016 AS builder

WORKDIR /build

COPY requirements.txt .
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt

# ── Runtime stage ─────────────────────────────────────────────
FROM python:3.12.16-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016

WORKDIR /app

COPY --from=builder /install /usr/local
COPY src/ ./src/

RUN useradd -m -r openclaw && chown -R openclaw:openclaw /app
USER openclaw

ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD python -c "import httpx; r = httpx.get('http://localhost:${GATEWAY_PORT:-8081}/health'); r.raise_for_status()" || exit 1

ENTRYPOINT ["python", "-m", "src.router"]
