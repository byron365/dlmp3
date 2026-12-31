let url = document.getElementById('url');
let reqButton = document.getElementById('reqButton');
let warningCnt = document.getElementById('warningCnt');
let warningMsg = document.getElementById('warningMsg');

let formatOp = document.getElementById('formatOp');
let preDownloadBtn = document.getElementById('preDownloadBtn');
let downloadBtn = document.getElementById('downloadBtn');
let downloadOther = document.getElementById('downloadOther');
let calidadOp = document.getElementById('calidadOp'); //Solo existe en la herramienta de video

let isVideoTool = calidadOp != null;
let data = {};
let result;

//Eventos del input
url.value = '';
url.addEventListener('input', ()=>{
    reqButton.disabled = url.value.trim() == '';
})
url.addEventListener('keydown', ev =>{
    if(ev.key == 'Enter') reqButton.click();
})

//Evento del boton de comenzar
reqButton.addEventListener('click', async ()=>{
    hideError();
    reqButton.disabled = true;
    showLoading('Loading');
    try{
        data.url = url.value.trim();
        let {info} = await reqFunction('/tools/getinfo', 'POST', data);
        showInfo(info);
        url.disabled = true;
    }catch(e){
        showError(e.message);
        reqButton.disabled = false;
    }
    hideLoading();
})

//Mostrando informacion
function showInfo(info){
    document.getElementById('VideoTitle').textContent = info.title;
    document.getElementById('thumbnail').src = info.thumbnail;
    setLabel('author', 'Author', info.author);
    setLabel('category', 'Category', info.category);
    setLabel('duration', 'Duration', convertSec(info.durationSec));

    if(isVideoTool){
        calidadOp.replaceChildren(...info.qualities.map(q => new Option(q.label, q.height)));
    }
    if(info.isLiveContent){
        showWarning('Is a Live! When the live ends, you can download it');
        preDownloadBtn.disabled = true;
    }
    document.querySelector('.reqNres').classList.add('showInfo');
}

function setLabel(id, label, value){
    let strong = document.createElement('strong');
    strong.textContent = `${label}:`;
    document.getElementById(id).replaceChildren(strong, ` ${value}`);
}

function showWarning(msg){
    warningMsg.textContent = msg;
    warningCnt.style.visibility = msg ? 'visible' : 'hidden';
}

//Eventos para los formatos de video
formatOp.addEventListener('change',()=>{
    let isSlow = ['avi', 'wmv', 'mov'].includes(formatOp.value);
    showWarning(isSlow ? `The ${formatOp.value} format may take longer to convert.` : '');
})

//Eventos para realizar la peticion de descarga
preDownloadBtn.addEventListener('click', async ()=>{
    hideError();
    preDownloadBtn.disabled = true;
    try{
        data.format = formatOp.value;
        if(isVideoTool) data.calidad = calidadOp.value;
        let {id} = await reqFunction(isVideoTool ? '/tools/dlVideo' : '/tools/dlAudio', 'POST', data);
        result = await waitJobOnScreen(id);
        if(result) showDownload();
    }catch(e){
        showError(e.message);
    }
    preDownloadBtn.disabled = false;
    hideLoading();
})

function showDownload(){
    showWarning('');
    preDownloadBtn.style.display = 'none';
    formatOp.style.display = 'none';
    if(isVideoTool) calidadOp.style.display = 'none';
    downloadBtn.style.display = 'inline-block';
    downloadOther.style.display = 'inline-block';
    downloadBtn.setAttribute('href', `/tools/downloadFile/${result.id}`);
}

//Evento para mandar la solicitud de eliminacion al precionar descargar otro
downloadOther.addEventListener('click', async ()=>{
    await cancelJob(result.id);
    location.reload();
})
