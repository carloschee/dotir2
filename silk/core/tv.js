/* Dotir 2 - silk/core/tv.js
   Navegación con el control remoto de Fire TV (D-pad) para la versión Silk.

   · Flechas: mueve el foco al elemento más cercano en esa dirección
     (navegación espacial), dentro del modal abierto si hay uno.
   · OK / Enter: activa el elemento. En elementos que no son <button>
     (p. ej. las cartas) simula el toque; mantener OK presionado ≈ mantener
     el dedo (pulsación larga).
   · Atrás: cierra el modal abierto, o regresa al menú. En el menú no sale
     (Silk no se cierra de forma fiable): muestra cfg.mensajeMenu.
   · Play/Pausa, Adelantar, Retroceder: se delegan al shell (onMedia).
   · Menú (≡): pulsación larga sobre el elemento enfocado.

   API (también en window.DotirTV):
     TV.init({ onBack, onKey, onMedia, modales, clicables, mensajeMenu })
     TV.enfocar(el)
     TV.enfocarEn(contenedor)   // primer elemento útil dentro de un contenedor
     TV.validar()               // re-ubica el foco si el elemento actual desapareció
*/

const ENFOCABLES =
  'button:not([disabled]),a[href],input:not([type="hidden"]):not([disabled]),' +
  'select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

const DIRS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Up: 'up', Down: 'down', Left: 'left', Right: 'right',
};
const DIRS_CODE = { 38: 'up', 40: 'down', 37: 'left', 39: 'right' };

const ES_OK = e => e.key === 'Enter' || e.keyCode === 13 || e.keyCode === 23;
const ES_ATRAS = e =>
  e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack' ||
  e.keyCode === 27 || e.keyCode === 4 || e.keyCode === 166 ||
  ((e.key === 'Backspace' || e.keyCode === 8) && !_esCampoTexto(document.activeElement));
// 82 = KEYCODE_MENU de Android, pero también es la tecla "R": se excluye si e.key es una letra
const ES_MENU = e => e.key === 'ContextMenu' || e.key === 'Menu' || e.keyCode === 93 ||
  (e.keyCode === 82 && (!e.key || e.key.length !== 1));

function _media(e) {
  const k = e.key, c = e.keyCode;
  if (k === 'MediaPlayPause' || c === 179 || k === 'MediaPlay' || c === 415 || k === 'MediaPause' || c === 19) return 'playpause';
  if (k === 'MediaFastForward' || c === 228 || c === 417 || k === 'MediaTrackNext' || c === 176) return 'adelante';
  if (k === 'MediaRewind' || c === 227 || c === 412 || k === 'MediaTrackPrevious' || c === 177) return 'atras';
  return null;
}

const HOLD_MS = 450;   // más que esto con OK presionado = pulsación larga (no se hace clic)

let _cfg = {
  onBack: null, onKey: null, onMedia: null, modales: [], clicables: [],
  mensajeMenu: 'Para salir usa el botón Inicio del control',
};
let _ultimoRect = null;
let _okEl = null, _okT0 = 0;
let _ultimoAtras = 0;
let _avisoMenu = 0;
let _validarPend = false;

function _esCampoTexto(el) {
  if (!el) return false;
  const t = el.tagName;
  if (t === 'TEXTAREA') return true;
  if (t !== 'INPUT') return false;
  return ['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file'].indexOf(el.type) === -1;
}
function _esNativoActivable(el) {
  const t = el.tagName;
  return t === 'BUTTON' || t === 'A' || t === 'SELECT' ||
    (t === 'INPUT' && ['button', 'submit', 'reset', 'checkbox', 'radio'].indexOf(el.type) !== -1);
}

// -- Visibilidad --------------------------------------------------------

function _visible(el) {
  if (!el || !el.isConnected || el.disabled) return false;
  // tabindex="-1" = solo para cursor/toque (p. ej. los ▲ ▼ de la lista de Multimedia)
  if (el.getAttribute('tabindex') === '-1') return false;
  // offsetWidth ignora transformaciones (una carta girando con scaleX(0) sigue "visible")
  if (!(el.offsetWidth > 0 || el.offsetHeight > 0)) return false;
  // No se mira la opacidad: la animación de entrada de los módulos arranca en
  // opacity:0 y descartaría todo. Lo que los módulos ocultan "de verdad" usa
  // display, visibility o pointer-events:none (que se hereda).
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.pointerEvents !== 'none';
}

