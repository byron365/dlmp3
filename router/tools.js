const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const multer = require('multer');
const router = express.Router();
const youtube = require('../Methods/youtube');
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

//Los errores esperados se muestran al usuario, los demas solo se registran en la consola
function errorMessage(e){
    if(e instanceof UserError) return e.message;
    console.error(e);
    return 'Something went wrong on the server';
}

//Rutas para servir frontend
router.get('/yttoaudio', (req,res)=>{
    res.render('ytDownload',{'toolTitle':'Youtube to Audio', 'isVideoTool':false})
})

router.get('/yttovideo', (req,res)=>{
    res.render('ytDownload',{'toolTitle':'Youtube to Video', 'isVideoTool':true})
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
        res.json({errors: [{error: errorMessage(e)}]});
    }
})

//Descarga de YouTube, sirve tanto para audio como para video
async function processDownload(req, res, formats){
    let job;
    try{
        const {url, format, calidad} = req.body;
        if(!formats.includes(format)) throw new UserError('Unknown format');

        job = await storage.createJob();
        await storage.withJob(job.id, () => youtube.DlVideoNAudio(
            url, job.dir, format, Number(calidad), title => storage.resultPath(job.dir, title, format)
        ));
        res.json({id: job.id, format});
    }catch(e){
        if(job) await storage.removeJob(job.id);
        res.json({errors: [{error: errorMessage(e)}]});
    }
}

//Ruta para Procesar el audio
router.post('/dlAudio', (req, res) => processDownload(req, res, audioFormats))

//Ruta para Procesar el video
router.post('/dlVideo', (req, res) => processDownload(req, res, videoFormats))

//Ruta para subir archivos para la conversion
router.post('/uploadfile', (req, res)=>{
    upload(req, res, async err=>{
        if(err || !req.file){
            if(req.job) await storage.removeJob(req.job.id);
            let error = 'Select a file first';
            if(err?.code === 'LIMIT_FILE_SIZE') error = 'The file is too big, the limit is 500 MB';
            else if(err) error = errorMessage(err);
            return res.json({errors: [{error}]});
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
    const {format, originalname, id} = req.body;
    try{
        if(![...audioFormats, ...videoFormats].includes(format)) throw new UserError('Unknown format');

        const dir = storage.jobDir(id);
        const input = dir && path.join(dir, UPLOAD_NAME);
        const exists = input && await fs.access(input).then(() => true, () => false);
        if(!exists || storage.isActive(id)) throw new UserError('The file is no longer available, upload it again');

        await storage.withJob(id, async ()=>{
            await ConvertMedia(input, storage.resultPath(dir, originalname, format), format);
            await fs.rm(input, {force: true});
        });
        res.json({id, format});
    }catch(e){
        await storage.removeJob(id);
        res.json({errors: [{error: errorMessage(e)}]});
    }
})

//Ruta para descargar el archivo
router.get('/downloadFile/:id', async (req,res)=>{
    const file = await storage.findResult(req.params.id);
    if(!file) return res.status(404).send('Oppps!, the file was deleted please <a href="/">Try again</a>');
    res.download(file);
})

//Ruta para eliminar el archivo
router.delete('/deleteFile/:id', async (req, res)=>{
    const removed = await storage.removeJob(req.params.id);
    res.json({'msg': removed ? 'Se elimino el archivo' : 'Ya no estaba disponible el archivo'});
})

//Limpiando
//Cada 5 min eliminara los archivos que tengan mas de 15 min
cleanUp.CleanUpStart(5 * 60 * 1000, 15 * 60 * 1000);


module.exports = router;
