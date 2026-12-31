# DLmp3

Página para descargar audio y video de YouTube, uno por uno, desde una playlist o desde una lista de enlaces, y convertir archivos entre formatos.

## Requisitos

- [Node.js](https://nodejs.org) 22 o superior
- [ffmpeg](https://ffmpeg.org) (incluye ffprobe)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp): `pip install -U "yt-dlp[default]"`

## Uso

```bash
npm install
npm start      # http://localhost:3000
npm run dev    # reinicia solo al guardar cambios
npm test       # pruebas
```

Con Docker, que ya incluye ffmpeg y yt-dlp:

```bash
docker build -t dlmp3 .
docker run -p 3000:3000 dlmp3
```

## Si YouTube deja de funcionar

YouTube cambia seguido. Casi siempre se arregla actualizando yt-dlp:

```bash
pip install -U "yt-dlp[default]"
```

## Variables de entorno

| Variable | Por defecto |
| --- | --- |
| `PORT` | `3000` |
| `MAX_JOBS`: trabajos al mismo tiempo, los demás esperan | `3` |
| `MAX_VIDEOS`: límite de la descarga múltiple | `50` |
| `YTDLP_PATH` | `yt-dlp` |
| `FFMPEG_PATH` | `ffmpeg` |
| `FFPROBE_PATH` | `ffprobe` |

Los archivos se guardan en `temp/` y se borran unos 15 minutos después de terminar.

Descarga solo contenido propio o que tengas permiso de descargar.
