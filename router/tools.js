const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const yazl = require('yazl');
const multer = require('multer');
const router = express.Router();
const youtube = require('../Methods/youtube');
const jobs = require('../Methods/jobs');
const storage = require('../Methods/storage');
const cleanUp = require('../Methods/CleanUp');
const {ConvertMedia, audioFormats, videoFormats} = require('../Methods/converter');
const {UserError} = require('../Methods/run');

const MAX_FILE_SIZE = 500 * 1000 * 1000; //500mb
const UPLOAD_NAME = 'subido';

//Cada archivo subido se guarda en su propia carpeta de trabajo
const upload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => {
            storage.createJob().then(job => {
                req.job = job;
                cb(null, job.dir);
            }).catch(cb);
        },
        filename: (req, file, cb) => cb(null, UPLOAD_NAME)
    }),
    limits: {fileSize: MAX_FILE_SIZE, files: 1},
    defParamCharset: 'utf8' //Para no perder tildes ni eñes en los nombres
}).single('file');

const sendError = (res, e) => res.json({errors: [{error: jobs.errorMessage(e)}]});

//Rutas para servir frontend
router.get('/yttoaudio', (req,res)=>{
    res.render('ytDownload',{'toolTitle':'Youtube to Audio', 'isVideoTool':false})
})

router.get('/yttovideo', (req,res)=>{
    res.render('ytDownload',{'toolTitle':'Youtube to Video', 'isVideoTool':true})
})

router.get('/multifile', (req,res)=>{
    res.render('multiFile',{'toolTitle':'Multi File', 'limit': youtube.MAX_VIDEOS})
})

//isVideoInput: el usuario sube un video, isVideoTool: el resultado es un video
router.get('/videotoaudio', (req, res)=>{
    res.render('fileConvert', {'toolTitle': 'Video to Audio', 'isVideoInput':true, 'isVideoTool':false});
})

router.get('/videotovideo', (req, res)=>{
    res.render('fileConvert', {'toolTitle': 'Video to Video', 'isVideoInput':true, 'isVideoTool':true});
})

router.get('/audiotoaudio', (req, res)=>{
    res.render('fileConvert', {'toolTitle': 'Audio to Audio', 'isVideoInput':false, 'isVideoTool':false});
})

//Ruta para enviar informacion del video apartir de la url
router.post('/getinfo', async (req, res)=>{
    try{
        res.json({info: await youtube.GetInfo(req.body.url)});
    }catch(e){
        sendError(res, e);
    }
})

//Ruta para obtener los videos de una playlist o de varios enlaces
router.post('/getlist', async (req, res)=>{
    try{
        res.json(await youtube.GetList(req.body.links));
    }catch(e){
        sendError(res, e);
    }
})

//Descarga de YouTube, sirve tanto para audio como para video
async function processDownload(req, res, formats){
    try{
        const {url, format, calidad} = req.body;
        if(!formats.includes(format)) throw new UserError('Unknown format');
        if(!youtube.getVideoId(url)) throw new UserError('Check that the link is a YouTube video');

        const {id, dir} = await storage.createJob();
        jobs.start(id, async ({onProgress, signal})=>{
            const {file, title} = await youtube.DlVideoNAudio(url, dir, format, Number(calidad), {onProgress, signal});
            await storage.saveResult(dir, file, title, format);
        });
        res.json({id});
    }catch(e){
        sendError(res, e);
    }
}

//Ruta para Procesar el audio
router.post('/dlAudio', (req, res) => processDownload(req, res, audioFormats))

//Ruta para Procesar el video
router.post('/dlVideo', (req, res) => processDownload(req, res, videoFormats))

//Ruta para descargar varios videos, uno por uno
router.post('/dlMulti', async (req, res)=>{
    try{
        const {videos, format, calidad} = req.body;
        if(![...audioFormats, ...videoFormats].includes(format)) throw new UserError('Unknown format');
        const urls = Array.isArray(videos) ? [...new Set(videos)].map(id => `https://youtu.be/${id}`) : [];
        if(urls.length === 0) throw new UserError('Select at least one video');
        if(urls.length > youtube.MAX_VIDEOS) throw new UserError(`The limit is ${youtube.MAX_VIDEOS} videos at a time`);
        if(!urls.every(youtube.getVideoId)) throw new UserError('Check that the links are YouTube videos');

        const {id, dir} = await storage.createJob();
        jobs.start(id, async ({status, onProgress, signal})=>{
            const items = status.items = urls.map(() => ({state: 'waiting', step: 'Waiting', percent: 0}));
            for(const [i, url] of urls.entries()){
                const item = items[i];
                const itemDir = path.join(dir, `video-${i}`);
                item.state = 'working';
                try{
                    await fs.mkdir(itemDir);
                    const {file, title} = await youtube.DlVideoNAudio(url, itemDir, format, Number(calidad), {
                        signal,
                        onTitle: title => item.title = title,
                        onProgress: (step, percent) => {
                            Object.assign(item, {step, percent: Math.floor(percent)});
                            //Descargar ocupa la mayor parte del tiempo de cada video
                            const part = step === 'Converting' ? 80 + percent * 0.2 : percent * 0.8;
                            onProgress(`Video ${i + 1} of ${urls.length}`, (i * 100 + part) / urls.length);
                        }
                    });
                    item.file = await storage.saveResult(dir, file, title, format);
                    Object.assign(item, {state: 'done', step: 'Done', percent: 100});
                }catch(e){
                    if(signal.aborted) throw e;
                    //Un video con problemas no detiene a los demas
                    Object.assign(item, {state: 'error', error: jobs.errorMessage(e)});
                }
                await fs.rm(itemDir, {recursive: true, force: true});
            }
            if(!items.some(item => item.state === 'done')) throw new UserError('None of the videos could be downloaded');
        });
        res.json({id});
    }catch(e){
        sendError(res, e);
    }
})