function _contenedorVisible(el) {
  if (!el || !(el.offsetWidth > 0 || el.offsetHeight > 0)) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.pointerEvents !== 'none';
}

function _modalActivo() {
  for (const m of _cfg.modales) {
    const el = document.querySelector(m.sel);
    if (el && _contenedorVisible(el)) return { m, el };
  }
  return null;
}

function _ambito() {
  const ma = _modalActivo();
  return ma ? ma.el : document.body;
}

function _candidatos(ambito) {
  const lista = (ambito || _ambito()).querySelectorAll(ENFOCABLES);
  const out = [];
  for (let i = 0; i < lista.length; i++) if (_visible(lista[i])) out.push(lista[i]);
  return out;
}

// -- Marcado automático de elementos clicables que no son botones --------

function _marcarClicables(raiz) {
  if (!_cfg.clicables.length) return;
  const sel = _cfg.clicables.join(',');
  const els = (raiz || document).querySelectorAll(sel);
  for (let i = 0; i < els.length; i++) {
    if (!els[i].hasAttribute('tabindex')) els[i].setAttribute('tabindex', '0');
  }
}

// -- Foco -----------------------------------------------------------------

function enfocar(el) {
  if (!el) return false;
  try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); }
  if (document.activeElement !== el) return false;
  try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); }
  catch (_) { try { el.scrollIntoView(false); } catch (__) {} }
  _ultimoRect = el.getBoundingClientRect();
  return true;
}

function _ordenLectura(a, b) {
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
  if (Math.abs(ra.top - rb.top) > 8) return ra.top - rb.top;
  return ra.left - rb.left;
}

function _preferido(cands, dentro) {
  if (!cands.length) return null;
  const en = dentro ? cands.filter(c => dentro.contains(c)) : cands;
  const base = en.length ? en : cands;
  // 1) [data-tv-autofocus] (o un hijo enfocable de él)
  for (const c of base) if (c.hasAttribute('data-tv-autofocus') || c.closest('[data-tv-autofocus]')) {
    const zona = c.closest('[data-tv-autofocus]');
    const act = base.filter(x => zona.contains(x) && x.matches('.activo,.activa,.activo-video'));
    return act[0] || base.filter(x => zona.contains(x)).sort(_ordenLectura)[0];
  }
  // 2) un elemento marcado como activo
  const act = base.filter(c => c.matches('.activo,.activa,.activo-video'));
  if (act.length) return act[0];
  // 3) el primero en orden de lectura, evitando la barra superior si hay algo más
  const sinHeader = base.filter(c => !c.closest('#app-header'));
  return (sinHeader.length ? sinHeader : base).slice().sort(_ordenLectura)[0];
}

// Si el módulo aún no pintó su contenido (datos que cargan después), el foco cae
// en la barra superior; se recuerda el contenedor para mover el foco ahí en cuanto
// aparezca algo, siempre que el usuario no haya movido el foco mientras tanto.
let _pendiente = null;   // { cont, hasta, fallback }

function enfocarEn(contenedor) {
  _marcarClicables(contenedor || document);
  const ma = _modalActivo();
  const cands = _candidatos(ma ? ma.el : document.body);
  const el = _preferido(cands, ma ? ma.el : contenedor);
  const ok = enfocar(el);
  _pendiente = (contenedor && !ma && (!el || !contenedor.contains(el)))
    ? { cont: contenedor, hasta: Date.now() + 5000, fallback: document.activeElement }
    : null;
  return ok;
}

function _resolverPendiente() {
  const p = _pendiente;
  if (!p) return false;
  const act = document.activeElement;
  if (Date.now() > p.hasta || (act !== p.fallback && act !== document.body) || _modalActivo()) {
    _pendiente = null;
    return false;
  }
  const c = _candidatos(document.body).filter(x => p.cont.contains(x));
  if (!c.length) return false;
  _pendiente = null;
  return enfocar(_preferido(c, p.cont));
}

function _masCercano(desde, cands) {
  if (!desde) return null;
  const cx = desde.left + desde.width / 2, cy = desde.top + desde.height / 2;
  let mejor = null, d0 = Infinity;
  cands.forEach(c => {
    const r = c.getBoundingClientRect();
    const d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy);
    if (d < d0) { d0 = d; mejor = c; }
  });
  return mejor;
}

