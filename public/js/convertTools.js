let convertFile = document.getElementById('convertFile');
let selectFile = document.getElementById('selectFile');
let convertBtn = document.getElementById('convertBtn');
let downloadBtn = document.getElementById('downloadBtn');
let convertOther = document.getElementById('convertOther');
let dataForm = document.getElementById('dataForm');

const MAX_FILE_SIZE = 500 * 1000 * 1000; //500mb, el mismo limite del servidor
let result;

//Eventos del selector de archivos
function updateFile(){
    let file = convertFile.files[0];
    hideError();
    selectFile.textContent = file ? file.name : 'Select a File';
    convertBtn.disabled = !file;
    if(file && file.size > MAX_FILE_SIZE){
        convertBtn.disabled = true;
        showError('The file is too big, the limit is 500 MB');
    }
}
convertFile.addEventListener('change', updateFile);
window.addEventListener('pageshow', updateFile); //Por si se eligio antes de cargar

//Eventos del form
dataForm.addEventListener('submit', ev => ev.preventDefault());

//Sube el archivo mostrando el avance, fetch no permite saber cuanto se ha subido
function uploadFile(formData){
    return new Promise((resolve, reject)=>{
        let xhr = new XMLHttpRequest();
        let cancel = () => xhr.abort();
        xhr.open('POST', '/tools/uploadfile');
        xhr.responseType = 'json';
        xhr.upload.onprogress = ev => showLoading('Uploading', Math.floor(ev.loaded * 100 / ev.total), cancel);
        xhr.onabort = () => resolve(null);
        xhr.onerror = () => reject(connectionError());
        xhr.onload = ()=>{
            if(!xhr.response) reject(connectionError());
            else if(xhr.response.errors) reject(new Error(xhr.response.errors[0].error));
            else resolve(xhr.response);
        };
        showLoading('Uploading', 0, cancel);
        xhr.send(formData);
    });
}

//Sube el archivo y luego pide la conversion, retorna null si el usuario cancela
async function convert(){
    let uploaded = await uploadFile(new FormData(dataForm));
    if(!uploaded) return null;
    let {id} = await reqFunction('/tools/convertfile', 'POST', uploaded);
    return waitJobOnScreen(id);
}

convertBtn.addEventListener('click', async ()=>{
    hideError();
    convertBtn.disabled = true;
    try{
        result = await convert();
        if(result){
            downloadBtn.setAttribute('href', `/tools/downloadFile/${result.id}`);
            dataForm.classList.add('finished');
        }
    }catch(e){
        showError(e.message);
    }
    convertBtn.disabled = false;
    hideLoading();
})

//Elimina el archivo convertido y deja la pagina lista para otro
convertOther.addEventListener('click', async ()=>{
    await cancelJob(result.id);
    dataForm.reset();
    location.reload();
})
