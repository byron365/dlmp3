const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

/*
* Cada descarga o conversion vive en su propia carpeta: temp/<id>/
* Asi dos usuarios nunca comparten archivos y el nombre del archivo
* nunca forma parte de la ruta que llega desde el navegador.
* Los archivos terminados quedan en temp/<id>/resultado/
*/
const TEMP_DIR = path.join(__dirname, '../temp');
const ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RESULT_DIR = 'resultado';

//Carpetas en uso y cuantas tareas las usan, la limpieza no las toca
const inUse = new Map();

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
    if(!dir || inUse.has(id)) return false;
    try{
        await fs.rm(dir, {recursive: true});
        return true;
    }catch(e){
        return false;
    }
}

//Ejecuta una tarea evitando que la limpieza borre sus archivos a la mitad
async function hold(id, task){
    inUse.set(id, (inUse.get(id) || 0) + 1);
    try{
        return await task();
    }finally{
        const left = inUse.get(id) - 1;
        if(left > 0) inUse.set(id, left);
        else inUse.delete(id);
        //El tiempo de vida empieza a contar cuando termina el trabajo
        const now = new Date();
        await fs.utimes(path.join(TEMP_DIR, id), now, now).catch(() => {});
    }
}

/*
* Mueve un archivo terminado a la carpeta de resultados y retorna su nombre.
* Solo se mueve al final, asi nunca se puede descargar un archivo a medias
*/
async function saveResult(dir, file, title, format){
    const results = await fs.readdir(path.join(dir, RESULT_DIR));
    const base = safeName(title);
    let name = `${base}.${format}`;
    for(let n = 2; results.includes(name); n++) name = `${base} (${n}).${format}`;
    await fs.rename(file, path.join(dir, RESULT_DIR, name));
    return name;
}

//Retorna las rutas de los archivos terminados, vacio si ya no existen
async function findResults(id){
    const dir = jobDir(id);
    if(!dir) return [];
    try{
        const files = await fs.readdir(path.join(dir, RESULT_DIR));
        return files.sort().map(f => path.join(dir, RESULT_DIR, f));
    }catch(e){
        return [];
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

module.exports = {TEMP_DIR, jobDir, createJob, removeJob, hold, saveResult, findResults, safeName};
