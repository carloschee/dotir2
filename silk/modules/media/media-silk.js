/* Dotir 2 - silk/modules/media/media-silk.js
   Multimedia para la versión Silk / Fire TV: interfaz mínima pensada para el control.

   Pantalla:
   · Arriba, el "escenario": carátula grande + título (o el video, si es video).
     Detrás de la carátula, unas barras que siguen la música (sin modos que elegir).
   · Abajo, un cintillo de mosaicos grandes. Es lo único enfocable.

   Control:
   · ◀ ▶ recorren el cintillo, OK reproduce.
   · OK sobre lo que ya está sonando = pausa / reanuda (igual que ⏯ del control).

   Rendimiento (Silk):
   · Sin backdrop-filter, sin roundRect ni shadowBlur.
   · Visualizador a ~30 fps, gradiente precalculado, y detenido si no hay audio.
   · Miniaturas con loading="lazy" y decoding="async".
*/

// silk/modules/media/ -> raíz de la app
import AudioManager, { VideoManager } from '../../../core/audio.js';
import { Telemetry } from '../../../core/telemetry.js';
import { toast } from '../../../core/ui.js';

// Las URLs ./data y ./assets se resuelven contra <base href="../"> de silk/index.html.
const DATA_URL   = './data/media.json';
const AUDIO_BASE = './assets/audio/';
const VIDEO_BASE = './assets/videos/';
const IMG_AUDIO  = './assets/audio/img/';
const IMG_VIDEO  = './assets/videos/img/';

const FRAME_MS = 1000 / 30;
const N_BARRAS = 28;
const TXT_VACIO = 'Elige una canción o un video';

let _container = null;
let _items     = [];
let _rafId     = null;
let _ultimoCuadro = 0;
let _cbPlay    = null;
let _cbStop    = null;
let _visible   = false;   // el módulo puede seguir vivo (pausado) sin estar en pantalla

let _canvas = null, _ctx = null;
let _freqArr = null;
let _grad = null, _gradH = 0;

// Respaldo del visualizador: si no hay analizador (visualizador apagado desde silk/diagnostico.html)
// o el analizador solo entrega ceros mientras el audio avanza, se dibujan barras
// simuladas. El sonido no depende de esto.
let _simulado = false;
let _msCeros = 0, _tAudioPrevio = -1;
let _avisoSuspendido = false;

const _q = sel => _container && _container.querySelector(sel);

function _fetchTimeout(url, ms) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  return fetch(url, ctrl ? { signal: ctrl.signal } : {})
    .then(r => { if (t) clearTimeout(t); return r; },
          e => { if (t) clearTimeout(t); throw e; });
}

// Audio con fuente cargada y detenido a medias = pausa (no "stop")
function _audioEnPausa() {
  const a = AudioManager.audio;
  return !!(a && a.getAttribute('src') && a.paused && a.currentTime > 0 && !a.ended);
}

function _videoCargado() {
  const v = VideoManager.video;
  return !!(v && v.getAttribute('src'));
}

// -- Ciclo de vida ---

export async function init(container) {
  _container = container;
  _visible = true;
  const lista = await _cargarItems();
  if (!_container) return;
  _items = lista;
  if (!AudioManager.canciones.length) {
    AudioManager.setCanciones(_items.filter(i => i.tipo === 'audio'));
  }
  _renderShell();
  _renderCintillo();

  _cbPlay = idx => {
    if (!_container) return;
    _marcarCintillo(idx);
    if (_visible) _iniciarAnimacion();
    _vigilarContexto();
  };
  _cbStop = () => {
    if (!_container) return;
    _detenerAnimacion();
    // Al cambiar de canción a video, AudioManager.stop() avisa al momento y el evento
    // 'pause' del <audio> vuelve a avisar DESPUÉS de montar el video. Si aquí se limpiara
    // el escenario, se taparía el video con "Elige una canción…" y se desmarcaría el mosaico.
    if (_videoCargado()) return;
    if (_audioEnPausa()) { _marcarCintillo(AudioManager.idx, true); return; }
    _limpiarEscenario();
    _marcarCintillo(-1);
  };
  AudioManager.onPlay(_cbPlay);
  AudioManager.onStop(_cbStop);
  // Video que no carga (formato, red, caché): avisar en vez de dejar el escenario en negro
  VideoManager.init();
  const v = VideoManager.video;
  if (v && !v._dotirAvisoError) {
    v._dotirAvisoError = true;
    v.addEventListener('error', () => {
      if (!v.getAttribute('src')) return;   // el error de quitar la fuente al detener no cuenta
      console.warn('[Media-Silk] video no reproducible:', v.error && v.error.code, v.currentSrc);
      toast('No se pudo reproducir este video', { duracion: 4000 });
    });
  }
  VideoManager.onEnded(idx => {
    for (let i = idx + 1; i < _items.length; i++) {
      if (_items[i].tipo === 'video') { _reproducir(i); return; }
    }
  });
}

