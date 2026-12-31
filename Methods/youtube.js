const fs = require('fs/promises');
const path = require('path');
const {run, UserError} = require('./run');
const {ConvertMedia, audioFormats} = require('./converter');

const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';
const MAX_VIDEOS = Number(process.env.MAX_VIDEOS) || 50; //Limite de la descarga multiple
const HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'];

const baseArgs = [
    '--ignore-config', '--no-playlist', '--no-warnings', '--no-progress',
    //YouTube exige resolver codigo JavaScript, se usa el mismo Node que corre la pagina
    '--js-runtimes', `node:${process.execPath}`
];

//Obtiene el id del video. A yt-dlp nunca se le pasa el texto que escribio el usuario
function getVideoId(text){
    let url;
    try{
        url = new URL(String(text ?? '').trim());
    }catch(e){
        return null;
    }
    if(!['http:', 'https:'].includes(url.protocol) || !HOSTS.includes(url.hostname)) return null;

    const parts = url.pathname.split('/').filter(Boolean);
    let id;
    if(url.hostname === 'youtu.be') id = parts[0];
    else if(['shorts', 'live', 'embed'].includes(parts[0])) id = parts[1];
    else if(parts[0] === 'watch') id = url.searchParams.get('v');
    return /^[\w-]{11}$/.test(id || '') ? id : null;
}

function videoUrl(text){
    const id = getVideoId(text);
    if(!id) throw new UserError('Check that the link is a YouTube video');
    return `https://www.youtube.com/watch?v=${id}`;
}

//Traduce los errores de yt-dlp a mensajes entendibles
function explain(e){
    if(e instanceof UserError) return e;
    const text = e.stderr || '';
    if(/private video/i.test(text)) return new UserError('This is a private video!');
    if(/not a bot/i.test(text)) return new UserError('YouTube is blocking this server right now, try again later');
    if(/confirm your age|age.restricted/i.test(text)) return new UserError('This video is age restricted');
    if(/members.only|join this channel/i.test(text)) return new UserError('This video is only for channel members');
    if(/premieres in|will begin in/i.test(text)) return new UserError("This video hasn't started yet");
    if(/unavailable|not available|removed|terminated/i.test(text)) return new UserError("Video isn't available!");
    return e;
}

async function ytdlp(args, url, options){
    try{
        return await run(YTDLP, [...baseArgs, ...args, '--', url], options);
    }catch(e){
        throw explain(e);
    }
}

//Lista de calidades sin repetir, de mayor a menor
function getQualities(formats = []){
    const byHeight = new Map();
    for(const f of formats){
        if(!f.height || !f.vcodec || f.vcodec === 'none') continue;
        //En los videos verticales la calidad la marca el ancho
        const size = f.width ? Math.min(f.width, f.height) : f.height;
        const label = /^\d+p/.exec(f.format_note || '')?.[0] || `${size}p`;
        if(!byHeight.has(f.height)) byHeight.set(f.height, label);
    }
    return [...byHeight].sort((a, b) => b[0] - a[0]).map(([height, label]) => ({height, label}));
}

async function GetInfo(text){
    const info = JSON.parse(await ytdlp(['-J'], videoUrl(text)));
    return {
        title: info.title,
        durationSec: info.duration || 0,
        category: info.categories?.[0] || '',
        author: info.uploader || info.channel || '',
        thumbnail: info.thumbnail || '',
        isLiveContent: Boolean(info.is_live),
        qualities: getQualities(info.formats)
    };
}

//Los enlaces que se copian desde una lista incluyen el parametro list
function getListUrl(text){
    const videoId = getVideoId(text);
    let url;
    try{
        url = new URL(String(text ?? '').trim());
    }catch(e){
        return null;
    }
    const list = url.searchParams.get('list');
    if(!HOSTS.includes(url.hostname) || !/^[\w-]{2,64}$/.test(list || '')) return null;
    if(videoId) return `https://www.youtube.com/watch?v=${videoId}&list=${list}`;
    return url.pathname === '/playlist' ? `https://www.youtube.com/playlist?list=${list}` : null;
}

