/* Dotir 2 - modules/memorama/memorama-silk.js
   Versión optimizada para Amazon Silk (tabletas Fire / Echo Show).

   Diferencias con memorama.js:
   · Volteo 2D (scaleX en dos mitades) en lugar de rotateY + preserve-3d +
     backface-visibility + clip-path: esa combinación se aplana o parpadea
     en Silk y obliga a componer 48 capas 3D.
   · Dorso como fondo CSS compartido (una regla por tema) en vez de un SVG
     inline por carta (24 árboles SVG menos en el DOM).
   · Las 12 imágenes de la partida se precargan y decodifican durante la
     intro, para que no haya tirones al voltear la primera vez.
   · Intro sin animación infinita de flotado; confeti reducido.
   · Sin flex-gap ni `inset` (no existen en versiones antiguas de Silk).
   · fetch con timeout compatible (AbortSignal.timeout no existe en Silk antiguo).
   · Corrige la doble llamada a _mostrarIntro() del original, que iniciaba
     la partida dos veces.
   · Sin síntesis de voz (TTS): los nombres suenan desde mp3 grabados en
     silk/audio/<es|en>/<id>.mp3, precargados al repartir los pares.
     Solo español e inglés.
*/

// silk/modules/memorama/ -> raíz de la app. Las URLs ./data, ./assets y
// ./silk/audio se resuelven contra <base href="../"> de silk/index.html (la raíz).
import { lanzarConfeti, toast } from '../../../core/ui.js';
import { Telemetry } from '../../../core/telemetry.js';

const TEMAS_URL       = './data/memorama-temas.json';
const PICS_BASE       = './';
// 9 pares = 18 cartas en 6×3: cartas grandes y casi cuadradas en una TV 16:9
const MAX_PARES       = 9;
const TEMAS_IMG_BASE  = './assets/memorama/temas/';
const DORSOS_IMG_BASE = './assets/memorama/dorsos/';
const INTRO_MS        = 2200;
const PRECARGA_MAX_MS = 5000;   // nunca esperar más que esto por las imágenes
const GIRO_MS         = 130;    // duración de cada mitad del volteo

// `dir` = subcarpeta de silk/audio/ con los mp3 de ese idioma
const IDIOMAS = [
  { id: 'es-MX', bandera: '\u{1F1F2}\u{1F1FD}', dir: 'es' },
  { id: 'en-US', bandera: '\u{1F1FA}\u{1F1F8}', dir: 'en' },
];
const AUDIO_BASE = './silk/audio/';

const LS_IDIOMAS  = 'dotir2-mem-idiomas';
const TEMA_EMOJIS = { frutas: '\u{1F34E}', transportes: '\u{1F697}', vegetales: '\u{1F966}' };

const DORSOS_BG = {
  frutas:      'linear-gradient(145deg,#1a4731 0%,#2d6a4f 40%,#52b788 100%)',
  transportes: 'linear-gradient(160deg,#03045e 0%,#0077b6 55%,#00b4d8 100%)',
  vegetales:   'linear-gradient(145deg,#3d2b1f 0%,#6b4c2a 45%,#a3793a 100%)',
  default:     'linear-gradient(135deg,#2d1b69 0%,#6a0dad 55%,#c0147a 100%)',
};

let _container   = null;
let _temas       = [];
let _temaActivo  = null;
let _itemMap     = {};
let _seleccion   = [];   // items de la partida actual
let _cartas      = [];
let _cartasEl    = [];   // referencias DOM, evita querySelector en cada toque
let _volteadas   = [];
let _bloqueado   = false;
let _parejas     = 0;
let _intentos    = 0;
let _tsInicio    = 0;
let _introTimeout = null;
let _timers      = [];

let _idiomasActivos = new Set(_leerIdiomas());

// Audios de nombres: clave "<idioma>/<id>" -> object URL del mp3 ya descargado
let _sonidos     = {};
let _precargaGen = 0;     // invalida precargas de una partida anterior
let _reproductor = null;  // un solo <audio> reutilizado (Silk limita reproductores simultáneos)