export function destroy() {
  _visible = false;
  _fondoParaVideo(false);
  _detenerAnimacion();
  if (_cbPlay) { AudioManager.offPlay(_cbPlay); _cbPlay = null; }
  if (_cbStop) { AudioManager.offStop(_cbStop); _cbStop = null; }
  VideoManager.ocultar();
  _canvas = _ctx = null; _grad = null;
  _container = null;
}

export function onEnter() {
  _visible = true;
  if (AudioManager.playing) _iniciarAnimacion();
  _remontarVideo();
}

export function onLeave() {
  _visible = false;
  _fondoParaVideo(false);
  _detenerAnimacion();
  VideoManager.ocultar();
}

export function pause() {
  _visible = false;
  _fondoParaVideo(false);
  _detenerAnimacion();
  VideoManager.ocultar();
  const acc = document.getElementById('modulo-acciones');
  if (acc) acc.innerHTML = '';
}

export async function resume(container) {
  _container = container;
  _visible = true;
  _renderCintillo();
  _remontarVideo();
  const idx = AudioManager.playing || _audioEnPausa() ? AudioManager.idx : (_videoCargado() ? VideoManager.idx : -1);
  if (idx >= 0 && _items[idx]) _actualizarInfo(_items[idx]);
  if (AudioManager.playing) _iniciarAnimacion();
}

function _remontarVideo() {
  const esc = _q('#med-escenario');
  if (esc && _videoCargado()) {
    VideoManager.montarEn(esc);
    VideoManager.mostrar();
    esc.classList.add('con-video');
    _fondoParaVideo(true);
  }
}

// -- Datos ---

async function _cargarItems() {
  try {
    const r = await _fetchTimeout(DATA_URL, 8000);
    if (!r.ok) throw new Error('media.json ' + r.status);
    return await r.json();
  } catch (e) {
    console.error('[Media-Silk]', e);
    return [];
  }
}

// -- Pantalla ---