//Consulta solo el titulo, es mucho mas rapido que pedir toda la informacion
async function getTitle(id){
    const link = `https://www.youtube.com/watch?v=${id}`;
    try{
        const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`,
            {signal: AbortSignal.timeout(5000)});
        return (await res.json()).title || link;
    }catch(e){
        return link; //No es indispensable, el titulo real aparece al descargar
    }
}

async function getPlaylist(url){
    const info = JSON.parse(await ytdlp(['-J', '--yes-playlist', '--flat-playlist', '--playlist-items', `1:${MAX_VIDEOS}`], url));
    const videos = (info.entries || [])
        .filter(v => v && /^[\w-]{11}$/.test(v.id) && !/^\[(private|deleted) video\]$/i.test(v.title || ''))
        .map(v => ({id: v.id, title: v.title || v.id, durationSec: v.duration || 0}));
    return {videos, total: info.playlist_count || videos.length};
}

/*
* Convierte los enlaces del usuario en una lista de videos.
* Las playlist (/playlist?list=) siempre se expanden. Un enlace de video que ademas
* trae una lista solo se expande si es el unico, porque al copiar varios videos
* de una misma lista todos traen ese parametro
*/
async function GetList(text){
    const links = String(text ?? '').split(/\s+/).filter(Boolean);
    if(links.length === 0) throw new UserError('Add at least one link');
    if(links.length > MAX_VIDEOS) throw new UserError(`The limit is ${MAX_VIDEOS} links at a time`);

    const videos = new Map(); //Sin repetidos
    const invalid = [];
    let isLimited = false;

    const found = await Promise.all(links.map(async link => {
        const listUrl = getListUrl(link);
        const id = getVideoId(link);
        if(listUrl && (!id || links.length === 1)){
            const list = await getPlaylist(listUrl);
            if(list.total > MAX_VIDEOS) isLimited = true;
            return list.videos;
        }
        if(id) return [{id, title: await getTitle(id), durationSec: 0}];
        invalid.push(link);
        return [];
    }));
    for(const video of found.flat()) if(!videos.has(video.id)) videos.set(video.id, video);
    if(videos.size === 0) throw new UserError('No videos were found in those links');

    const list = [...videos.values()];
    if(list.length > MAX_VIDEOS) isLimited = true;
    return {videos: list.slice(0, MAX_VIDEOS), invalid, limit: isLimited ? MAX_VIDEOS : null};
}

/*
* Descarga un video o audio dentro de la carpeta dir y retorna {file, title}
* onProgress recibe el paso y el porcentaje, onTitle el titulo en cuanto se conoce
*/
async function DlVideoNAudio(text, dir, format, height, {onProgress = () => {}, onTitle = () => {}, signal} = {}){
    const url = videoUrl(text);
    const isAudio = audioFormats.includes(format);
    const args = ['-j', '--no-simulate', '--match-filters', '!is_live', '-o', path.join(dir, 'origen.%(ext)s'),
        '--progress', '--newline', '--progress-template',
        'download:DLMP3 %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s'];

    if(isAudio){
        args.push('-f', 'ba/b', '--write-thumbnail', '--convert-thumbnails', 'jpg');
    }else{
        const max = Number.isInteger(height) && height > 0 ? `[height<=${height}]` : '';
        //Entre las opciones de la misma calidad se prefiere h264, que se reproduce en todos lados
        args.push('-f', `bv*${max}+ba/b${max}`, '-S', 'res,vcodec:h264,acodec:m4a', '--merge-output-format', 'mkv');
    }

    let info;
    let last = 0;
    const parts = []; //El video y su audio se descargan por separado
    onProgress('Searching', 0);
    await ytdlp(args, url, {signal, onLine: line => {
        if(line.startsWith('{')){
            info = JSON.parse(line);
            onTitle(info.title);
            onProgress('Downloading', 0);
            return;
        }
        const [mark, part, done, total] = line.split(' ');
        if(mark !== 'DLMP3' || !(total > 0)) return;
        if(!parts.includes(part)) parts.push(part);

        const ratio = Math.min(done / total, 1);
        let percent = ratio * 100;
        //El video pesa mucho mas que su audio, se le asigna el 90% de la barra
        if(!isAudio) percent = parts.length === 1 ? ratio * 90 : 90 + ratio * 10;
        last = Math.max(last, Math.min(percent, 99)); //El total es estimado, asi la barra no retrocede
        onProgress('Downloading', last);
    }});
    if(!info) throw new UserError('Is a Live! When the live ends, you can download it');

    const files = (await fs.readdir(dir)).filter(f => f.startsWith('origen.'));
    const media = files.find(f => !/\.(jpg|webp|png)$/.test(f));
    const cover = files.find(f => f.endsWith('.jpg'));
    if(!media) throw new Error('yt-dlp no genero ningun archivo');

    const file = path.join(dir, `salida.${format}`);
    await ConvertMedia(path.join(dir, media), file, format, {
        cover: cover && path.join(dir, cover),
        metadata: {title: info.title, artist: info.uploader || info.channel},
        //Arriba de 1080p YouTube solo ofrece vp9 y av1, recomprimir tardaria demasiado
        keepVideo: ['vp9', 'av1'],
        onProgress, signal
    });
    await Promise.all(files.map(f => fs.rm(path.join(dir, f), {force: true})));
    return {file, title: info.title};
}

module.exports = {GetInfo, GetList, DlVideoNAudio, getVideoId, getListUrl, getQualities, YTDLP, MAX_VIDEOS};
