const fs = require('fs/promises');
const path = require('path');
const {run, UserError} = require('./run');
const {ConvertMedia, audioFormats} = require('./converter');

const YTDLP = process.env.YTDLP_PATH || 'yt-dlp';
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

async function ytdlp(args, url){
    try{
        return await run(YTDLP, [...baseArgs, ...args, '--', url]);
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

//Descarga el video o audio en la carpeta dir. getOutput(title) indica donde queda el resultado
async function DlVideoNAudio(text, dir, format, height, getOutput){
    const url = videoUrl(text);
    const isAudio = audioFormats.includes(format);
    const args = ['-j', '--no-simulate', '--match-filters', '!is_live', '-o', path.join(dir, 'origen.%(ext)s')];

    if(isAudio){
        args.push('-f', 'ba/b', '--write-thumbnail', '--convert-thumbnails', 'jpg');
    }else{
        const max = Number.isInteger(height) && height > 0 ? `[height<=${height}]` : '';
        //Entre las opciones de la misma calidad se prefiere h264, que se reproduce en todos lados
        args.push('-f', `bv*${max}+ba/b${max}`, '-S', 'res,vcodec:h264,acodec:m4a', '--merge-output-format', 'mkv');
    }

    const json = await ytdlp(args, url);
    if(!json.trim()) throw new UserError('Is a Live! When the live ends, you can download it');
    const info = JSON.parse(json);

    const files = (await fs.readdir(dir)).filter(f => f.startsWith('origen.'));
    const media = files.find(f => !/\.(jpg|webp|png)$/.test(f));
    const cover = files.find(f => f.endsWith('.jpg'));
    if(!media) throw new Error('yt-dlp no genero ningun archivo');

    await ConvertMedia(path.join(dir, media), getOutput(info.title), format, {
        cover: cover && path.join(dir, cover),
        metadata: {title: info.title, artist: info.uploader || info.channel},
        //Arriba de 1080p YouTube solo ofrece vp9 y av1, recomprimir tardaria demasiado
        keepVideo: ['vp9', 'av1']
    });
    await Promise.all(files.map(f => fs.rm(path.join(dir, f), {force: true})));
    return info.title;
}

module.exports = {GetInfo, DlVideoNAudio, getVideoId, getQualities, YTDLP};