function _renderShell() {
  _container.innerHTML =
    '<style>' +
    /* Dos columnas: lista vertical a la izquierda (≈ 30 %), escenario grande a la derecha */
    '#med-wrap{display:flex;flex:1;min-height:0;overflow:hidden;padding:2vh 2vw;}' +
    '#med-col{width:30%;min-width:220px;max-width:360px;flex-shrink:0;display:flex;flex-direction:column;margin-right:2vw;}' +
    /* ▲ ▼: con el cursor de Silk no hay rueda para desplazar la lista */
    '.med-pag{flex-shrink:0;height:7vh;min-height:36px;border:none;border-radius:14px;background:rgba(255,255,255,0.12);color:#fff;font-family:inherit;font-size:1.4rem;font-weight:900;cursor:pointer;}' +
    '.med-pag:disabled{opacity:.25;}' +
    '#med-pag-arriba{margin-bottom:1.2vh;}' +
    '#med-pag-abajo{margin-top:1.2vh;}' +
    '#med-cintillo{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:6px;scrollbar-width:none;}' +
    '#med-cintillo::-webkit-scrollbar{display:none;}' +
    '.med-tile{width:100%;display:flex;align-items:center;margin-bottom:1.2vh;border:none;border-radius:16px;padding:1vh;background:rgba(255,255,255,0.08);cursor:pointer;font-family:inherit;text-align:left;}' +
    '.med-tile.activo{background:rgba(124,58,237,0.60);}' +
    '.med-tile.activo-video{background:rgba(239,68,68,0.55);}' +
    '.med-thumb{position:relative;width:16vh;height:9vh;min-width:96px;min-height:54px;flex-shrink:0;border-radius:10px;overflow:hidden;background:rgba(255,255,255,0.08);margin-right:1.2vw;}' +
    '.med-thumb img{width:100%;height:100%;object-fit:cover;display:block;}' +
    '.med-badge{position:absolute;top:4px;right:4px;font-size:.85rem;background:rgba(0,0,0,0.7);border-radius:6px;padding:1px 6px;color:#fff;font-weight:900;}' +
    '.med-tile-titulo{flex:1;min-width:0;color:#fff;font-size:1rem;font-weight:900;line-height:1.15;max-height:3.45em;overflow:hidden;}' +
    /* Escenario: todo el resto de la pantalla; el video ocupa el máximo con object-fit:contain */
    '#med-escenario{flex:1;min-width:0;align-self:stretch;position:relative;border-radius:20px;overflow:hidden;background:#000;}' +
    '#med-canvas{position:absolute;left:0;top:0;width:100%;height:100%;opacity:.55;}' +
    '#med-escenario video{z-index:2;}' +
    /* Con video, sin esquinas redondeadas: el WebView del Fire TV solo muestra el video en su
       capa de hardware si nada lo recorta con forma; recortado se dibuja negro. */
    '#med-escenario.con-video{border-radius:0;}' +
    /* App del Fire TV: el video va en una capa DETRÁS de la página; mientras se ve un video,
       la página no pinta fondo para no taparlo (ver _fondoParaVideo). */
    'html.dotir-video,html.dotir-video body,html.dotir-video #app{background:transparent !important;}' +
    'html.dotir-video #app-aurora{display:none !important;}' +
    '#med-info{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 3vw;pointer-events:none;text-align:center;}' +
    '#med-portada{width:34vh;height:34vh;border-radius:20px;object-fit:cover;background:rgba(255,255,255,0.08);margin-bottom:3vh;display:none;}' +
    '#med-titulo{color:#fff;font-size:2rem;font-weight:900;line-height:1.15;}' +
    '#med-subtitulo{color:rgba(255,255,255,0.65);font-size:1.2rem;font-weight:800;margin-top:8px;}' +
    '#med-estado{display:inline-block;margin-top:14px;padding:6px 14px;border-radius:12px;background:rgba(255,214,10,0.18);color:#FFD60A;font-size:1rem;font-weight:900;}' +
    '#med-estado:empty{display:none;}' +
    '</style>' +
    '<div id="med-wrap">' +
      '<div id="med-col">' +
        '<button class="med-pag" id="med-pag-arriba" type="button" tabindex="-1" aria-label="Subir la lista">▲</button>' +
        '<div id="med-cintillo" data-tv-autofocus></div>' +
        '<button class="med-pag" id="med-pag-abajo" type="button" tabindex="-1" aria-label="Bajar la lista">▼</button>' +
      '</div>' +
      '<div id="med-escenario">' +
        '<canvas id="med-canvas"></canvas>' +
        '<div id="med-info">' +
          '<img id="med-portada" alt="">' +
          '<div id="med-titulo">' + TXT_VACIO + '</div>' +
          '<div id="med-subtitulo"></div>' +
          '<div id="med-estado"></div>' +
        '</div>' +
      '</div>' +
    '</div>';

  _canvas = _q('#med-canvas');
  _ctx = _canvas.getContext('2d');

  // ▲ ▼ desplazan la lista una "página" (para el cursor de Silk, que no tiene rueda).
  // tabindex=-1: con el D-pad no hace falta pasar por ellos (la lista se desplaza sola al mover el foco).
  const lista = _q('#med-cintillo');
  const paginar = dir => {
    const d = dir * Math.max(60, lista.clientHeight * 0.8);
    try { lista.scrollBy({ top: d, behavior: 'smooth' }); } catch (_) { lista.scrollTop += d; }
  };
  _q('#med-pag-arriba').addEventListener('click', () => paginar(-1));
  _q('#med-pag-abajo').addEventListener('click', () => paginar(1));
  lista.addEventListener('scroll', _pintarPaginas, { passive: true });
}

function _pintarPaginas() {
  const l = _q('#med-cintillo'), a = _q('#med-pag-arriba'), b = _q('#med-pag-abajo');
  if (!l || !a || !b) return;
  a.disabled = l.scrollTop <= 2;
  b.disabled = l.scrollTop + l.clientHeight >= l.scrollHeight - 2;
}

function _renderCintillo() {
  const wrap = _q('#med-cintillo');
  if (!wrap) return;
  wrap.innerHTML = '';
  const frag = document.createDocumentFragment();
  _items.forEach((item, i) => {
    const esAudio = item.tipo === 'audio';
    const tile = document.createElement('button');
    tile.className = 'med-tile';
    tile.type = 'button';
    const thumb = document.createElement('div');
    thumb.className = 'med-thumb';
    const img = document.createElement('img');
    img.setAttribute('loading', 'lazy');
    img.decoding = 'async';
    img.src = (esAudio ? IMG_AUDIO : IMG_VIDEO) + item.archivo + '.jpg';
    img.alt = '';
    img.onerror = () => { img.style.opacity = '0.15'; };
    const badge = document.createElement('span');
    badge.className = 'med-badge';
    badge.textContent = esAudio ? '♫' : '▶';
    thumb.appendChild(img);
    thumb.appendChild(badge);
    const titulo = document.createElement('span');
    titulo.className = 'med-tile-titulo';
    titulo.textContent = item.titulo;
    tile.appendChild(thumb);
    tile.appendChild(titulo);
    tile.addEventListener('click', () => _reproducir(i));
    frag.appendChild(tile);
  });
  wrap.appendChild(frag);
  if (AudioManager.playing || _audioEnPausa()) _marcarCintillo(AudioManager.idx, _audioEnPausa());
  else if (_videoCargado()) _marcarCintillo(VideoManager.idx);
  setTimeout(_pintarPaginas, 50);
}