function _leerIdiomas() {
  // Ignora idiomas guardados por la versión completa (fr-FR, zh-CN)
  const validos = IDIOMAS.map(l => l.id);
  try {
    const a = JSON.parse(localStorage.getItem(LS_IDIOMAS) || '["es-MX"]');
    const f = Array.isArray(a) ? a.filter(x => validos.indexOf(x) !== -1) : [];
    return f.length ? f : ['es-MX'];
  } catch (_) { return ['es-MX']; }
}

const _q       = sel => _container && _container.querySelector(sel);
const _idiomaAl = () => { const a = Array.from(_idiomasActivos); return a[Math.floor(Math.random() * a.length)]; };
const _nombre  = (item, idioma) => (item && (item[idioma] || item['es-MX'])) || String(item && item.id);
const _imgUrl  = item => (_temaActivo && _temaActivo.carpeta_img && item && item.imagen)
  ? PICS_BASE + _temaActivo.carpeta_img + item.imagen : null;
const _audioUrl = (itemId, idioma) => {
  const l = IDIOMAS.find(x => x.id === idioma) || IDIOMAS[0];
  return AUDIO_BASE + l.dir + '/' + itemId + '.mp3';
};

function _later(fn, ms) {
  const t = setTimeout(() => { _timers = _timers.filter(x => x !== t); fn(); }, ms);
  _timers.push(t);
  return t;
}
function _limpiarTimers() {
  _timers.forEach(clearTimeout); _timers = [];
  if (_introTimeout) { clearTimeout(_introTimeout); _introTimeout = null; }
}

function _barajar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function _fetchTimeout(url, ms) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  return fetch(url, ctrl ? { signal: ctrl.signal } : {})
    .then(r => { if (t) clearTimeout(t); return r; },
          e => { if (t) clearTimeout(t); throw e; });
}

async function _cargarTemas() {
  if (_temas.length) return;
  try {
    const res = await _fetchTimeout(TEMAS_URL, 8000);
    if (!res.ok) throw new Error('memorama-temas.json: ' + res.status);
    _temas = await res.json();
  } catch (e) {
    console.error('[Memorama-Silk]', e);
    _temas = [];
  }
}

async function _cargarTema(meta) {
  const res = await _fetchTimeout('./' + meta.archivo, 8000);
  if (!res.ok) throw new Error(meta.archivo);
  return res.json();
}

// Precarga + decodificación; resuelve siempre (con o sin errores) y con tope de tiempo
function _precargar(urls) {
  const una = url => new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      if (img.decode) img.decode().then(resolve, resolve);
      else resolve();
    };
    img.onerror = resolve;
    img.src = url;
  });
  return Promise.race([
    Promise.all(urls.map(una)),
    new Promise(r => setTimeout(r, PRECARGA_MAX_MS)),
  ]);
}

// -- Audios de nombres ---

function _liberarSonidos() {
  if (_reproductor) { try { _reproductor.pause(); } catch (_) {} _reproductor.removeAttribute('src'); }
  Object.keys(_sonidos).forEach(k => URL.revokeObjectURL(_sonidos[k]));
  _sonidos = {};
}

// Descarga los mp3 (ambos idiomas) de los pares de la partida a memoria.
// Pasan por el service worker (cache-first para .mp3), así que tras la primera
// vez también funcionan sin conexión. Resuelve siempre; un audio que falte solo
// queda sin sonido.
function _precargarAudios(items) {
  const gen = ++_precargaGen;
  _liberarSonidos();
  const tareas = [];
  items.forEach(item => {
    IDIOMAS.forEach(({ id: idioma }) => {
      const url = _audioUrl(item.id, idioma);
      tareas.push(
        _fetchTimeout(url, 8000)
          .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
          .then(blob => {
            if (gen !== _precargaGen) return;   // ya se repartió otra partida
            _sonidos[idioma + '/' + item.id] = URL.createObjectURL(blob);
          })
          .catch(e => console.warn('[Memorama-Silk] audio no disponible:', url, e && e.message))
      );
    });
  });
  return Promise.race([
    Promise.all(tareas),
    new Promise(r => setTimeout(r, PRECARGA_MAX_MS)),
  ]);
}

