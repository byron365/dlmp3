const cp = require('child_process');

//Error con un mensaje pensado para mostrarse al usuario
class UserError extends Error {}

class CanceledError extends UserError {
    constructor(){ super('Canceled'); }
}

/*
* Ejecuta un programa externo (ffmpeg, ffprobe, yt-dlp) y retorna su salida
* onLine: recibe cada linea en cuanto aparece, util para leer el progreso
* signal: permite cancelar el proceso
*/
function run(command, args, {onLine, signal} = {}){
    return new Promise((resolve, reject) => {
        if(signal?.aborted) return reject(new CanceledError());
        const child = cp.spawn(command, args, {stdio: ['ignore', 'pipe', 'pipe']});
        const lines = [];
        let pending = '';
        let stderr = '';

        const cancel = () => child.kill();
        signal?.addEventListener('abort', cancel);

        const addLine = line => {
            if(onLine) onLine(line);
            else lines.push(line);
        };
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', chunk => {
            const parts = (pending + chunk).split('\n');
            pending = parts.pop();
            parts.forEach(addLine);
        });
        //Solo interesa el final, que es donde aparece el error
        child.stderr.on('data', chunk => stderr = (stderr + chunk).slice(-8000));

        child.on('error', reject); //Por ejemplo, el programa no esta instalado
        //Se espera a que el proceso cierre por completo para poder borrar sus archivos
        child.on('close', code => {
            signal?.removeEventListener('abort', cancel);
            if(signal?.aborted) return reject(new CanceledError());
            if(pending) addLine(pending);
            if(code === 0) return resolve(lines.join('\n'));
            const error = new Error(`${command} termino con el codigo ${code}: ${stderr.trim()}`);
            error.stderr = stderr;
            reject(error);
        });
    });
}

module.exports = {run, UserError, CanceledError};
