const storage = require('./storage');
const {UserError, CanceledError} = require('./run');

/*
* Las descargas y conversiones corren en segundo plano. El navegador recibe el id
* al instante y pregunta por el avance en /tools/status/<id>
*/
const MAX_JOBS = Number(process.env.MAX_JOBS) || 3; //Trabajos al mismo tiempo, los demas esperan su turno
const KEEP_STATUS = 20 * 60 * 1000;

const jobs = new Map();
const queue = [];
let running = 0;

async function takeTurn(){
    if(running < MAX_JOBS) running++;
    else await new Promise(next => queue.push(next)); //Quien termina le cede su lugar
}
function leaveTurn(){
    const next = queue.shift();
    if(next) next();
    else running--;
}

//Los errores esperados se muestran al usuario, los demas solo se registran en la consola
function errorMessage(e){
    if(e instanceof UserError) return e.message;
    console.error(e);
    return 'Something went wrong on the server';
}

/*
* task recibe {status, signal, onProgress}. Puede agregar datos a status,
* todo lo que contenga se envia al navegador
*/
function start(id, task){
    const controller = new AbortController();
    const {signal} = controller;
    const status = {id, state: 'working', step: 'Waiting', percent: 0};
    const onProgress = (step, percent) => Object.assign(status, {step, percent: Math.floor(percent)});

    const finished = storage.hold(id, async ()=>{
        await takeTurn();
        try{
            if(signal.aborted) throw new CanceledError();
            await task({status, signal, onProgress});
            if(signal.aborted) throw new CanceledError();
            Object.assign(status, {state: 'done', percent: 100});
        }catch(e){
            Object.assign(status, {state: signal.aborted ? 'canceled' : 'error', error: errorMessage(e)});
        }finally{
            leaveTurn();
        }
    }).then(async ()=>{
        if(status.state !== 'done') await storage.removeJob(id);
        setTimeout(() => jobs.delete(id), KEEP_STATUS).unref();
    });
    jobs.set(id, {status, controller, finished});
    return status;
}

const getStatus = id => jobs.get(id)?.status;
const isWorking = id => getStatus(id)?.state === 'working';

//Cancela el trabajo si sigue en proceso y elimina sus archivos
async function remove(id){
    if(isWorking(id)){
        const {controller, finished} = jobs.get(id);
        controller.abort();
        await finished;
        return true;
    }
    return storage.removeJob(id);
}

module.exports = {start, getStatus, isWorking, remove, errorMessage};
