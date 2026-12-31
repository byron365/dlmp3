#!/usr/bin/env node
//Imita a yt-dlp para las pruebas: genera un video con ffmpeg en vez de descargarlo
const cp = require('child_process');
const args = process.argv.slice(2);
const url = args.at(-1);
const wait = ms => new Promise(r => setTimeout(r, ms));

(async ()=>{
    if(args.includes('--flat-playlist')){
        console.log(JSON.stringify({playlist_count: 120, entries: [
            {id: 'aaaaaaaaaaa', title: 'Cancion uno', duration: 185},
            {id: 'zzzzzzzzzzz', title: '[Private video]', duration: null},
            {id: 'bbbbbbbbbbb', title: 'Cancion dos', duration: 3725}
        ]}));
        return;
    }
    const id = new URL(url).searchParams.get('v');
    if(id === 'privadopriv'){
        console.error('ERROR: [youtube] Private video. Sign in if you have been granted access');
        process.exit(1);
    }
    console.log(JSON.stringify({id, title: id.startsWith('repetido') ? 'Mismo titulo' : `Video ${id}`, uploader: 'Canal'}));

    const speed = Number(process.env.FAKE_SPEED) || (id.startsWith('lento') ? 1000 : 20);
    const isVideo = args.includes('--merge-output-format');
    for(const part of isVideo ? ['137', '140'] : ['140']){
        for(let i = 0; i <= 10; i++){
            //El total cambia, igual que las estimaciones de yt-dlp
            console.log(`DLMP3 ${part} ${i * 100} ${1000 + (i % 3) * 100}`);
            await wait(speed);
        }
    }
    const out = args[args.indexOf('-o') + 1].replace('%(ext)s', isVideo ? 'mkv' : 'm4a');
    const video = isVideo ? ['-f', 'lavfi', '-i', 'testsrc=d=1:s=320x180', '-c:v', 'libx264'] : [];
    cp.execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=d=1', ...video, '-c:a', 'aac', out]);
})();
