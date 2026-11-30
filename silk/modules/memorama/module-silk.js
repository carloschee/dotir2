import { init, destroy, onEnter, onLeave, pause, resume } from './memorama-silk.js';

const CACHE_BASE = [
  './silk/modules/memorama/module-silk.js',
  './silk/modules/memorama/memorama-silk.js',
  './data/memorama-temas.json',
  './data/memorama-frutas.json',
  './data/memorama-transportes.json',
  './data/memorama-vegetales.json',
  './data/memorama-favoritos.json',
  './data/memorama-loteria.json',
  './data/memorama-familia.json',
  './data/memorama-clima.json',
];

const AUDIO_DIRS = ['es', 'en'];

// silk/core/descarga.js (descarga automática) llama a buildCache(): además de los
// JSON, agrega los mp3 de nombres (silk/audio/<es|en>/<id>.mp3) de todos los temas.
async function buildCache() {
  const urls = CACHE_BASE.slice();
  try {
    const temas = await (await fetch('./data/memorama-temas.json')).json();
    for (const t of temas) {
      try {
        const datos = await (await fetch('./' + t.archivo)).json();
        (datos.items || []).forEach(item => {
          AUDIO_DIRS.forEach(d => urls.push('./silk/audio/' + d + '/' + item.id + '.mp3'));
        });
      } catch (e) {
        console.warn('[Memorama-Silk] buildCache tema', t.archivo, e);
      }
    }
  } catch (e) {
    console.warn('[Memorama-Silk] buildCache', e);
  }
  return urls;
}

export default {
  id:          'memorama',
  label:       'Memorama',
  desc:        'Juego de memoria',
  emoji:       '🃏',
  color:       '#7B61FF',
  orden:       2,
  habilitado:  true,
  requierePin: false,
  init,
  destroy,
  onEnter,
  onLeave,
  pause,
  resume,
  cache: CACHE_BASE,
  buildCache,
};
