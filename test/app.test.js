//Pruebas con archivos reales, necesitan ffmpeg instalado. Se ejecutan con: npm test
const {test, before, after} = require('node:test');
const assert = require('node:assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const app = require('../app');
const youtube = require('../Methods/youtube');
const storage = require('../Methods/storage');
const {CleanUp} = require('../Methods/CleanUp');
const {probe, audioFormats, videoFormats} = require('../Methods/converter');

let server, base, dir;
const created = [];

before(async ()=>{
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dlmp3-'));
    const ffmpeg = (...args) => cp.execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], {cwd: dir});
    //Tamaño impar a proposito, x264 no lo acepta sin ajustarlo
    ffmpeg('-f', 'lavfi', '-i', 'testsrc=d=1:s=321x181', '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'mpeg4', 'video.avi');
    ffmpeg('-f', 'lavfi', '-i', 'testsrc=d=1:s=320x180', '-c:v', 'libx264', 'mudo.mp4');
    ffmpeg('-f', 'lavfi', '-i', 'sine=d=1', 'audio.flac');
    fs.writeFileSync(path.join(dir, 'basura.mp4'), 'esto no es un video');
    //Una lista que intenta leer otro archivo del servidor
    fs.writeFileSync(path.join(dir, 'lista.mp4'), `#EXTM3U\n#EXTINF:1,\nfile://${dir}/audio.flac\n#EXT-X-ENDLIST\n`);
    await new Promise(r => server = app.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async ()=>{
    server.close();
    fs.rmSync(dir, {recursive: true});
    for(const id of created) await storage.removeJob(id);
});

const post = (url, body) => fetch(base + url, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
}).then(r => r.json());

async function upload(file, format, name = file){
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(path.join(dir, file))]), name);
    form.append('format', format);
    const data = await fetch(`${base}/tools/uploadfile`, {method: 'POST', body: form}).then(r => r.json());
    created.push(data.id);
    return data;
}
const convert = async (...args) => post('/tools/convertfile', await upload(...args));

test('las paginas cargan', async ()=>{
    for(const url of ['/home', '/tools/yttoaudio', '/tools/yttovideo', '/tools/videotoaudio', '/tools/videotovideo', '/tools/audiotoaudio']){
        assert.equal((await fetch(base + url)).status, 200, url);
    }
    assert.equal((await fetch(`${base}/no-existe`)).status, 404);
    assert.match(await (await fetch(`${base}/tools/videotoaudio`)).text(), /accept="\.mkv/);
});

for(const [input, formats] of [['video.avi', [...videoFormats, ...audioFormats]], ['audio.flac', audioFormats]]){
    for(const format of formats){
        test(`convierte ${input} a ${format}`, async ()=>{
            const data = await convert(input, format, 'canción ñandú.x');
            assert.equal(data.errors, undefined);
            const res = await fetch(`${base}/tools/downloadFile/${data.id}`);
            assert.equal(res.status, 200);
            assert.ok(decodeURIComponent(res.headers.get('content-disposition')).includes(`canción ñandú.${format}`));
            const out = path.join(dir, `salida.${format}`);
            fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
            const media = await probe(out);
            assert.ok(media.audio);
            assert.equal(Boolean(media.video), videoFormats.includes(format));
        });
    }
}

test('convierte videos sin sonido', async ()=>{
    assert.equal((await convert('mudo.mp4', 'mkv')).errors, undefined);
    assert.match((await convert('mudo.mp4', 'mp3')).errors[0].error, /no audio/);
});

test('rechaza archivos que no son multimedia', async ()=>{
    assert.match((await convert('basura.mp4', 'mp3')).errors[0].error, /not a valid/);
    assert.match((await convert('lista.mp4', 'mp3')).errors[0].error, /not a valid/);
});

test('los datos incorrectos no tumban el servidor', async ()=>{
    const empty = await fetch(`${base}/tools/uploadfile`, {method: 'POST', body: new FormData()}).then(r => r.json());
    assert.ok(empty.errors);
    assert.ok((await post('/tools/convertfile', {})).errors);
    assert.ok((await post('/tools/convertfile', {id: '../..', format: 'mp3', originalname: 'x'})).errors);
    assert.ok((await post('/tools/dlAudio', {url: 'hola', format: 'mp3'})).errors);
    assert.ok((await post('/tools/dlVideo', {url: 'https://youtu.be/jNQXAC9IVRw', format: 'exe'})).errors);
    assert.equal((await fetch(`${base}/home`)).status, 200);
});

test('no se puede leer ni borrar fuera de la carpeta temporal', async ()=>{
    for(const id of ['..%2Fpackage.json', '..', '..%2F..%2Fetc']){
        assert.equal((await fetch(`${base}/tools/downloadFile/${id}`)).status, 404);
        await fetch(`${base}/tools/deleteFile/${id}`, {method: 'DELETE'});
    }
    assert.ok(fs.existsSync(path.join(__dirname, '../package.json')));
});

test('el nombre del archivo no puede salir de su carpeta', async ()=>{
    const data = await upload('audio.flac', 'mp3');
    const done = await post('/tools/convertfile', {...data, originalname: '../../../fuera'});
    assert.ok((await storage.findResult(done.id)).startsWith(storage.jobDir(done.id)));
    assert.ok(Buffer.byteLength(storage.safeName('日本'.repeat(200))) <= 200);
});

test('la limpieza borra lo viejo y respeta lo que esta en proceso', async ()=>{
    const job = await storage.createJob();
    const old = new Date(Date.now() - 3600000);
    await storage.withJob(job.id, async ()=>{
        fs.utimesSync(job.dir, old, old);
        await CleanUp(60000);
        assert.ok(fs.existsSync(job.dir));
    });
    fs.utimesSync(job.dir, old, old);
    await CleanUp(60000);
    assert.ok(!fs.existsSync(job.dir));
});

test('reconoce los enlaces de YouTube', ()=>{
    const id = 'jNQXAC9IVRw';
    for(const url of [`https://www.youtube.com/watch?v=${id}&list=RDabc&index=5`, `https://youtu.be/${id}?si=x`,
        `https://m.youtube.com/watch?v=${id}`, `https://youtube.com/shorts/${id}`, `https://music.youtube.com/watch?v=${id}`]){
        assert.equal(youtube.getVideoId(url), id, url);
    }
    for(const url of ['', undefined, 'hola', '--exec=ls', 'https://www.youtube.com/playlist?list=PL1', `https://evil.com/watch?v=${id}`, 'file:///etc/passwd']){
        assert.equal(youtube.getVideoId(url), null, String(url));
    }
});

test('ordena las calidades sin repetir', ()=>{
    assert.deepEqual(youtube.getQualities([
        {height: 360, width: 640, vcodec: 'avc1', format_note: '360p'},
        {height: 1080, width: 1920, vcodec: 'vp9', format_note: '1080p60'},
        {height: 1080, width: 1920, vcodec: 'avc1', format_note: '1080p60'},
        {vcodec: 'none', acodec: 'opus'},
        {height: 1280, width: 720, vcodec: 'avc1'}
    ]), [{height: 1280, label: '720p'}, {height: 1080, label: '1080p'}, {height: 360, label: '360p'}]);
});
