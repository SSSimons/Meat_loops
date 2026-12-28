ARG PYTHON_IMAGE=python:3.15-alpine@sha256:13776e2caf0d34b5e76aedb7cec8682d4912b694e2cfda15ec7391124c1d211b
FROM ${PYTHON_IMAGE} AS base
# Alpine security fixes may land before the official Python image is rebuilt.
RUN apk upgrade --no-cache && apk add --no-cache \
    'busybox>=1.38.0-r13' 'busybox-binsh>=1.38.0-r13' \
    'ssl_client>=1.38.0-r13' 'sqlite-libs>=3.54.1-r1'

FROM base AS builder
ARG PIP_NO_INDEX=0
# Optional local wheels are subject to the same mandatory hashes as PyPI.
RUN --mount=type=bind,source=prototype,target=/src \
    python -m pip --disable-pip-version-check install --no-cache-dir --no-compile \
    --target=/packages --only-binary=:all: --require-hashes --find-links=/src -r /src/requirements-web.txt

FROM base
RUN python -m pip uninstall -y pip && mkdir /data && chown 10001:10001 /data
COPY --from=builder /packages/ /opt/packages/
ENV PYTHONPATH=/opt/packages
WORKDIR /app
COPY prototype/*.py prototype/soundgoodizer-profiles.json ./
COPY prototype/web/ web/
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 VITAL_DATA_DIR=/data \
    VITAL_PUBLIC_ACCESS=1 VITAL_PUBLIC_ORIGIN=http://127.0.0.1:8765 VITAL_DEV_HTTP=1
USER 10001:10001
EXPOSE 8765
CMD ["python", "-m", "uvicorn", "web_server:app_factory", "--factory", "--host", "0.0.0.0", "--port", "8765", "--no-proxy-headers", "--no-access-log", "--no-server-header", "--limit-concurrency", "32"]
