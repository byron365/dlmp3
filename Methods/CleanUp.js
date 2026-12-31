const fs = require('fs/promises');
const path = require('path');
const storage = require('./storage');

//Elimina las carpetas de trabajo que superen el tiempo limite
async function CleanUp(limitTime){
    let ids = [];
    try{
        ids = await fs.readdir(storage.TEMP_DIR);
    }catch(e){
        return; //Todavia no se ha creado la carpeta
    }

    await Promise.all(ids.map(async id => {
        try{
            const {mtimeMs} = await fs.stat(path.join(storage.TEMP_DIR, id));
            if(Date.now() - mtimeMs >= limitTime) await storage.removeJob(id);
        }catch(e){
            //Alguien mas elimino la carpeta, no hay nada que hacer
        }
    }));
}

let timer;
function CleanUpStart(freqTime, limitTime){
    /*
    freqTime especifica la frecuencia con la que verificara si hay archivos que eliminar
    limitTime especifica la duracion maxima que debe tener un archivo antes de eliminarlo
    */
    stopCleanUp();
    timer = setInterval(() => CleanUp(limitTime), freqTime);
    timer.unref();
}

function stopCleanUp(){
    clearInterval(timer);
}

module.exports = {CleanUp, CleanUpStart, stopCleanUp};