function validar() {
  if (_validarPend) return;
  _validarPend = true;
  // setTimeout y no requestAnimationFrame: rAF no corre en pestañas en segundo
  // plano ni de forma fiable en algunos Silk, y aquí no se pinta nada.
  setTimeout(() => {
    _validarPend = false;
    _marcarClicables(document);
    if (_resolverPendiente()) return;
    const act = document.activeElement;
    const ambito = _ambito();
    if (act && act !== document.body && ambito.contains(act) && _visible(act)) {
      _ultimoRect = act.getBoundingClientRect();
      return;
    }
    // El foco quedó en un elemento oculto/eliminado o fuera del modal: re-ubicar
    const cands = _candidatos(ambito);
    if (!cands.length) return;
    // Preferir la misma zona del elemento perdido (p. ej. la cuadrícula de cartas)
    // antes que algo más cercano en línea recta pero de otra zona (la barra superior)
    let zonaCands = cands;
    if (act && act !== document.body && act.isConnected && ambito === document.body) {
      for (let z = act.parentElement; z && z !== document.body; z = z.parentElement) {
        const dentro = cands.filter(c => z.contains(c));
        if (dentro.length) { zonaCands = dentro; break; }
      }
    }
    const cerca = ambito === document.body ? _masCercano(_ultimoRect, zonaCands) : null;
    enfocar(cerca || _preferido(cands, ambito === document.body ? null : ambito));
  }, 30);
}

// -- Navegación espacial --------------------------------------------------

function _mover(dir) {
  const act = document.activeElement;
  const cands = _candidatos();
  if (!cands.length) return;
  if (!act || act === document.body || cands.indexOf(act) === -1) {
    enfocar(_masCercano(_ultimoRect, cands) || _preferido(cands));
    return;
  }
  const a = act.getBoundingClientRect();
  const acx = a.left + a.width / 2, acy = a.top + a.height / 2;
  let mejor = null, s0 = Infinity;

  for (const c of cands) {
    if (c === act || act.contains(c)) continue;
    const b = c.getBoundingClientRect();
    const bcx = b.left + b.width / 2, bcy = b.top + b.height / 2;
    let principal, solapa, lateral;
    if (dir === 'right' || dir === 'left') {
      if (dir === 'right' ? bcx <= acx + 1 : bcx >= acx - 1) continue;
      principal = dir === 'right' ? Math.max(0, b.left - a.right) : Math.max(0, a.left - b.right);
      solapa = b.top < a.bottom - 2 && b.bottom > a.top + 2;
      lateral = Math.abs(bcy - acy);
    } else {
      if (dir === 'down' ? bcy <= acy + 1 : bcy >= acy - 1) continue;
      principal = dir === 'down' ? Math.max(0, b.top - a.bottom) : Math.max(0, a.top - b.bottom);
      solapa = b.left < a.right - 2 && b.right > a.left + 2;
      lateral = Math.abs(bcx - acx);
    }
    // Preferir lo que está "en línea"; diagonal solo si no hay nada alineado
    const s = solapa ? principal + lateral * 0.3 : 100000 + principal + lateral * 2;
    if (s < s0) { s0 = s; mejor = c; }
  }
  if (mejor) enfocar(mejor);
}

// -- Atrás ----------------------------------------------------------------

function _atras() {
  const ahora = Date.now();
  // Algunos controles generan tecla + popstate para la misma pulsación
  if (ahora - _ultimoAtras < 150) return true;
  _ultimoAtras = ahora;

  const ma = _modalActivo();
  if (ma) {
    try { ma.m.cerrar(ma.el); } catch (e) { console.warn('[TV] cerrar modal', e); }
    validar();
    return true;
  }
  if (_cfg.onBack && _cfg.onBack()) { validar(); return true; }

  // En el menú principal Atrás NO intenta salir: history.go/window.close no cierran
  // Silk de forma fiable en Fire TV. El botón Inicio del control ya sale.
  if (ahora - _avisoMenu > 2500 && _cfg.mensajeMenu && window.DotirApp && window.DotirApp.toast) {
    _avisoMenu = ahora;
    window.DotirApp.toast(_cfg.mensajeMenu, { duracion: 2500 });
  }
  return true;
}

