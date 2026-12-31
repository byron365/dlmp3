//Funciones compartidas por las paginas de descarga y conversion
let alertCnt = document.getElementById('alertCnt');
let errorText = document.getElementById('errorText');
let processingLabel = document.getElementById('processingLabel');

//Muestra un error. Se usa textContent para que ningun texto externo se interprete como HTML
function showError(msg){
    let title = document.createElement('strong');
    title.textContent = 'Error!';
    errorText.replaceChildren(title, ` ${msg}`);
    alertCnt.style.visibility = 'visible';
}

function hideError(){
    alertCnt.style.visibility = 'hidden';
}

//Evento para cuando se cierra la alerta
alertCnt.querySelector('.btn-close').addEventListener('click', hideError);

//Hace una peticion y retorna la respuesta, si el servidor reporta un error lo lanza
async function reqFunction(url, method, data){
    let response;
    try{
        response = await fetch(url,{
            method,
            cache: 'no-cache',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(data)
        });
        response = await response.json();
    }catch(e){
        throw connectionError();
    }
    if(response.errors) throw new Error(response.errors[0].error);
    return response;
}

function connectionError(){
    let error = new Error('Something is wrong with the connection, please try again');
    error.isConnection = true;
    return error;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/*
* Consulta el avance de un trabajo hasta que termine y retorna su estado final.
* onStatus recibe cada estado. Si el usuario lo cancelo retorna null
*/
async function waitJob(id, onStatus){
    let failures = 0;
    while(true){
        try{
            let status = await reqFunction(`/tools/status/${id}`, 'GET');
            failures = 0;
            onStatus(status);
            if(status.state == 'done') return status;
            if(status.state == 'canceled') return null;
            if(status.state == 'error') throw new Error(status.error);
        }catch(e){
            //El trabajo sigue en el servidor aunque se pierda la señal un momento
            if(!e.isConnection || ++failures > 20) throw e;
        }
        await wait(700);
    }
}

function cancelJob(id){
    return reqFunction(`/tools/deleteFile/${id}`, 'DELETE').catch(() => {});
}

function setBar(bar, percent){
    bar.style.width = `${percent}%`;
    bar.setAttribute('aria-valuenow', percent);
}

//Pantalla de carga
let processingScreen = document.querySelector('.processingScreen');
let progressCnt = document.getElementById('progressCnt');
let progressBar = document.getElementById('progressBar');
let cancelBtn = document.getElementById('cancelBtn');

/*
* Muestra la pantalla de carga con un mensaje
* percent: si se indica muestra la barra de progreso
* onCancel: si se indica muestra el boton de cancelar
*/
function showLoading(message, percent, onCancel){
    let hasBar = percent != undefined;
    processingLabel.textContent = hasBar ? `${message} ${percent}%` : `${message}...`;
    progressCnt.style.display = hasBar ? 'block' : 'none';
    if(hasBar) setBar(progressBar, percent);
    cancelBtn.style.display = onCancel ? 'inline-block' : 'none';
    cancelBtn.onclick = onCancel;
    processingScreen.style.visibility = 'visible';
}

function hideLoading(){
    processingScreen.style.visibility = '';
    cancelBtn.disabled = false;
}

//Muestra el avance de un trabajo en la pantalla de carga
function waitJobOnScreen(id){
    let cancel = ()=>{
        cancelBtn.disabled = true;
        cancelJob(id);
    };
    showLoading('Processing', 0, cancel);
    return waitJob(id, status => showLoading(status.step, status.percent, cancel));
}

//Funcion para mostrar los segundos como h:mm:ss
function convertSec(sec){
    let total = Math.round(sec);
    let hours = Math.floor(total / 3600);
    let minutes = Math.floor(total % 3600 / 60);
    let seconds = String(total % 60).padStart(2, '0');
    return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}