function _reproducirNombre(itemId, idioma) {
  // Si la precarga aún no terminó (o falló por tiempo), se intenta la URL directa
  const src = _sonidos[idioma + '/' + itemId] || _audioUrl(itemId, idioma);
  if (!_reproductor) {
    _reproductor = new Audio();
    _reproductor.preload = 'auto';
  }
  try { _reproductor.pause(); } catch (_) {}
  _reproductor.src = src;
  try { _reproductor.currentTime = 0; } catch (_) {}
  const p = _reproductor.play();
  if (p && p.catch) p.catch(e => console.warn('[Memorama-Silk] play:', src, e && e.message));
}

function _detenerSonido() {
  if (_reproductor) { try { _reproductor.pause(); } catch (_) {} }
}

// Precarga imágenes y audios de la selección actual en paralelo
function _precargarPartida() {
  return Promise.all([
    _precargar(_seleccion.map(_imgUrl).filter(Boolean)),
    _precargarAudios(_seleccion),
  ]);
}

// -- Ciclo de vida ---

export async function init(container) {
  _container = container;
  await _cargarTemas();
  if (!_container) return;
  _renderShell();
  _renderNavAcciones();
  _renderListaTemas();
  _mostrarModalTemas();
}

export function destroy() {
  _limpiarTimers();
  _precargaGen++;
  _liberarSonidos();
  _reproductor = null;
  _cartas = []; _cartasEl = []; _volteadas = [];
  _temaActivo = null; _container = null;
  const acc = document.getElementById('modulo-acciones');
  if (acc) acc.innerHTML = '';
  const s = document.getElementById('mem-nav-style');
  if (s) s.remove();
}

export function pause() {
  const acc = document.getElementById('modulo-acciones');
  if (acc) acc.innerHTML = '';
}

export async function resume(container) {
  _container = container;
  _renderNavAcciones();
  _renderListaTemas();
}

export function onEnter() { }
export function onLeave() { _detenerSonido(); }

// -- Barra superior ---

function _renderNavAcciones() {
  const acc = document.getElementById('modulo-acciones');
  if (!acc) return;
  acc.innerHTML = '';

  // Una sola acción en la barra. El idioma se elige en el modal de temas y "otra partida"
  // es elegir el mismo tema de nuevo.
  const btnTema = document.createElement('button');
  btnTema.className = 'd-nav-btn';
  btnTema.textContent = '\u{1F3B4} Cambiar tema';
  btnTema.addEventListener('click', _mostrarModalTemas);
  acc.appendChild(btnTema);
}

// -- Shell ---

function _cssDorsos() {
  let css = '';
  Object.keys(DORSOS_BG).forEach(id => {
    const sel = id === 'default' ? '.mem-dorso' : '[data-tema="' + id + '"] .mem-dorso';
    // Si el PNG de patrón no existe, el gradiente de abajo queda visible
    css += sel + '{background-color:#2d1b69;background-image:url(' + DORSOS_IMG_BASE + id + '.png),' + DORSOS_BG[id] + ';background-repeat:repeat,no-repeat;background-size:auto,100% 100%;}';
  });
  return css;
}