//Ruta para consultar el avance de una descarga o conversion
router.get('/status/:id', (req, res)=>{
    const status = jobs.getStatus(req.params.id);
    res.set('Cache-Control', 'no-store');
    if(!status) return res.status(404).json({errors: [{error: 'The file is no longer available, please try again'}]});
    res.json(status);
})

//Ruta para subir archivos para la conversion
router.post('/uploadfile', (req, res)=>{
    upload(req, res, async err=>{
        if(err || !req.file){
            if(req.job) await storage.removeJob(req.job.id);
            if(err?.code === 'LIMIT_FILE_SIZE') err = new UserError('The file is too big, the limit is 500 MB');
            return sendError(res, err || new UserError('Select a file first'));
        }
        res.json({
            id: req.job.id,
            format: req.body.format,
            originalname: path.parse(req.file.originalname).name
        });
    })
})

//Ruta para procesar la conversion
router.post('/convertfile', async (req, res)=>{
    try{
        const {format, originalname, id} = req.body;
        if(![...audioFormats, ...videoFormats].includes(format)) throw new UserError('Unknown format');

        const dir = storage.jobDir(id);
        const input = dir && path.join(dir, UPLOAD_NAME);
        const exists = input && await fs.access(input).then(() => true, () => false);
        if(!exists || jobs.getStatus(id)) throw new UserError('The file is no longer available, upload it again');

        jobs.start(id, async ({onProgress, signal})=>{
            const output = path.join(dir, `salida.${format}`);
            await ConvertMedia(input, output, format, {onProgress, signal});
            await storage.saveResult(dir, output, originalname, format);
            await fs.rm(input, {force: true});
        });
        res.json({id});
    }catch(e){
        sendError(res, e);
    }
})

const fileDeleted = res => res.status(404).send('Oppps!, the file was deleted please <a href="/">Try again</a>');

//Ruta para descargar el resultado, si son varios archivos se envian juntos en un zip
router.get('/downloadFile/:id', async (req,res)=>{
    const {id} = req.params;
    const files = jobs.isWorking(id) ? [] : await storage.findResults(id);
    if(files.length === 0) return fileDeleted(res);

    //La carpeta queda en uso hasta que termine el envio, para que la limpieza no la borre
    storage.hold(id, () => new Promise(resolve => {
        res.on('close', resolve);
        if(files.length === 1) return res.download(files[0], () => {});

        const zip = new yazl.ZipFile();
        zip.on('error', e => {
            console.error(e);
            res.destroy();
        });
        //El audio y video ya vienen comprimidos, volver a hacerlo solo gastaria tiempo
        for(const file of files) zip.addFile(file, path.basename(file), {compress: false});
        res.attachment('dlmp3.zip');
        zip.outputStream.pipe(res);
        zip.end();
    }));
})

//Ruta para descargar solo uno de los archivos de una descarga multiple
router.get('/downloadFile/:id/:index', async (req,res)=>{
    const {id, index} = req.params;
    const name = jobs.getStatus(id)?.items?.[index]?.file;
    const file = name && (await storage.findResults(id)).find(f => path.basename(f) === name);
    if(!file) return fileDeleted(res);
    storage.hold(id, () => new Promise(resolve => {
        res.on('close', resolve);
        res.download(file, () => {});
    }));
})

//Ruta para eliminar el archivo, si aun esta en proceso lo cancela
router.delete('/deleteFile/:id', async (req, res)=>{
    const removed = await jobs.remove(req.params.id);
    res.json({'msg': removed ? 'Se elimino el archivo' : 'Ya no estaba disponible el archivo'});
})

//Limpiando
//Cada 5 min eliminara los archivos que tengan mas de 15 min
cleanUp.CleanUpStart(5 * 60 * 1000, 15 * 60 * 1000);


module.exports = router;
