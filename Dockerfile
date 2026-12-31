FROM node:24-bookworm-slim

# ffmpeg convierte los archivos, python es necesario para yt-dlp
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

# YouTube cambia seguido. Si las descargas dejan de funcionar, reconstruye con:
#   docker build --build-arg YTDLP_REFRESH=$(date +%s) -t dlmp3 .
ARG YTDLP_REFRESH=0
RUN echo "$YTDLP_REFRESH" && pip3 install --no-cache-dir --break-system-packages -U "yt-dlp[default]"

COPY . ./
RUN mkdir -p temp && chown node:node temp
USER node

EXPOSE 3000
CMD ["node", "app.js"]