function _renderShell() {
  _container.innerHTML =
    '<style>' +
    '#mem-wrap{display:flex;flex-direction:column;height:100%;overflow:hidden;position:relative;}' +
    '#mem-grid-wrap{flex:1;min-height:0;padding:2.5vh 4vw;display:flex;opacity:1;transition:opacity .3s ease;}' +
    '#mem-grid-wrap.oculto{opacity:0;}' +
    '#mem-grid{width:100%;display:grid;grid-gap:2vh 1.6vw;grid-template-columns:repeat(6,1fr);grid-template-rows:repeat(3,1fr);}' +
    '@media (orientation:portrait){#mem-grid{grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(6,1fr);}}' +

    '.mem-carta{position:relative;min-height:0;cursor:pointer;border-radius:10px;' +
      'transition:transform ' + GIRO_MS + 'ms ease-in-out, opacity .35s ease;}' +
    '.mem-carta.girando{transform:scaleX(0);}' +
    '.mem-carta.encontrada{opacity:0;transform:scale(.6);pointer-events:none;}' +
    '.mem-cara{position:absolute;top:0;left:0;right:0;bottom:0;border-radius:14px;overflow:hidden;}' +
    '.mem-carta{border-radius:14px;}' +
    '.mem-dorso{border:3px solid rgba(255,255,255,0.45);}' +
    '.mem-frente{display:none;background:#fff;flex-direction:column;align-items:center;justify-content:center;padding:8px;}' +
    '.mem-carta.volteada .mem-dorso{display:none;}' +
    '.mem-carta.volteada .mem-frente{display:flex;}' +
    '.mem-frente img{width:100%;flex:1;min-height:0;object-fit:contain;pointer-events:none;}' +
    '.mem-label{font-size:1.1rem;font-weight:900;text-align:center;color:#1a1a2e;line-height:1.1;margin-top:4px;flex-shrink:0;pointer-events:none;}' +
    _cssDorsos() +

    /* Acierto: el par encontrado se muestra en grande en el centro */
    '#mem-acierto{position:absolute;top:0;left:0;right:0;bottom:0;z-index:45;display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:0;transition:opacity .2s ease;}' +
    '#mem-acierto.visible{opacity:1;}' +
    '#mem-acierto-box{background:#fff;border-radius:28px;padding:24px 40px;display:flex;flex-direction:column;align-items:center;transform:scale(.8);transition:transform .25s cubic-bezier(.34,1.56,.64,1);}' +
    '#mem-acierto.visible #mem-acierto-box{transform:scale(1);}' +
    '#mem-acierto img{width:34vh;height:34vh;object-fit:contain;}' +
    '#mem-acierto-nombre{color:#1a1a2e;font-size:2.6rem;font-weight:900;margin-top:8px;text-align:center;}' +

    /* Elección de tema: mosaicos grandes en cuadrícula */
    '#mem-modal{position:absolute;top:0;left:0;right:0;bottom:0;z-index:40;display:flex;align-items:center;justify-content:center;transition:opacity .25s ease;}' +
    '#mem-modal.oculto{opacity:0;pointer-events:none;}' +
    '#mem-modal-box{background:rgba(20,12,44,0.94);border-radius:28px;padding:3vh 3vw;width:92%;max-width:1100px;border:1px solid rgba(255,255,255,0.15);max-height:86vh;overflow-y:auto;}' +
    '#mem-modal-box h2{color:#fff;font-size:1.6rem;font-weight:900;text-align:center;margin-bottom:2vh;}' +
    /* Idioma de los nombres: una fila discreta sobre los temas (antes estaba en Ajustes) */
    '#mem-idioma{display:flex;align-items:center;justify-content:center;margin-bottom:2.5vh;}' +
    '#mem-idioma span{color:rgba(255,255,255,0.6);font-size:1.05rem;font-weight:800;margin-right:14px;}' +
    '.mem-idioma-btn{min-height:48px;padding:0 20px;margin:0 6px;border-radius:14px;border:2px solid transparent;background:rgba(255,255,255,0.08);color:rgba(255,255,255,0.75);font-family:inherit;font-size:1.05rem;font-weight:900;cursor:pointer;}' +
    '.mem-idioma-btn.activo{background:#7C3AED;color:#fff;}' +
    '#mem-lista-temas{display:grid;grid-template-columns:repeat(4,1fr);grid-gap:2vh 1.6vw;}' +
    '.mem-tema-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:2vh 1vw;min-height:24vh;border-radius:22px;border:none;background:rgba(255,255,255,0.08);color:#fff;cursor:pointer;font-family:inherit;}' +
    '.mem-tema-btn:focus{background:rgba(255,255,255,0.20);}' +
    '.mem-tema-btn .mt-emoji{font-size:4rem;width:14vh;height:14vh;margin-bottom:1.2vh;display:flex;align-items:center;justify-content:center;}' +
    '.mem-tema-btn .mt-emoji img{width:14vh;height:14vh;object-fit:cover;border-radius:16px;}' +
    '.mem-tema-btn .mt-titulo{font-weight:900;font-size:1.35rem;text-align:center;}' +
    '#mem-modal-cancelar{display:block;margin:2.5vh auto 0;min-height:52px;padding:0 32px;border-radius:16px;border:none;background:rgba(255,255,255,0.12);color:#fff;font-size:1.1rem;font-weight:900;cursor:pointer;font-family:inherit;}' +

    '#mem-intro{position:absolute;top:0;left:0;right:0;bottom:0;z-index:30;display:flex;flex-direction:column;align-items:center;justify-content:center;opacity:0;pointer-events:none;transition:opacity .3s ease;}' +
    '#mem-intro.visible{opacity:1;pointer-events:auto;}' +
    '#mem-intro-titulo{color:#fff;font-size:2.6rem;font-weight:900;margin-bottom:3vh;}' +
    '#mem-intro-elementos{display:flex;flex-wrap:wrap;justify-content:center;max-width:80vw;padding:0 16px;}' +
    '#mem-intro-elementos img{width:12vh;height:12vh;object-fit:contain;margin:1vh;border-radius:12px;}' +

    '#mem-victoria{position:absolute;top:0;left:0;right:0;bottom:0;z-index:50;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;transition:opacity .5s ease;}' +
    '#mem-victoria.oculto{opacity:0;}' +
    '#mem-trofeo{font-size:10rem;transition:transform .45s cubic-bezier(.175,.885,.32,1.275);transform:scale(0);}' +
    '#mem-victoria.visible #mem-trofeo{transform:scale(1);}' +
    '#mem-victoria-label{color:#fff;font-size:2.4rem;font-weight:900;margin-top:12px;}' +
    '</style>' +

    '<div id="mem-wrap">' +
      '<div id="mem-grid-wrap" class="oculto"><div id="mem-grid"></div></div>' +
      '<div id="mem-acierto"><div id="mem-acierto-box"><img id="mem-acierto-img" alt=""><p id="mem-acierto-nombre"></p></div></div>' +
      '<div id="mem-intro"><p id="mem-intro-titulo"></p><div id="mem-intro-elementos"></div></div>' +
      '<div id="mem-victoria" class="oculto"><span id="mem-trofeo">\u{1F3C6}</span><p id="mem-victoria-label">Muy bien!</p></div>' +
      '<div id="mem-modal">' +
        '<div id="mem-modal-box">' +
          '<h2>\u{1F3B4} Elige un tema</h2>' +
          '<div id="mem-idioma"></div>' +
          '<div id="mem-lista-temas" data-tv-autofocus></div>' +
          '<button id="mem-modal-cancelar" style="display:none">Cancelar</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  _q('#mem-modal-cancelar').addEventListener('click', _cerrarModal);
  _renderIdioma();

  // Un solo listener para toda la cuadrícula (delegación)
  _q('#mem-grid').addEventListener('click', e => {
    let el = e.target;
    while (el && el !== e.currentTarget && !el.classList.contains('mem-carta')) el = el.parentElement;
    if (el && el.classList.contains('mem-carta')) _voltear(+el.getAttribute('data-idx'));
  });
}

