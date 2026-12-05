# Runs the moderation worker on an always-on host (currently an Oracle Cloud server, see DEPLOY.md).
# Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set as secrets on the host.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    HF_HOME=/app/.cache/huggingface \
    PORT=7860 \
    PIP_DEFAULT_TIMEOUT=300 \
    PIP_RETRIES=10

WORKDIR /app

# CPU-only torch is much smaller than the default download.
COPY requirements.txt .
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir -r requirements.txt

COPY *.py ./

# Download the models now so the worker starts in seconds, not minutes.
RUN python -c "import moderate" && chmod -R a+rwX /app

EXPOSE 7860
CMD ["python", "worker.py"]
