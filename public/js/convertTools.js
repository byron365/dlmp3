let convertFile = document.getElementById('convertFile');
let selectFile = document.getElementById('selectFile');
let convertBtn = document.getElementById('convertBtn');
let downloadBtn = document.getElementById('downloadBtn');
let convertOther = document.getElementById('convertOther');
let dataForm = document.getElementById('dataForm');

const MAX_FILE_SIZE = 500 * 1000 * 1000; //500mb, el mismo limite del servidor
let result;

//Eventos del selector de archivos
convertFile.addEventListener('change', ()=>{
    let file = convertFile.files[0];
    hideError();
    selectFile.textContent = file ? file.name : 'Select a File';
    convertBtn.disabled = !file;
    if(file && file.size > MAX_FILE_SIZE){
        convertBtn.disabled = true;
        showError('The file is too big, the limit is 500 MB');
    }
})

//Eventos del form
dataForm.addEventListener('submit', ev => ev.preventDefault());

//Sube el archivo y luego pide la conversion
convertBtn.addEventListener('click', async ()=>{
    let formData = new FormData(dataForm);
    hideError();
    convertBtn.disabled = true;
    try{
        isLoading(true, 'Uploading...');
        let uploaded = await reqFunction('/tools/uploadfile', 'POST', formData);
        isLoading(true, 'Converting...');
        result = await reqFunction('/tools/convertfile', 'POST', uploaded);

        downloadBtn.setAttribute('href', `/tools/downloadFile/${result.id}`);
        dataForm.classList.add('finished');
    }catch(e){
        showError(e.message);
        convertBtn.disabled = false;
    }
    isLoading(false);
})

//Elimina el archivo convertido y deja la pagina lista para otro
convertOther.addEventListener('click', async ()=>{
    await reqFunction(`/tools/deleteFile/${result.id}`, 'DELETE').catch(() => {});
    dataForm.reset();
    location.reload();
})