// -- Modal de temas ---

function _mostrarModalTemas() {
  const modal = _q('#mem-modal');
  if (!modal) return;
  const gw = _q('#mem-grid-wrap');
  if (gw) gw.classList.add('oculto');
  modal.classList.remove('oculto');
  const btnCancel = _q('#mem-modal-cancelar');
  if (btnCancel) btnCancel.style.display = _cartas.length > 0 ? '' : 'none';
}

function _cerrarModal() {
  const modal = _q('#mem-modal');
  if (!modal) return;
  modal.classList.add('oculto');
  if (_cartas.length > 0) {
    _later(() => { const gw = _q('#mem-grid-wrap'); if (gw) gw.classList.remove('oculto'); }, 250);
  }
}

// -- Idioma de los nombres (Español / Inglés / Ambos) ---

const OPC_IDIOMA = [
  { id: 'es',    label: '\u{1F1F2}\u{1F1FD} Español', valor: ['es-MX'] },
  { id: 'en',    label: '\u{1F1FA}\u{1F1F8} Inglés',  valor: ['en-US'] },
  { id: 'ambos', label: 'Ambos',                   valor: ['es-MX', 'en-US'] },
];

function _idiomaActual() {
  const es = _idiomasActivos.has('es-MX'), en = _idiomasActivos.has('en-US');
  return es && en ? 'ambos' : en ? 'en' : 'es';
}

