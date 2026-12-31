const $ = id => document.getElementById(id);
const audioFormats = ['mp3', 'wma', 'aac', 'ogg', 'flac'];

let warningCnt = $('warningCnt');
let videos = []; //{id, title, durationSec, check}
let jobId;

function showStep(id){
    document.querySelectorAll('.multiStep').forEach(step => step.classList.toggle('active', step.id == id));
    window.scrollTo(0, 0);
}

function createEl(tag, className, text = ''){
    let el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    return el;
}

//Paso 1: buscar los videos
function updateFindBtn(){
    $('findBtn').disabled = $('links').value.trim() == '';
}
$('links').addEventListener('input', updateFindBtn);
//Por si se pegaron enlaces antes de cargar o el navegador restauro el texto
window.addEventListener('pageshow', updateFindBtn);
updateFindBtn();

$('findBtn').addEventListener('click', async ()=>{
    hideError();
    showLoading('Loading');
    try{
        let list = await reqFunction('/tools/getlist', 'POST', {links: $('links').value});
        videos = list.videos;
        showVideos();
        showNotes(list);
        showStep('chooseStep');
    }catch(e){
        showError(e.message);
    }
    hideLoading();
})

//Avisa si algun enlace se ignoro o si la lista se recorto
function showNotes({invalid, limit}){
    let notes = [];
    if(limit) notes.push(`Only the first ${limit} videos are shown.`);
    if(invalid.length > 0) notes.push(`${invalid.length} link(s) were skipped because they are not YouTube videos.`);
    if(notes.length == 0) return;
    $('warningMsg').textContent = notes.join(' ');
    warningCnt.style.visibility = 'visible';
    setTimeout(() => warningCnt.style.visibility = 'hidden', 6000);
}

//Paso 2: elegir los videos
function showVideos(){
    $('videoList').replaceChildren(...videos.map(video =>{
        let row = createEl('label', 'videoItem');
        let info = createEl('div', 'info');
        video.check = createEl('input', 'form-check-input');
        video.check.type = 'checkbox';
        video.check.checked = true;
        video.check.addEventListener('change', updateCount);
        info.append(createEl('div', 'title', video.title));
        if(video.durationSec) info.append(createEl('div', 'detail', convertSec(video.durationSec)));
        row.append(video.check, info);
        return row;
    }));
    updateCount();
}

const selected = () => videos.filter(video => video.check.checked);

function updateCount(){
    let count = selected().length;
    $('selectedCount').textContent = `${count} of ${videos.length} selected`;
    $('selectAll').checked = count == videos.length;
    $('selectAll').indeterminate = count > 0 && count < videos.length;
    $('startBtn').disabled = count == 0;
}

$('selectAll').addEventListener('change', ()=>{
    videos.forEach(video => video.check.checked = $('selectAll').checked);
    updateCount();
})

$('formatOp').addEventListener('change', ()=>{
    $('calidadOp').hidden = audioFormats.includes($('formatOp').value);
})

//Paso 3: descargar mostrando el avance de cada video
$('startBtn').addEventListener('click', async ()=>{
    let list = selected();
    hideError();
    $('startBtn').disabled = true;
    try{
        let {id} = await reqFunction('/tools/dlMulti', 'POST', {
            videos: list.map(video => video.id),
            format: $('formatOp').value,
            calidad: $('calidadOp').value
        });
        jobId = id;
        let rows = showProgress(list);
        showStep('progressStep');
        let status = await waitJob(id, status => updateProgress(status, rows));
        if(status) showResult(status);
        else showStep('chooseStep'); //Se cancelo
    }catch(e){
        showError(e.message);
        $('totalLabel').textContent = 'Not completed';
        showEnd();
    }
    $('startBtn').disabled = false;
})

function showProgress(list){
    $('totalLabel').textContent = 'Waiting';
    setBar($('totalBar'), 0);
    $('cancelMulti').hidden = false;
    $('cancelMulti').disabled = false;
    $('downloadAll').hidden = true;
    $('multiOther').hidden = true;

    let rows = list.map(video =>{
        let row = createEl('div', 'videoItem');
        let info = createEl('div', 'info');
        let title = createEl('div', 'title', video.title);
        let detail = createEl('div', 'detail', 'Waiting');
        let progress = createEl('div', 'progress');
        let bar = createEl('div', 'progress-bar');
        progress.append(bar);
        info.append(title, detail, progress);
        row.append(info);
        return {row, title, detail, progress, bar, isFinished: false};
    });
    $('progressList').replaceChildren(...rows.map(r => r.row));
    return rows;
}

function updateProgress(status, rows){
    if(status.state == 'working') $('totalLabel').textContent = `${status.step} - ${status.percent}%`;
    setBar($('totalBar'), status.percent);

    (status.items || []).forEach((item, i)=>{
        let row = rows[i];
        if(row.isFinished) return;
        if(item.title) row.title.textContent = item.title;
        row.detail.textContent = item.state == 'working' ? `${item.step} ${item.percent}%` : item.step;
        setBar(row.bar, item.percent);

        if(item.state == 'error'){
            row.isFinished = true;
            row.detail.textContent = item.error;
            row.detail.classList.add('error');
            row.progress.remove();
        }else if(item.state == 'done'){
            //Cada video se puede descargar sin esperar a los demas
            row.isFinished = true;
            row.progress.remove();
            let link = createEl('a', 'btn btn-success btn-sm', 'Download');
            link.href = `/tools/downloadFile/${jobId}/${i}`;
            row.row.append(link);
        }
    })
}

function showEnd(){
    $('cancelMulti').hidden = true;
    $('multiOther').hidden = false;
}

function showResult({items}){
    let done = items.filter(item => item.state == 'done').length;
    $('totalLabel').textContent = `Finished: ${done} of ${items.length} downloaded`;
    $('downloadAll').href = `/tools/downloadFile/${jobId}`;
    $('downloadAll').hidden = done < 2; //Con uno solo basta el boton del video
    showEnd();
}

$('cancelMulti').addEventListener('click', ()=>{
    $('cancelMulti').disabled = true;
    cancelJob(jobId);
})

document.querySelectorAll('.startOver').forEach(btn => btn.addEventListener('click', ()=>{
    hideError();
    showStep('linksStep');
}))

$('multiOther').addEventListener('click', ()=>{
    cancelJob(jobId);
    $('links').value = '';
    updateFindBtn();
})
