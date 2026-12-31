const cp = require('child_process');

//Ejecuta un programa externo (ffmpeg, ffprobe, yt-dlp) y retorna su salida
function run(command, args){
    return new Promise((resolve, reject) => {
        const child = cp.spawn(command, args, {stdio: ['ignore', 'pipe', 'pipe']});
        const out = [];
        let stderr = '';

        child.stdout.on('data', chunk => out.push(chunk));
        //Solo interesa el final, que es donde aparece el error
        child.stderr.on('data', chunk => stderr = (stderr + chunk).slice(-8000));

        child.on('error', reject); //Por ejemplo, el programa no esta instalado
        child.on('close', code => {
            if(code === 0) return resolve(Buffer.concat(out).toString());
            const error = new Error(`${command} termino con el codigo ${code}: ${stderr.trim()}`);
            error.stderr = stderr;
            reject(error);
        });
    });
}

//Error con un mensaje pensado para mostrarse al usuario
class UserError extends Error {}

module.exports = {run, UserError};