function _marcarCintillo(idx, pausado) {
  if (!_container) return;
  const tiles = _container.querySelectorAll('.med-tile');
  for (let i = 0; i < tiles.length; i++) {
    tiles[i].classList.remove('activo', 'activo-video');
    if (i === idx) tiles[i].classList.add(_items[i] && _items[i].tipo === 'video' ? 'activo-video' : 'activo');
  }
  const estado = _q('#med-estado');
  if (estado) estado.textContent = idx >= 0 && pausado ? '⏸ En pausa · elígelo otra vez para seguir' : '';
}

// -- Reproducción ---

function _alternarPausa(m) {
  if (m.paused) { const p = m.play(); if (p && p.catch) p.catch(() => {}); }
  else m.pause();
}

function _reproducir(idx) {
  const item = _items[idx];
  if (!item) return;

  // OK sobre lo que ya está cargado: pausa / reanuda
  if (item.tipo === 'audio' && AudioManager.idx === idx && AudioManager.audio && AudioManager.audio.getAttribute('src') &&
      (AudioManager.playing || _audioEnPausa())) {
    _alternarPausa(AudioManager.audio);
    return;
  }
  if (item.tipo === 'video' && VideoManager.idx === idx && _videoCargado()) {
    const v = VideoManager.video;
    _alternarPausa(v);
    _marcarCintillo(idx, v.paused);
    return;
  }

  if (item.tipo === 'audio') {
    if (_videoCargado()) VideoManager.stop();
    _modoAudio(true);
    AudioManager.play(idx, AUDIO_BASE + item.archivo + '.mp3');
  } else {
    if (AudioManager.playing || _audioEnPausa()) AudioManager.stop();
    _modoAudio(false);
    const esc = _q('#med-escenario');
    if (esc) {
      VideoManager.montarEn(esc);
      VideoManager.play(idx, VIDEO_BASE + item.archivo + '.mp4');
      VideoManager.mostrar();
    }
  }
  _actualizarInfo(item);
  _marcarCintillo(idx);
  Telemetry.track('media_reproducido', {
    _modulo: 'multimedia', titulo: item.titulo, tipo: item.tipo, archivo: item.archivo, silk: true,
  });
}

function _modoAudio(esAudio) {
  const d = esAudio ? '' : 'none';
  const c = _q('#med-canvas'), i = _q('#med-info'), esc = _q('#med-escenario');
  if (esc) esc.classList.toggle('con-video', !esAudio);
  _fondoParaVideo(!esAudio && _visible);
  if (c) c.style.display = d;
  if (i) i.style.display = esAudio ? 'flex' : 'none';
  if (!esAudio) _detenerAnimacion();
}

// Solo en la app Android (WebView de Amazon, UA "DotirTV/"): ahí el <video> se dibuja en una
// capa de hardware detrás de la ventana y cualquier fondo de la página lo tapa (se ve negro).
// En Silk no hace falta y un fondo transparente dejaría ver el blanco del navegador.
const _ES_APP_TV = /DotirTV\//.test(navigator.userAgent);
function _fondoParaVideo(on) {
  if (_ES_APP_TV) document.documentElement.classList.toggle('dotir-video', !!on);
}

function _actualizarInfo(item) {
  const titulo = _q('#med-titulo'), sub = _q('#med-subtitulo'), port = _q('#med-portada');
  if (titulo) titulo.textContent = item.titulo;
  if (sub) sub.textContent = item.artista || '';
  if (port) {
    port.src = (item.tipo === 'audio' ? IMG_AUDIO : IMG_VIDEO) + item.archivo + '.jpg';
    port.style.display = 'block';
  }
  _modoAudio(item.tipo === 'audio');
}

function _limpiarEscenario() {
  const titulo = _q('#med-titulo'), sub = _q('#med-subtitulo'), port = _q('#med-portada');
  if (titulo) titulo.textContent = TXT_VACIO;
  if (sub) sub.textContent = '';
  if (port) { port.removeAttribute('src'); port.style.display = 'none'; }
  if (_ctx && _canvas) _ctx.clearRect(0, 0, _canvas.width, _canvas.height);
  _modoAudio(true);
}