function _renderIdioma() {
  const cont = _q('#mem-idioma');
  if (!cont) return;
  const enfocado = document.activeElement && cont.contains(document.activeElement)
    ? document.activeElement.getAttribute('data-id') : null;
  const actual = _idiomaActual();
  cont.innerHTML = '<span>Nombres en:</span>';
  OPC_IDIOMA.forEach(o => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mem-idioma-btn' + (o.id === actual ? ' activo' : '');
    b.setAttribute('data-id', o.id);
    b.textContent = o.label;
    b.addEventListener('click', () => {
      _idiomasActivos = new Set(o.valor);
      try { localStorage.setItem(LS_IDIOMAS, JSON.stringify(o.valor)); } catch (_) {}
      _renderIdioma();
    });
    cont.appendChild(b);
  });
  if (enfocado) {
    const el = cont.querySelector('[data-id="' + enfocado + '"]');
    if (el) el.focus();
  }
}

function _renderListaTemas() {
  const lista = _q('#mem-lista-temas');
  if (!lista) return;
  lista.innerHTML = '';
  if (!_temas.length) {
    lista.innerHTML = '<p style="color:rgba(255,255,255,.5);text-align:center;font-size:.85rem;">No se encontraron temas.</p>';
    return;
  }
  _temas.forEach(meta => {
    const btn = document.createElement('button');
    btn.className = 'mem-tema-btn';
    btn.type = 'button';

    const emoji = TEMA_EMOJIS[meta.id] || '\u{1F3B4}';
    const iconoEl = document.createElement('div');
    iconoEl.className = 'mt-emoji';
    if (meta.icono) {
      const img = document.createElement('img');
      img.decoding = 'async';
      img.src = TEMAS_IMG_BASE + meta.icono;
      img.alt = '';
      img.onerror = () => { iconoEl.textContent = emoji; };
      iconoEl.appendChild(img);
    } else {
      iconoEl.textContent = emoji;
    }

    const titulo = document.createElement('div');
    titulo.className = 'mt-titulo';
    titulo.textContent = meta.titulo;

    btn.appendChild(iconoEl);
    btn.appendChild(titulo);
    btn.addEventListener('click', () => _activarTema(meta));
    lista.appendChild(btn);
  });
}

// -- Flujo de partida ---

