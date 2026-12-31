const {run, UserError} = require('./run');

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

const audioFormats = ['mp3', 'wma', 'aac', 'ogg', 'flac'];
const videoFormats = ['mp4', 'avi', 'wmv', 'mov', 'mkv'];

/*
* Los archivos los sube cualquier persona. Se limita a ffmpeg a leer archivos locales
* y contenedores multimedia, ya que una lista (m3u8, concat) podria apuntar a otros
* archivos del servidor o a su red interna.
*/
const safeInput = [
    '-protocol_whitelist', 'file',
    '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,asf,mp3,aac,ogg,flac,wav'
];

const audioCodecs = {
    mp3: ['-c:a', 'libmp3lame', '-q:a', '2'],
    wma: ['-c:a', 'wmav2', '-b:a', '192k'],
    aac: ['-c:a', 'aac', '-b:a', '192k'],
    ogg: ['-c:a', 'libvorbis', '-q:a', '6'],
    flac: ['-c:a', 'flac']
};

//Varios codecs solo aceptan dimensiones pares
const evenSize = ['-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2'];
const h264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', ...evenSize];
const videoCodecs = {
    mp4: {video: h264, audio: audioCodecs.aac},
    mov: {video: h264, audio: audioCodecs.aac},
    mkv: {video: h264, audio: audioCodecs.aac},
    avi: {video: ['-c:v', 'mpeg4', '-q:v', '3', ...evenSize], audio: audioCodecs.mp3},
    wmv: {video: ['-c:v', 'wmv2', '-q:v', '3', ...evenSize], audio: audioCodecs.wma}
};

//Codecs que se pueden pasar tal cual al nuevo contenedor, sin perder calidad ni tiempo
const copyVideo = {
    mp4: ['h264'],
    mov: ['h264'],
    mkv: ['h264', 'hevc', 'vp8', 'vp9', 'av1', 'mpeg4']
};
const copyAudio = {
    mp4: ['aac', 'mp3'],
    mov: ['aac', 'mp3'],
    mkv: ['aac', 'mp3', 'opus', 'vorbis', 'flac']
};

async function probe(input){
    let data;
    try{
        data = JSON.parse(await run(FFPROBE, ['-v', 'error', ...safeInput, '-show_streams', '-show_format', '-of', 'json', input]));
    }catch(e){
        if(e.code === 'ENOENT') throw e;
        throw new UserError('The file is damaged or is not a valid audio or video');
    }
    const streams = data.streams || [];
    const isCover = s => s.codec_type === 'video' && s.disposition?.attached_pic === 1;
    return {
        audio: streams.find(s => s.codec_type === 'audio'),
        video: streams.find(s => s.codec_type === 'video' && !isCover(s)),
        cover: streams.find(isCover),
        duration: Number(data.format?.duration) || 0
    };
}

/*
* Convierte un archivo al formato indicado
* cover: imagen de portada para mp3 y flac
* metadata: etiquetas como title y artist
* keepVideo: codecs de video extra que se pueden copiar a mp4 sin recomprimir
* onProgress: recibe el paso y el porcentaje, signal: permite cancelar
*/
async function ConvertMedia(input, output, format, {cover, metadata = {}, keepVideo = [], onProgress = () => {}, signal} = {}){
    onProgress('Converting', 0);
    const media = await probe(input);
    const args = ['-nostdin', '-y', '-v', 'error', '-nostats', '-progress', 'pipe:1', ...safeInput, '-i', input];

    if(audioFormats.includes(format)){
        if(!media.audio) throw new UserError('This file has no audio');

        const canHaveCover = format === 'mp3' || format === 'flac';
        if(canHaveCover && cover){
            args.push('-i', cover, '-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic');
        }else if(canHaveCover && media.cover){
            args.push('-map', '0:a:0', '-map', `0:${media.cover.index}`, '-c:v', 'copy', '-disposition:v:0', 'attached_pic');
        }else{
            args.push('-map', '0:a:0', '-vn');
        }
        args.push(...audioCodecs[format]);
        if(format === 'mp3') args.push('-id3v2_version', '3');
    }else if(videoFormats.includes(format)){
        if(!media.video) throw new UserError('This file has no video');

        const copyable = [...(copyVideo[format] || []), ...(format === 'mp4' ? keepVideo : [])];
        const canCopyVideo = copyable.includes(media.video.codec_name);
        const canCopyAudio = (copyAudio[format] || []).includes(media.audio?.codec_name);
        args.push('-map', `0:${media.video.index}`, '-map', '0:a:0?');
        args.push(...(canCopyVideo ? ['-c:v', 'copy'] : videoCodecs[format].video));
        args.push(...(canCopyAudio ? ['-c:a', 'copy'] : videoCodecs[format].audio));
        if(format === 'mp4' || format === 'mov') args.push('-movflags', '+faststart');
    }else{
        throw new UserError('Unknown format');
    }

    for(const [key, value] of Object.entries(metadata)){
        if(value) args.push('-metadata', `${key}=${value}`);
    }

    await run(FFMPEG, [...args, output], {signal, onLine: line => {
        //ffmpeg reporta cuantos microsegundos del archivo lleva procesados
        const time = /^out_time_us=(\d+)/.exec(line);
        if(time && media.duration) onProgress('Converting', Math.min(time[1] / 1e4 / media.duration, 99));
    }});
}

module.exports = {ConvertMedia, probe, audioFormats, videoFormats, FFMPEG};
