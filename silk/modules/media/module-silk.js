import { init, destroy, onEnter, onLeave, pause, resume } from './media-silk.js';

export default {
  id:          'media',
  label:       'Multimedia',
  desc:        'Musica y videos',
  emoji:       '▶️',
  color:       '#7C3AED',
  orden:       3,
  habilitado:  true,
  requierePin: false,
  init, destroy, onEnter, onLeave, pause, resume,
  cache: [
    './data/media.json',
    './silk/',
    './silk/index.html',
    './silk/manifest.json',
    './silk/modules/media/module-silk.js',
    './silk/modules/media/media-silk.js',
  ],
};