async function _activarTema(meta) {
  _limpiarTimers();
  _cartas = [];   // evita que _cerrarModal vuelva a mostrar la partida anterior bajo la intro
  _cerrarModal();
  try {
    const datos = await _cargarTema(meta);
    if (!_container) return;
    _temaActivo = datos;
    _itemMap = {};
    datos.items.forEach(item => { _itemMap[item.id] = item; });
    _seleccion = _barajar(datos.items).slice(0, MAX_PARES);
    _idiomasActivos = new Set(_leerIdiomas());   // se elige en la fila "Nombres en:" del modal
    _mostrarIntro();
    Telemetry.track('tema_iniciado', {
      _modulo: 'memorama',
      tema: datos.titulo || meta.id,
      silk: true,
    });
  } catch (e) {
    console.error('[Memorama-Silk]', e);
    toast('Error al cargar el tema', { emoji: '❌' });
    _mostrarModalTemas();
  }
}

function _mostrarIntro() {
  if (!_temaActivo || !_container) return;
  const intro = _q('#mem-intro');
  if (!intro) return;

  _q('#mem-intro-titulo').textContent = _temaActivo.titulo;
  const el = _q('#mem-intro-elementos');
  el.innerHTML = '';
  const urls = _seleccion.map(_imgUrl).filter(Boolean);
  const frag = document.createDocumentFragment();
  urls.forEach(url => {
    const img = document.createElement('img');
    img.decoding = 'async';
    img.src = url; img.alt = '';
    img.onerror = () => img.remove();
    frag.appendChild(img);
  });
  el.appendChild(frag);
  intro.classList.add('visible');

  // Empezar cuando hayan pasado INTRO_MS y las imágenes y audios estén listos (lo que tarde más)
  const espera = new Promise(r => { _introTimeout = setTimeout(r, INTRO_MS); });
  Promise.all([espera, _precargarPartida()]).then(() => {
    _introTimeout = null;
    if (!_container || !intro.classList.contains('visible')) return;
    intro.classList.remove('visible');
    _iniciarJuego();
  });
}

function _iniciarJuego() {
  if (!_temaActivo || !_container) return;
  _volteadas = [];
  _bloqueado = false;
  _parejas = 0;
  _intentos = 0;
  _tsInicio = Date.now();

  _cartas = _barajar(_seleccion.concat(_seleccion))
    .map((item, idx) => ({ idx, itemId: item.id, volteada: false, encontrada: false }));

  _renderGrid();

  const vict = _q('#mem-victoria');
  if (vict) { vict.classList.add('oculto'); vict.classList.remove('visible'); }

  const gridWrap = _q('#mem-grid-wrap');
  if (gridWrap) {
    gridWrap.classList.add('oculto');
    requestAnimationFrame(() => requestAnimationFrame(() => gridWrap.classList.remove('oculto')));
    // Control remoto: empezar con la primera carta enfocada
    // (setTimeout: no depende de que el navegador esté pintando cuadros)
    setTimeout(() => {
      if (!_container) return;
      gridWrap.classList.remove('oculto');
      if (window.DotirTV && _cartasEl[0]) window.DotirTV.enfocar(_cartasEl[0]);
    }, 60);
  }
}

function _renderGrid() {
  const grid = _q('#mem-grid');
  if (!grid) return;
  grid.innerHTML = '';
  grid.setAttribute('data-tema', (_temaActivo && _temaActivo.id) || '');
  _cartasEl = [];

  const frag = document.createDocumentFragment();
  _cartas.forEach((carta, i) => {
    const item = _itemMap[carta.itemId];
    const url = _imgUrl(item);
    const nombre = item ? _nombre(item, 'es-MX') : String(carta.itemId);

    const el = document.createElement('div');
    el.className = 'mem-carta';
    el.setAttribute('data-idx', i);
    el.setAttribute('tabindex', '0');   // seleccionable con el control remoto

    const dorso = document.createElement('div');
    dorso.className = 'mem-cara mem-dorso';

    const frente = document.createElement('div');
    frente.className = 'mem-cara mem-frente';
    if (url) {
      const img = document.createElement('img');
      img.decoding = 'async';
      img.src = url; img.alt = nombre;
      img.onerror = () => { img.style.opacity = '.15'; };
      frente.appendChild(img);
    }
    const label = document.createElement('span');
    label.className = 'mem-label';
    label.textContent = nombre;
    frente.appendChild(label);

    el.appendChild(dorso);
    el.appendChild(frente);
    frag.appendChild(el);
    _cartasEl.push(el);
  });
  grid.appendChild(frag);
}

