const express = require('express');
const app = express();
const morgan = require('morgan');
const path = require('path');
const exphbs = require('express-handlebars');
const cors = require('cors');
const {run} = require('./Methods/run');
const {FFMPEG} = require('./Methods/converter');
const {YTDLP} = require('./Methods/youtube');


//Inicializaciones y middlewares
var port = process.env.PORT || '3000';
//El navegador consulta el avance cada segundo, no vale la pena registrarlo
app.use(morgan('dev', {skip: req => req.originalUrl.startsWith('/tools/status/')}));
app.use(express.static(path.join(__dirname, './public')));
app.use(express.urlencoded({extended:true}));
app.use(express.json());
app.use(cors());


//Motor de plantillas
app.set('views', path.join(__dirname, './views'));
app.engine('.hbs', exphbs.engine({
    defaultLayout: 'layout',
    layoutsDir: path.join(app.get('views'), 'layouts'),
    partialsDir: path.join(app.get('views'), 'partials'),
    extname: '.hbs',

}));
app.set('view engine', '.hbs');

//Variables de rutas
const indexRouter = require('./router/index');
const toolsRouter = require('./router/tools');

//Rutas
app.get('/', (req,res)=> res.redirect('/home'));
app.use('/home', indexRouter);
app.use('/tools', toolsRouter);

//Errores
app.get('*', (req,res)=>{
    res.status(404).render('404',{error:'404', msg: 'No se encontro la página'})
})

//Iniciando servidor, solo si se ejecuta directamente (las pruebas importan app)
if(require.main === module){
    app.listen(port,()=>{
        console.log(`Servidor en el puerto ${port}`);
        //Avisando si falta algun programa externo
        run(FFMPEG, ['-version']).catch(() => console.warn('AVISO: no se encontro ffmpeg, las conversiones no funcionaran'));
        run(YTDLP, ['--version']).catch(() => console.warn('AVISO: no se encontro yt-dlp, las descargas de YouTube no funcionaran'));
    })
}

module.exports = app;