// -- Barras de fondo ---

function _iniciarAnimacion() {
  if (_rafId || !_canvas) return;
  const an = AudioManager.analyser;
  const len = an ? an.frequencyBinCount : 128;
  if (!_freqArr || _freqArr.length !== len) _freqArr = new Uint8Array(len);
  _ultimoCuadro = 0;

  const draw = ts => {
    _rafId = requestAnimationFrame(draw);
    if (!_container || !_canvas) { _detenerAnimacion(); return; }
    const dt = _ultimoCuadro ? ts - _ultimoCuadro : 0;
    if (dt && dt < FRAME_MS) return;
    _ultimoCuadro = ts;
    const W = _canvas.clientWidth, H = _canvas.clientHeight;
    if (!W || !H) return;
    if (_canvas.width !== W || _canvas.height !== H) { _canvas.width = W; _canvas.height = H; _grad = null; }
    const an = AudioManager.analyser;
    if (an && !_simulado) {
      an.getByteFrequencyData(_freqArr);
      _revisarCeros(dt);
    }
    if (!an || _simulado) _barrasSimuladas(ts);
    _barras(W, H);
  };
  _rafId = requestAnimationFrame(draw);
}

// Analizador "mudo": todo en cero durante 3 s mientras el audio sí avanza
function _revisarCeros(dt) {
  const a = AudioManager.audio;
  if (!a || a.paused) { _msCeros = 0; _tAudioPrevio = -1; return; }
  let max = 0;
  for (let i = 0; i < _freqArr.length; i++) if (_freqArr[i] > max) { max = _freqArr[i]; break; }
  const avanza = _tAudioPrevio >= 0 && a.currentTime > _tAudioPrevio;
  _tAudioPrevio = a.currentTime;
  if (max === 0 && avanza) {
    _msCeros += dt;
    if (_msCeros > 3000) {
      _simulado = true;
      console.warn('[Media-Silk] analizador sin datos: se usan barras simuladas');
    }
  } else if (max > 0) {
    _msCeros = 0;
  }
}

function _barrasSimuladas(ts) {
  const a = AudioManager.audio;
  const quieto = !a || a.paused;
  const n = _freqArr.length, t = ts * 0.004;
  for (let i = 0; i < n; i++) {
    const v = quieto ? 20
      : 110 + 70 * Math.sin(t + i * 0.35) * Math.sin(t * 0.37 + i * 0.11) + 40 * Math.sin(t * 2.3 + i);
    _freqArr[i] = Math.max(0, Math.min(255, v * (1 - i / (n * 1.1))));
  }
}

// AudioContext que no arranca (suspendido) → intentar reanudar y, si sigue así, avisar
function _vigilarContexto() {
  const an = AudioManager.analyser;
  if (!an || !an.context || _avisoSuspendido) return;
  setTimeout(() => {
    const ctx = an.context;
    if (!AudioManager.playing || ctx.state === 'running') return;
    const p = ctx.resume && ctx.resume();
    setTimeout(() => {
      if (ctx.state === 'running' || _avisoSuspendido) return;
      _avisoSuspendido = true;
      toast('Si no se oye la música, abre silk/diagnostico.html y responde "No se oye"', { duracion: 6000 });
    }, 700);
    if (p && p.catch) p.catch(() => {});
  }, 1500);
}

function _detenerAnimacion() {
  if (_rafId) { cancelAnimationFrame(_rafId); _rafId = null; }
}

function _barras(W, H) {
  const ctx = _ctx;
  if (!_grad || _gradH !== H) {
    _grad = ctx.createLinearGradient(0, 0, 0, H);
    _grad.addColorStop(0, '#FF3DED');
    _grad.addColorStop(0.5, '#A855F7');
    _grad.addColorStop(1, '#00E5FF');
    _gradH = H;
  }
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = _grad;
  const usable = Math.floor(_freqArr.length * 0.7);
  const paso = W / N_BARRAS, barW = Math.max(2, Math.floor(paso * 0.7));
  for (let i = 0; i < N_BARRAS; i++) {
    const a = Math.floor((i / N_BARRAS) * usable), b = Math.max(a + 1, Math.floor(((i + 1) / N_BARRAS) * usable));
    let s = 0;
    for (let k = a; k < b; k++) s += _freqArr[k];
    const v = s / (b - a) / 255;
    const h = Math.max(4, Math.round(v * H * 0.9));
    ctx.fillRect(Math.round(i * paso + (paso - barW) / 2), H - h, barW, h);
  }
}
