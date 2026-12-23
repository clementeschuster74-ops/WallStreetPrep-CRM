# The shared CRM in one container. Build it from the repository's root:  docker compose -f crm/compose.yaml up -d --build
FROM node:22-bookworm-slim AS codex
RUN npm install --prefix /codex --no-audit --no-fund @openai/codex@0.180.0 && mv /codex/node_modules/@openai/codex-linux-*/vendor/* /opt/codex

FROM python:3.13-slim-bookworm
RUN useradd --create-home --uid 10001 crm
COPY --from=codex /opt/codex /usr/local/lib/codex
RUN ln -s ../lib/codex/bin/codex /usr/local/bin/codex
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY resume-builder/tracker_feeds.py resume-builder/tracker_sources.json resume-builder/
COPY src/data/firms.ts src/data/usLocations.ts src/data/
COPY crm crm
RUN install -d -o crm -m 700 crm/private
USER crm
VOLUME /app/crm/private
EXPOSE 4310
HEALTHCHECK CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:4310/healthz', timeout=5)"
CMD ["python", "crm/engine/server.py"]