// Si el botón Atrás físico llega como navegación del historial (popstate) y no como
// tecla, se intercepta y se vuelve a armar siempre: Dótir nunca sale con Atrás.
function _instalarTrampaHistorial() {
  try {
    history.replaceState({ dotirBase: 1 }, '');
    history.pushState({ dotirTrap: 1 }, '');
  } catch (_) { return; }
  window.addEventListener('popstate', () => {
    _atras();
    try { history.pushState({ dotirTrap: 1 }, ''); } catch (_) {}
  });
}

// -- Teclado --------------------------------------------------------------

function _simularPuntero(el, tipo) {
  try {
    const r = el.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerType: 'touch', isPrimary: true };
    el.dispatchEvent(typeof PointerEvent === 'function' ? new PointerEvent(tipo, opts) : new MouseEvent(tipo.replace('pointer', 'mouse'), opts));
  } catch (_) {}
}

function _onKeyDown(e) {
  const act = document.activeElement;

  if (_cfg.onKey && _cfg.onKey(e, act) === true) { e.preventDefault(); return; }

  const m = _media(e);
  if (m) { e.preventDefault(); if (_cfg.onMedia) _cfg.onMedia(m); return; }

  if (ES_ATRAS(e)) {
    e.preventDefault();
    _atras(false);
    return;
  }

  const dir = DIRS[e.key] || DIRS_CODE[e.keyCode];
  if (dir) {
    // En campos de texto, izquierda/derecha mueven el cursor del texto
    if (_esCampoTexto(act) && (dir === 'left' || dir === 'right') && act.value) return;
    e.preventDefault();
    _mover(dir);
    return;
  }

  if (ES_MENU(e) && act && act !== document.body) {
    // Pulsación larga sobre el elemento enfocado (genérico; hoy ningún módulo Silk la usa)
    e.preventDefault();
    _simularPuntero(act, 'pointerdown');
    setTimeout(() => _simularPuntero(act, 'pointerup'), 650);
    return;
  }

  if (ES_OK(e)) {
    if (!act || act === document.body) { e.preventDefault(); enfocarEn(null); return; }
    if (_esCampoTexto(act)) return;                       // abre el teclado en pantalla
    if (_esNativoActivable(act) && e.key === 'Enter') return;  // el navegador hace el clic
    e.preventDefault();
    if (e.repeat || _okEl) return;
    _okEl = act; _okT0 = Date.now();
    _simularPuntero(act, 'pointerdown');
  }
}

function _onKeyUp(e) {
  if (!ES_OK(e) || !_okEl) return;
  const el = _okEl, dur = Date.now() - _okT0;
  _okEl = null;
  e.preventDefault();
  _simularPuntero(el, 'pointerup');
  if (dur < HOLD_MS && el.isConnected) el.click();
}

// -- Init -----------------------------------------------------------------

function init(cfg) {
  _cfg = Object.assign(_cfg, cfg || {});
  document.documentElement.classList.add('tv');
  document.addEventListener('keydown', _onKeyDown, true);
  document.addEventListener('keyup', _onKeyUp, true);
  document.addEventListener('focusin', e => {
    if (e.target && e.target.getBoundingClientRect) _ultimoRect = e.target.getBoundingClientRect();
  });

  // Modo cursor de Silk (Fire TV): el D-pad mueve una flecha y OK hace clic; las teclas no
  // llegan a la página (confirmado con diagnostico.html). Para que se vea qué se va a elegir,
  // el recuadro amarillo sigue al cursor: al pasar sobre un elemento enfocable se enfoca
  // (sin desplazar nada, para que la lista no "salte" bajo el cursor).
  document.addEventListener('mouseover', e => {
    const t = e.target && e.target.closest ? e.target.closest(ENFOCABLES) : null;
    if (!t || t === document.activeElement || !_visible(t)) return;
    const ma = _modalActivo();
    if (ma && !ma.el.contains(t)) return;
    try { t.focus({ preventScroll: true }); } catch (_) { t.focus(); }
  }, true);

  // Cambios en el DOM (módulos que re-renderizan, modales que abren/cierran,
  // cartas encontradas) -> marcar clicables y verificar que el foco siga en algo útil
  const mo = new MutationObserver(validar);
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'disabled'] });

  _instalarTrampaHistorial();
  _marcarClicables(document);
  setTimeout(() => enfocarEn(null), 0);
}

export const TV = { init, enfocar, enfocarEn, validar };
window.DotirTV = TV;
export default TV;
