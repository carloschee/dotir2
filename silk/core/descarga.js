/* Dotir 2 - silk/core/descarga.js
   Descarga automática y silenciosa de lo necesario para usar /silk/ sin internet.
   (La versión Silk no tiene pantalla de Ajustes: el uso es casual y guiado por un adulto.)

   Qué descarga ("juegos", ≈ 30 MB): shell Silk, core usado, módulos Silk, imágenes del menú,
   JSON de Multimedia y del Memorama, imágenes/íconos/dorsos del Memorama, los 340 mp3 de
   nombres y las portadas de música y videos.
   Qué NO descarga: canciones (.mp3) y videos (.mp4). sw.js los guarda solos cuando se
   reproducen (cache-first), así que lo que se usa queda disponible sin conexión.

   Cuándo: unos segundos después de abrir la app, con conexión, si nunca se completó o si
   cambió VERSION. Si falla algún archivo se reintenta en la próxima apertura.

   Cuidado con la eMMC del Fire TV (8 GB, Amazon advierte del desgaste por escrituras):
   · lo que ya está en caché no se vuelve a escribir;
   · los .mp3 los guarda el propio sw.js (una sola escritura por archivo);
   · si no hay espacio (QuotaExceededError o cuota casi llena) se deshace toda la corrida
     y no se reintenta en 24 h.
*/

// Cambiar al modificar el contenido de "juegos" (p. ej. nuevos temas o audios) para forzar
// una nueva verificación en los equipos que ya descargaron.
const VERSION   = 'juegos-1';
const LS_ESTADO = 'dotir2-silk-descarga';
// Debe coincidir con CACHE de sw.js: el service worker borra cualquier otra caché
const CACHE_SW  = 'dotir2-v4';
const PARALELO  = 2;
const RETRASO_MS = 6000;
const DIA_MS    = 24 * 60 * 60 * 1000;

let _enCurso = false;

function _leerEstado() {
  try { return JSON.parse(localStorage.getItem(LS_ESTADO) || 'null'); } catch (_) { return null; }
}
function _guardarEstado(est) {
  try { localStorage.setItem(LS_ESTADO, JSON.stringify(est)); } catch (_) {}
}

function _fetchTimeout(url, ms) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  return fetch(url, ctrl ? { signal: ctrl.signal } : {})
    .then(r => { if (t) clearTimeout(t); return r; },
          e => { if (t) clearTimeout(t); throw e; });
}

async function _json(url) {
  const r = await _fetchTimeout(url, 10000);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r.json();
}

// La página vive en /silk/ con <base href="../">: normalizar a URLs absolutas
const _abs = lista => Array.from(lista).map(u => new URL(u, document.baseURI).href);

async function _recopilar(registry) {
  const urls = new Set([
    './silk/', './silk/index.html', './silk/manifest.json', './sw.js',
    './silk/core/tv.js', './silk/core/descarga.js',
    './core/offline.js', './core/ui.js', './core/audio.js',
    './core/perfiles.js', './core/telemetry.js',
    './assets/ui/btn-memorama.png', './assets/ui/btn-media.png', './assets/ui/btn-inicio.png',
    './assets/img/icon-192.png',
    './data/media.json', './data/memorama-temas.json',
  ]);

  // cache / buildCache de cada módulo (Memorama agrega sus JSON y los 340 mp3)
  for (const mod of registry || []) {
    try {
      const lista = mod.buildCache ? await mod.buildCache() : (mod.cache || []);
      (lista || []).forEach(u => urls.add(u));
    } catch (_) {}
  }

  // Imágenes del Memorama
  try {
    const temas = await _json('./data/memorama-temas.json');
    for (const t of temas) {
      if (t.icono) urls.add('./assets/memorama/temas/' + t.icono);
      urls.add('./assets/memorama/dorsos/' + t.id + '.png');
      try {
        const d = await _json('./' + t.archivo);
        (d.items || []).forEach(it => { if (d.carpeta_img && it.imagen) urls.add('./' + d.carpeta_img + it.imagen); });
      } catch (_) {}
    }
  } catch (_) {}

  // Portadas de Multimedia (los .mp3/.mp4 se guardan al reproducirlos)
  try {
    const media = await _json('./data/media.json');
    media.forEach(it => urls.add((it.tipo === 'audio' ? './assets/audio/img/' : './assets/videos/img/') + it.archivo + '.jpg'));
  } catch (_) {}

  return _abs(urls);
}