// Volteo 2D: encoger a 0 en X, cambiar de cara, volver a ancho completo
function _girar(el, mostrarFrente, cb) {
  el.classList.add('girando');
  _later(() => {
    el.classList.toggle('volteada', mostrarFrente);
    el.classList.remove('girando');
    if (cb) _later(cb, GIRO_MS);
  }, GIRO_MS);
}

function _voltear(idx) {
  const carta = _cartas[idx];
  if (!carta || _bloqueado || carta.volteada || carta.encontrada) return;
  carta.volteada = true;
  _volteadas.push(idx);
  const esSegunda = _volteadas.length === 2;
  if (esSegunda) _bloqueado = true;

  _girar(_cartasEl[idx], true, esSegunda ? _evaluar : null);
}

function _evaluar() {
  const a = _volteadas[0], b = _volteadas[1];
  if (_cartas[a].itemId === _cartas[b].itemId) {
    const item = _itemMap[_cartas[a].itemId];
    const idioma = _idiomaAl();
    _reproducirNombre(item.id, idioma);
    // El par se muestra en grande en el centro mientras suena su nombre;
    // las cartas siguen bloqueadas hasta que se oculta.
    _mostrarAcierto(item, idioma);
    _later(() => {
      _ocultarAcierto();
      _cartas[a].encontrada = _cartas[b].encontrada = true;
      _cartasEl[a].classList.add('encontrada');
      _cartasEl[b].classList.add('encontrada');
      _parejas++;
      Telemetry.track('pareja_encontrada', {
        _modulo: 'memorama',
        itemId: _cartas[a].itemId,
        idioma,
        tema: (_temaActivo && (_temaActivo.titulo || _temaActivo.id)) || '',
      });
      _volteadas = []; _bloqueado = false;
      if (_parejas === _seleccion.length) _later(_victoria, 400);
    }, 1600);
  } else {
    _intentos++;
    _later(() => {
      _cartas[a].volteada = _cartas[b].volteada = false;
      _girar(_cartasEl[a], false);
      _girar(_cartasEl[b], false, () => { _volteadas = []; _bloqueado = false; });
    }, 800);
  }
}

function _mostrarAcierto(item, idioma) {
  const cap = _q('#mem-acierto');
  if (!cap) return;
  const img = _q('#mem-acierto-img');
  const url = _imgUrl(item);
  if (url) { img.src = url; img.style.display = ''; } else { img.style.display = 'none'; }
  _q('#mem-acierto-nombre').textContent = _nombre(item, idioma);
  cap.classList.add('visible');
}

function _ocultarAcierto() {
  const cap = _q('#mem-acierto');
  if (cap) cap.classList.remove('visible');
}

function _victoria() {
  if (!_container) return;
  Telemetry.track('partida_completada', {
    _modulo: 'memorama',
    tema: (_temaActivo && (_temaActivo.titulo || _temaActivo.id)) || '',
    duracion_seg: Math.round((Date.now() - _tsInicio) / 1000),
    intentos: _intentos,
    silk: true,
  });
  lanzarConfeti({ container: _q('#mem-wrap'), count: 30 });

  const vict = _q('#mem-victoria');
  if (vict) {
    vict.classList.remove('oculto');
    setTimeout(() => vict.classList.add('visible'), 20);
  }
  _later(() => {
    if (vict) vict.classList.add('oculto');
    _later(() => {
      if (vict) vict.classList.remove('visible');
      _cartas = [];
      _mostrarModalTemas();
    }, 500);
  }, 3000);
}
