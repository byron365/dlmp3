const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

/*
* Cada descarga o conversion vive en su propia carpeta: temp/<id>/
* Asi dos usuarios nunca comparten archivos y el nombre del archivo
* nunca forma parte de la ruta que llega desde el navegador.
*/
const TEMP_DIR = path.join(__dirname, '../temp');
const ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RESULT_DIR = 'resultado';

//Trabajos en proceso, la limpieza no los toca
const activeJobs = new Set();

function jobDir(id){
    if(typeof id !== 'string' || !ID_REGEX.test(id)) return null;
    return path.join(TEMP_DIR, id);
}

async function createJob(){
    const id = crypto.randomUUID();
    const dir = path.join(TEMP_DIR, id);
    await fs.mkdir(path.join(dir, RESULT_DIR), {recursive: true});
    return {id, dir};
}

async function removeJob(id){
    const dir = jobDir(id);
    if(!dir || activeJobs.has(id)) return false;
    try{
        await fs.rm(dir, {recursive: true});
        return true;
    }catch(e){
        return false;
    }
}

//Ejecuta una tarea evitando que la limpieza borre sus archivos a la mitad
async function withJob(id, task){
    activeJobs.add(id);
    try{
        return await task();
    }finally{
        activeJobs.delete(id);
        //El tiempo de vida empieza a contar cuando termina el trabajo
        const now = new Date();
        await fs.utimes(path.join(TEMP_DIR, id), now, now).catch(() => {});
    }
}

const isActive = id => activeJobs.has(id);

function resultPath(dir, title, format){
    return path.join(dir, RESULT_DIR, `${safeName(title)}.${format}`);
}

//Retorna la ruta del archivo terminado o null si ya no existe
async function findResult(id){
    const dir = jobDir(id);
    if(!dir || activeJobs.has(id)) return null;
    try{
        const [file] = await fs.readdir(path.join(dir, RESULT_DIR));
        return file ? path.join(dir, RESULT_DIR, file) : null;
    }catch(e){
        return null;
    }
}

//Quita los caracteres que no son validos en Windows, Mac o Linux
function safeName(name){
    const chars = Array.from(
        String(name ?? '').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '')
    );
    //El limite de los sistemas de archivos es de 255 bytes, no de letras
    while(Buffer.byteLength(chars.join('')) > 200) chars.pop();
    return chars.join('').trim() || 'archivo';
}

module.exports = {TEMP_DIR, jobDir, createJob, removeJob, withJob, isActive, resultPath, findResult, safeName};
