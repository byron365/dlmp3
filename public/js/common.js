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
    let isForm = data instanceof FormData;
    let response;
    try{
        response = await fetch(url,{
            method,
            cache: 'no-cache',
            headers: isForm ? {} : {'Content-Type': 'application/json'},
            body: isForm ? data : JSON.stringify(data)
        });
        response = await response.json();
    }catch(e){
        throw new Error('Something is wrong with the connection, please try again');
    }
    if(response.errors) throw new Error(response.errors[0].error);
    return response;
}

//Funcion para el anuncio de carga
let anCicle;
let currentTitle = processingLabel.textContent;
function isLoading(activar, firstMessage){
    let screen = processingLabel.parentNode;
    clearInterval(anCicle);

    if(activar){
        let wait = currentTitle.includes('Video') ? 'Wait a few minutes...' : 'Wait a few seconds...';
        let messages = [firstMessage, wait, currentTitle];
        let pos = 0;
        processingLabel.textContent = messages[pos];
        processingLabel.style.animation = 'headShake 2.5s infinite';
        screen.style.visibility = 'visible';
        anCicle = setInterval(()=>{
            pos = (pos + 1) % messages.length;
            processingLabel.textContent = messages[pos];
        }, 2500);
    }else{
        processingLabel.style.animation = '';
        screen.style.visibility = '';
    }
}