// -- Escritura cuidadosa ---

const _esCuota = e => !!e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);

// sw.js guarda por su cuenta cada .mp3/.mp4 que pasa por él: la página no hace cache.put
function _loGuardaElSW(url) {
  return /\.(mp3|mp4)(\?|$)/i.test(url) && !!(navigator.serviceWorker && navigator.serviceWorker.controller);
}

async function _drenar(resp) {
  if (!resp.body || !resp.body.getReader) { await resp.arrayBuffer(); return; }
  const rd = resp.body.getReader();
  for (;;) { const r = await rd.read(); if (r.done) return; }   // sin acumular en memoria
}

async function _apareceEnCache(cache, url, ms) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await cache.match(url)) return true;
    await new Promise(r => setTimeout(r, 150));
  }
  return false;
}

async function _quedaPoco() {
  try {
    if (!navigator.storage || !navigator.storage.estimate) return false;
    const e = await navigator.storage.estimate();
    return !!(e && e.quota && e.quota - (e.usage || 0) < 30 * 1048576);
  } catch (_) { return false; }
}

async function _correr(registry) {
  const urls = await _recopilar(registry);
  const cache = await caches.open(CACHE_SW);
  const nuevos = [];
  let i = 0, ok = 0, fallos = 0, sinEspacio = false;

  async function trabajador() {
    while (i < urls.length && !sinEspacio) {
      if (!navigator.onLine) { fallos++; i++; continue; }
      const url = urls[i++];
      try {
        if (await cache.match(url)) { ok++; continue; }
        nuevos.push(url);
        if (_loGuardaElSW(url)) {
          const r = await fetch(url);
          if (!r.ok || r.status !== 200) { fallos++; continue; }
          await _drenar(r);
          if (await _apareceEnCache(cache, url, 3000)) ok++;
          else if (await _quedaPoco()) sinEspacio = true;
          else fallos++;
        } else {
          const r = await fetch(url, { cache: 'no-store' });
          if (r.ok && r.status === 200) { await cache.put(url, r); ok++; }
          else fallos++;
        }
      } catch (e) {
        if (_esCuota(e)) sinEspacio = true; else fallos++;
      }
    }
  }
  const ws = [];
  for (let k = 0; k < PARALELO; k++) ws.push(trabajador());
  await Promise.all(ws);

  if (sinEspacio) {
    // No dejar la caché a medias: borrar lo nuevo de esta corrida (página o SW), con
    // segunda pasada para escrituras tardías del SW.
    const borrar = () => Promise.all(nuevos.map(u => cache.delete(u).catch(() => false)));
    await borrar();
    await new Promise(r => setTimeout(r, 1500));
    await borrar();
  }
  return { total: urls.length, ok, fallos, sinEspacio, nuevos: nuevos.length };
}

/**
 * Programa la descarga automática. Seguro de llamar en cada carga: decide solo si hace falta.
 * @param {Array} registry  módulos de la app (se usan sus cache/buildCache)
 */
export function programarDescarga(registry) {
  if (!('caches' in window) || _enCurso) return;
  const est = _leerEstado();
  if (est && est.version === VERSION && est.completa) return;
  if (est && est.sinEspacio && Date.now() - est.fecha < DIA_MS) return;

  setTimeout(async () => {
    if (_enCurso || !navigator.onLine) return;
    _enCurso = true;
    try {
      // Esperar a que el service worker controle la página (para que guarde los .mp3)
      if (navigator.serviceWorker) {
        await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(r, 5000))]);
      }
      const r = await _correr(registry);
      _guardarEstado({
        version: VERSION, fecha: Date.now(),
        completa: !r.sinEspacio && r.fallos === 0,
        sinEspacio: r.sinEspacio, total: r.total, ok: r.ok, fallos: r.fallos,
      });
      console.info('[Descarga Silk]', r);
    } catch (e) {
      console.warn('[Descarga Silk] error', e);
    } finally {
      _enCurso = false;
    }
  }, RETRASO_MS);
}

/** Estado de la última descarga (para diagnóstico). */
export function estadoDescarga() { return _leerEstado(); }
