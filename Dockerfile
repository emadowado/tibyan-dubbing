# One image: the built visitor/admin site plus FastAPI, ffmpeg, and Node (yt-dlp's JavaScript runtime).
FROM node:22-bookworm-slim AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM python:3.12-slim-bookworm
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=web /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY server/requirements.txt /app/server/requirements.txt
RUN pip install --no-cache-dir -r /app/server/requirements.txt
COPY server /app/server
COPY --from=web /src/web/dist /app/web/dist
WORKDIR /app/server
ENV PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["bash", "/app/server/start.sh"]
