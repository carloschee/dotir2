# Dótir 2 · Versión Silk / Fire TV — Documento técnico

> Estado al 29 de noviembre de 2026. Describe **qué se construyó, cómo está organizado y por qué**,
> para que cualquier persona o agente pueda mantenerlo sin reconstruir el historial.
> Las capturas y fotos de pruebas (`silk_pre/`) y los guiones `tts_*.txt` son material de trabajo **local**:
> están en `.gitignore` y no se publican.

---

## 1. Propósito y alcance

`/silk/` es una variante reducida de la PWA Dótir 2 pensada para **Amazon Silk en Fire TV**, manejada
**solo con el control remoto** (D-pad) y de **uso casual guiado por un adulto**. Incluye **únicamente
Memorama y Multimedia**. No tiene Ajustes, PIN ni perfiles: lo poco configurable vive donde se usa
(idioma en el Memorama) o en la página de diagnóstico (visualizador). Comunicador, Temporizador, Libros y
Ajustes existen solo en la versión completa (`/index.html`).

Objetivos que guiaron el trabajo, en orden cronológico:

1. **Rendimiento en Silk**: quitar efectos caros (blur, `backdrop-filter`, 3D) y APIs que Silk antiguo no tiene.
2. **Carpeta propia** accesible como `https://<host>/dotir2/silk/` sin duplicar recursos.
3. **Memorama sin síntesis de voz**: nombres de tarjetas desde mp3 grabados, solo español e inglés.
4. **Navegación completa con el control remoto** de Fire TV.
5. **Interfaz mínima** que privilegia el tamaño en pantalla.
6. **Solo Memorama y Multimedia**.
7. **Atender `silk/OBSERVACIONES_SILK_FIRETV.md`** (revisión externa; §15).
8. **Sin Ajustes**: idioma en el Memorama, descarga sin conexión automática, visualizador desde el diagnóstico.

Dispositivo objetivo: **Fire TV Stick 3ª gen. (2021)**, Fire OS 7 (Android 9), 1 GB RAM, 8 GB eMMC, Silk (Chromium).

La versión completa **no se modificó** salvo: una redirección automática para Silk (§2) y un interruptor
opcional en `core/audio.js` que por defecto no cambia nada (§5.1).

---

## 2. Acceso y entrada

| Aspecto | Detalle |
|---|---|
| URL | `…/dotir2/silk/` (sirve `silk/index.html`) |
| Redirección | `index.html` (script en `<head>`) redirige a `silk/` si el User-Agent contiene `Silk/`. Conserva `?query` y `#hash`. |
| Forzar versión completa en Silk | `index.html?completa=1` |
| Diagnóstico | `…/dotir2/silk/diagnostico.html` (§12.1) |
| Manifiesto | `silk/manifest.json`: `id` y `start_url` = `./` (→ `/silk/`), `short_name` "Dótir Fire", íconos con `../assets/…`; accesos directos y capturas solo de Memorama y Multimedia |
| Abrir un módulo directo | `silk/?modulo=memorama` o `silk/?modulo=media` |

Publicación y forma de abrirlo en el Fire TV: §16.

---

## 3. Estructura de archivos

```
dotir2/
├── index.html                ← versión completa (solo se le agregó la redirección a /silk/)
├── sw.js                     ← service worker COMPARTIDO (no modificado). Caché: 'dotir2-v4'
├── core/                     ← COMPARTIDO: offline, perfiles, telemetry, ui sin cambios;
│                               audio.js con el interruptor opcional window.DOTIR_SIN_WEBAUDIO
├── data/, assets/            ← COMPARTIDO: JSON e imágenes/medios; no se duplican
├── modules/                  ← versión completa; /silk/ NO carga ninguno de estos
├── scripts/generar-tts.js    ← genera tts_es.txt / tts_en.txt y avisa qué audios faltan
├── tts_es.txt, tts_en.txt    ← (local, .gitignore) guion "id|texto" de las tarjetas para grabar audios
├── silk_pre/                 ← (local, .gitignore) capturas de la interfaz y fotos del diagnóstico en el Fire TV
├── firetv-app/               ← app Android (WebView) para instalar en el Fire TV sin publicar (§16, firetv-app/LEEME.md)
└── silk/
    ├── index.html            ← shell Silk/TV. Copia adaptada de /index.html
    ├── manifest.json         ← manifiesto propio
    ├── diagnostico.html      ← página de diagnóstico para el Fire TV (§12.1); también apaga/enciende el visualizador
    ├── DOCUMENTO_TECNICO.md  ← este documento
    ├── OBSERVACIONES_SILK_FIRETV.md ← revisión externa con pedidos (atendidos en §15)
    ├── core/
    │   ├── tv.js             ← motor de navegación con control remoto
    │   └── descarga.js       ← descarga automática para uso sin internet
    ├── audio/
    │   ├── LEEME.txt         ← convención de nombres
    │   ├── es/<id>.mp3       ← nombres en español   (196 de 196)
    │   └── en/<id>.mp3       ← nombres en inglés    (196 de 196)
    └── modules/
        ├── memorama/  module-silk.js · memorama-silk.js
        └── media/     module-silk.js · media-silk.js
```

Del `core/` compartido, `/silk/` usa `offline.js`, `ui.js`, `audio.js` y `telemetry.js` (que importa
`perfiles.js`; siempre queda el perfil "Invitado"). `tts.js` no se carga.

---

## 4. Regla de rutas: `<base href="../">` (leer antes de tocar código)

`silk/index.html` declara `<base href="../">` como **primer elemento del `<head>`**. Consecuencias:

| Tipo de URL | Se resuelve contra | Ejemplo correcto |
|---|---|---|
| `href`/`src` en el HTML del shell | raíz de la app | `assets/ui/btn-inicio.png`, `silk/manifest.json` |
| `import` en el `<script type="module">` inline | raíz de la app | `./silk/core/tv.js`, `./core/ui.js` |
| `fetch()`, `img.src`, `new Audio(url)` en cualquier módulo | raíz de la app (base del documento) | `./data/media.json`, `./silk/audio/en/101.mp3` |
| `import` **dentro** de un archivo `.js` | **la ubicación de ese archivo** | en `silk/modules/x/y.js`: `../../../core/ui.js` |
| URLs dentro de `silk/manifest.json` | la ubicación del manifiesto (`/silk/`) | `../assets/img/icon-192.png` |

`silk/diagnostico.html` **no** usa `<base>`: sus rutas son relativas a `/silk/` (`audio/es/101.mp3`, `../assets/…`).

Así `data/` y `assets/` se reutilizan sin copiarse, y `registrarSW('./sw.js')` registra el **mismo**
service worker con alcance en la raíz, que también cubre `/silk/`.

---

## 5. Shell: `silk/index.html`

### 5.1 Script temprano en `<head>` (no módulo)
- Agrega las clases `silk tv` a `<html>` (todas las reglas de TV cuelgan de `html.tv`).
- `window.DOTIR_SIN_WEBAUDIO = localStorage['dotir2-silk-visualizador'] === 'off'`. Debe fijarse **antes** de
  cargar módulos: `core/audio.js` lo lee al crear el `<audio>` y, si es verdadero, **no** usa
  `createMediaElementSource` (sin analizador; el sonido va directo). Sin la variable, `core/audio.js` se comporta
  igual que el original (la versión completa no la define). El valor lo fija `diagnostico.html` (§12.1).
- Polyfill de `AbortSignal.timeout` (no existe en Silk/Chromium < 103 y `core/offline.js` lo usa).

### 5.2 CSS (bloques añadidos al final del `<style>`)
1. **Rendimiento Silk**: oculta los blobs animados con `blur()` del fondo ("aurora") y los sustituye por un
   degradado estático; anula `backdrop-filter` globalmente; reemplaza `inset` por `top/right/bottom/left`.
2. **Foco**: `html.tv :focus` → contorno amarillo `#FFD60A` de 4 px + halo. En mosaicos del cintillo de
   Multimedia el contorno va hacia adentro (`outline-offset: -4px`).
   **Cartas del memorama**: contorno de 6 px **por fuera** (`outline-offset: 4px`) + halo de 14 px + sombra,
   `z-index: 2` y `transform: scale(1.05)` excepto si la carta está `.girando` o `.encontrada`.
   Hacia adentro no funcionaba: las caras (posicionadas encima) tapaban el contorno y solo se veía el halo.
   El `scale` es un `transform`: no altera `offsetWidth/Height` ni la navegación espacial.
3. **Interfaz mínima**: menú de **dos mosaicos grandes** (`grid-template-columns: 1fr 1fr`) sin barra superior;
   barra de módulo (Inicio · título · acción); tamaños grandes.

### 5.3 Estructura de pantalla
- `#app-header`: `#btn-volver` (⇦ Inicio), `#modulo-titulo`, `#modulo-acciones`. **Oculto en el menú**
  (`html.tv body.en-menu #app-header {display:none}`).
- `#vista-menu > #menu-grid`: mosaicos **Memorama** y **Multimedia**.
- Un contenedor `div[data-modulo=<id>]` por módulo, creado bajo demanda en `#app-body`.

No hay en pantalla: logo, chip de perfil, indicador de conexión, Ajustes, PIN ni botón ⏹ (`MediaStop.montar()`
no se llama; pausar es ⏯ del control).

### 5.4 Registro de módulos, menú y ciclo de vida
`MODULE_REGISTRY = [MemoramaModule, MediaModule]`. El menú siempre muestra ambos (no hay perfiles ni
"módulos visibles"). Ciclo de vida igual al de la app completa (`init`, `destroy`, `onEnter`, `onLeave`, `pause`,
`resume`); ambos módulos tienen `pause`, así que siguen vivos al salir (la música continúa).

Al cargar se llama `programarDescarga(MODULE_REGISTRY)` (§7.3).

Tras `init`/`resume`, `_enfocarModulo(mod, contenedor)` marca la zona inicial con `data-tv-autofocus` según
`TV_AUTOFOCO` (`media → #med-cintillo`) y llama `TV.enfocarEn(contenedor)` tras 30 ms. En Memorama la lista de
temas ya trae `data-tv-autofocus`, y al iniciar la partida el foco va a la carta 0.
`volverAlMenu()` devuelve el foco al mosaico del módulo del que se salió.

### 5.5 Configuración de `TV.init(...)` en el shell
- `clicables`: `.mem-carta` (las cartas ya traen `tabindex`; se deja por seguridad).
- `modales` (el primero visible gana; Atrás ejecuta `cerrar`): `.dotir-modal-overlay`, `#mem-modal:not(.oculto)`
  (si no hay partida en curso, Atrás vuelve al menú).
- `onBack`: dentro de un módulo → `volverAlMenu()`.
- `onMedia`: ⏯ pausa/reanuda y ⏪/⏩ saltan ±10 s sobre el video cargado o, si no hay, el audio de
  `AudioManager`. Funciona desde cualquier pantalla (por ejemplo, desde el menú con música sonando).

### 5.6 Sin cambios respecto al original
Registro del service worker, "wake lock" (API + video silencioso de respaldo), heartbeat al SW,
captura de errores en pantalla.

---

## 6. Motor de control remoto: `silk/core/tv.js`

Genérico (no conoce módulos concretos). Expuesto como `export const TV` y como `window.DotirTV`
(los módulos lo usan vía `window` para no acoplar rutas).

### 6.1 API
| Función | Uso |
|---|---|
| `TV.init({clicables, modales, onBack, onKey, onMedia, mensajeMenu})` | Instala listeners (`keydown`/`keyup` en captura), `MutationObserver` y la trampa de historial |
| `TV.enfocar(el)` | Enfoca y hace `scrollIntoView({block:'nearest', inline:'nearest'})` |
| `TV.enfocarEn(contenedor)` | Enfoca el elemento preferido dentro del contenedor (o del modal abierto) |
| `TV.validar()` | Re-ubica el foco si el elemento actual desapareció/se ocultó (se llama solo, por mutaciones) |

### 6.2 Teclas reconocidas
| Acción | `key` / `keyCode` |
|---|---|
| Flechas | `ArrowUp/Down/Left/Right` · 38/40/37/39 |
| OK | `Enter` · 13 · 23 (DPAD_CENTER) |
| Atrás | `Escape`, `GoBack`, `BrowserBack` · 27, 4, 166 · `Backspace`/8 solo fuera de campos de texto |
| Menú (≡) | `ContextMenu`, `Menu` · 93 · 82 solo si `e.key` no es una letra (82 también es "R") |
| ⏯ | `MediaPlayPause`, `MediaPlay`, `MediaPause` · 179, 415, 19 |
| ⏩ | `MediaFastForward`, `MediaTrackNext` · 228, 417, 176 |
| ⏪ | `MediaRewind`, `MediaTrackPrevious` · 227, 412, 177 |

### 6.3 Comportamiento
- **Ámbito**: si hay un modal visible (lista `modales`), solo se navega dentro de él; si no, todo el documento.
- **Candidatos**: `button`, `a[href]`, `input`, `select`, `textarea`, `[tabindex]≠-1`, visibles.
  Visible = `offsetWidth/Height > 0` (ignora `transform`, así una carta girando con `scaleX(0)` sigue siendo válida),
  `visibility ≠ hidden` y `pointer-events ≠ none` (heredado).
  **No se evalúa la opacidad**: la animación de entrada de los módulos (`animarEntrada`) arranca en `opacity:0`
  y descartaba todo; los módulos ocultan "de verdad" con `display`, `visibility` o `pointer-events`.
- **Navegación espacial**: candidatos cuyo centro está en la dirección pedida; puntaje
  `distancia + 0.3·desvío lateral` si se solapan en el eje perpendicular, o `100000 + distancia + 2·desvío` si no
  (prefiere lo alineado; diagonal solo si no hay nada alineado).
- **Elemento preferido** (`enfocarEn`): 1) dentro de `[data-tv-autofocus]` (el `.activo` o el primero);
  2) uno con clase `.activo/.activa/.activo-video`; 3) el primero en orden de lectura evitando `#app-header`.
- **Foco diferido**: si al entrar a un módulo el contenido aún no existe (datos que cargan después), el foco cae
  en la barra y se recuerda el contenedor 5 s; en cuanto aparecen elementos, se mueve ahí (si el usuario no lo movió).
- **Validación**: un `MutationObserver` (`childList`, `subtree`, `attributes: class/disabled`) programa `validar()`
  con `setTimeout(30)`. Si el foco quedó en `body`, en un elemento oculto o fuera del modal, se re-ubica
  **primero dentro de la misma zona** (ancestro más cercano con candidatos, p. ej. la cuadrícula de cartas) y
  luego en el más cercano. Se usa `setTimeout` y no `requestAnimationFrame` porque rAF no corrió de forma fiable en las pruebas.
- **OK en elementos que no son botón**: `keydown` → `pointerdown` sintético; `keyup` → `pointerup` y, si se
  soltó antes de **450 ms**, `click()`. En `<button>`/`<a>` con `Enter` se deja el clic nativo.
- **`tabindex="-1"`**: un elemento con ese atributo no es candidato del D-pad aunque sea `<button>` (sirve para
  controles pensados solo para cursor, como `▲ ▼` de Multimedia).
- **Modo cursor de Silk** (lo que se encontró en el Fire TV, §12.1): las flechas y OK **no llegan** a la página;
  Silk mueve su propia flecha y OK hace clic. Para que se vea qué se va a elegir, un `mouseover` sobre un elemento
  enfocable lo enfoca con `preventScroll` (el recuadro amarillo sigue al cursor sin que la lista "salte").
  Todo lo interactivo funciona con clic, así que la app es usable en los dos modos.
- **Atrás**: cierra el modal → `onBack` (en un módulo, vuelve al menú) → **en el menú no sale**: muestra
  `cfg.mensajeMenu` ("Para salir usa el botón Inicio del control", como máximo cada 2.5 s).
  `history.go` + `window.close()` no cierran Silk de forma fiable en Fire TV; el botón Inicio del control sí sale.
  Trampa de historial: `replaceState` + `pushState` al iniciar; cada `popstate` se trata como Atrás y la trampa
  se vuelve a armar siempre. Pulsaciones a menos de 150 ms se ignoran (tecla + `popstate` del mismo botón).

---

## 7. Módulos y servicios

### 7.1 Memorama — `silk/modules/memorama/memorama-silk.js`
| Constante | Valor | Nota |
|---|---|---|
| `MAX_PARES` | 9 | 18 cartas en cuadrícula **6×3** (3×6 en vertical) |
| `INTRO_MS` | 2200 | intro mínima |
| `PRECARGA_MAX_MS` | 5000 | tope de espera de imágenes y audios |
| `GIRO_MS` | 130 | cada mitad del volteo |
| `AUDIO_BASE` | `./silk/audio/` | + `es/` o `en/` + `<id>.mp3` |

Flujo: modal de temas → `_activarTema` (carga JSON, baraja, relee idiomas de `localStorage`) → intro (muestra los
9 elementos) y en paralelo **precarga** imágenes (`Image` + `decode()`) y **audios** (`fetch` → `Blob` →
`URL.createObjectURL`, ambos idiomas) → partida con foco en la carta 0.

- **Modal de temas**: título, fila **"Nombres en: Español · Inglés · Ambos"** (`#mem-idioma`, guarda en
  `dotir2-mem-idiomas`) y la cuadrícula de temas (4 columnas, `data-tv-autofocus`: el foco inicial cae en el
  primer tema; ▲ sube a la fila de idioma). El idioma por defecto es Español.
- **Volteo 2D**: `scaleX(0)` → cambia de cara → `scaleX(1)`. Sustituye a `rotateY` + `preserve-3d` +
  `backface-visibility` + `clip-path`, que en Silk se aplana o parpadea.
- **Acierto**: suena el nombre (idioma al azar entre los activos), se muestra `#mem-acierto` (imagen 34vh + nombre
  2.6rem) durante **1600 ms** con las cartas bloqueadas; luego las cartas se marcan `encontrada`
  (`pointer-events:none`, el motor TV mueve el foco a una carta vecina). Fallo: se voltean de regreso a los 800 ms.
- **Audio**: un único `<audio>` reutilizado. Si la precarga no terminó, se reproduce la URL directa.
  Si falta el mp3, la carta no suena (no hay TTS de respaldo).
- **Barra**: una sola acción, "🎴 Cambiar tema".
- **Victoria**: confeti (30 piezas) + trofeo 3 s → vuelve al modal de temas.
- **Memoria** (1 GB de RAM): por partida solo se precargan 9 imágenes y 18 mp3 (`Blob` + `objectURL`); los
  `objectURL` se revocan al repartir otra partida o cambiar de tema (`_liberarSonidos`) y en `destroy()`.
- **Eliminado respecto a la app completa**: TTS, francés y chino, banderas en la barra, botón "nueva partida",
  cintillo inferior de pares encontrados, animación de flotado de la intro, SVG por carta (el dorso es un fondo CSS por tema).
- Corrige un error del original: `_mostrarIntro()` se llamaba dos veces e iniciaba la partida dos veces.

`module-silk.js` define `buildCache()`: JSON del memorama + los 392 mp3 (`es` y `en` de los 196 ids); lo usa la
descarga automática (§7.3).

### 7.2 Multimedia — `silk/modules/media/media-silk.js`
Dos columnas (pedido del usuario: el video quedaba muy chico con la lista abajo):

```
┌ Inicio · Multimedia ───────────────────────────────┐
│ [   ▲   ] │                                         │
│ ▶ mosaico │                                         │
│ ♫ mosaico │          escenario (video / carátula)    │
│ ▶ mosaico │                                         │
│ [   ▼   ] │                                         │
└───────────┴─────────────────────────────────────────┘
   ≈ 30 %                     ≈ 70 %
```

- **Lista** (`#med-col`, 30 % del ancho, 220–360 px): `▲` / `▼` (`.med-pag`) + `#med-cintillo` vertical con scroll
  propio. Cada mosaico es una fila: miniatura 16:9 (16vh × 9vh) + título de hasta 3 líneas.
  `▲ ▼` desplazan la lista el 80 % de su alto y se desactivan en los extremos: son para el **cursor de Silk**
  (no hay rueda). Llevan `tabindex="-1"`, así que el D-pad no pasa por ellos (al mover el foco la lista se
  desplaza sola).
- **Escenario** (`#med-escenario`, todo el resto): el video ocupa el máximo con `object-fit: contain`.
  En la ventana real del Fire TV (960×480 px CSS) el escenario mide ≈ 626×381 px (antes ≈ 900×200 con un
  video de ≈ 355×200; ahora ≈ 3× más área). Con audio: carátula 34vh + título + artista, centrados; detrás,
  barras de frecuencia (28 barras, ~30 fps) solo mientras suena. No es enfocable.
- **Respaldo del visualizador** (riesgo: `createMediaElementSource` + `AnalyserNode` silencia o desincroniza
  el audio en algunos Chromium de TV):
  - Sin analizador (`AudioManager.analyser === null`, visualizador apagado) → barras **simuladas** mientras suena;
    el sonido no pasa por Web Audio.
  - Analizador con todo en **cero durante 3 s** mientras `audio.currentTime` avanza → pasa a barras simuladas.
  - `AudioContext` que sigue `suspended` 1.5 s después de reproducir → intenta `resume()`; si no arranca, muestra
    una vez "Si no se oye la música, abre silk/diagnostico.html y responde 'No se oye'".
- `#med-cintillo` lleva `data-tv-autofocus`: al entrar, el foco va al primer mosaico (o al que suena).
- **Elegir otra vez el elemento cargado** → pausa/reanuda (audio o video); se muestra "⏸ En pausa · elígelo otra vez para seguir".
  Una pausa de audio se distingue de un "stop" por `currentTime > 0 && !ended`.
- Al terminar un video se reproduce el siguiente video de la lista.
- **Eliminado**: tres modos de visualizador (circular, espectrograma), cambio de vista por gesto/clic,
  `ctx.roundRect`, `shadowBlur`, `backdrop-filter`.

### 7.3 Uso sin internet — `silk/core/descarga.js`
Sin pantalla de Ajustes, la descarga es **automática y silenciosa**:

- **Cuándo**: 6 s después de abrir la app, con conexión, tras esperar (hasta 5 s) a que el service worker esté
  listo. Solo si nunca se completó o si cambió `VERSION` (hoy `'juegos-2'`). Si algún archivo falla por red o
  error del servidor, se reintenta en la siguiente apertura. Estado en `localStorage['dotir2-silk-descarga']`
  (versión, fecha, completa, totales, `noExisten` y ejemplos de URLs con problema, que muestra `diagnostico.html`).
- **404 / 410** (el archivo no existe en el servidor, p. ej. el audio de una tarjeta nueva aún no grabado) **no
  impide** marcarla completa: reintentar no lo arregla. Si hubo 404, se vuelve a revisar **una vez al día** por si
  ya se subió el archivo.
- **Qué** ("juegos", 653 archivos con 196 tarjetas, ≈ 30 MB): shell Silk, `silk/core/*`, `core/` usado, módulos (vía
  `cache`/`buildCache`), imágenes del menú, `data/media.json` y JSON del memorama, imágenes/íconos/dorsos del
  memorama, los 392 mp3 de nombres y las portadas de música y videos.
- **Qué no**: canciones (.mp3, ≈ 47 MB) y videos (.mp4, ≈ 143 MB). `sw.js` los guarda solos cuando se reproducen
  (cache-first), así que lo que se usa queda disponible sin conexión y lo que no se usa no ocupa espacio.
- **Cuidado de la eMMC**: 2 descargas en paralelo; lo ya cacheado no se reescribe; los `.mp3` los guarda el propio
  SW (la página solo consume la respuesta en flujo y confirma con `cache.match`): **una escritura por archivo**.
- **Sin caché a medias**: ante `QuotaExceededError`, o si un mp3 no aparece en caché y queda < 30 MB de cuota, se
  borran todas las URL que no estaban antes de esa corrida (las haya escrito la página o el SW), con segunda pasada a
  los 1.5 s; no se reintenta en 24 h.
- Nombre de caché **`'dotir2-v4'`** (constante `CACHE_SW`): debe coincidir con `CACHE` de `sw.js`.
- **Al cambiar contenido** (temas, audios, imágenes) hay que subir `VERSION` para que los equipos que ya
  descargaron vuelvan a verificar.

---

## 8. Audios del memorama

- Convención: `silk/audio/<es|en>/<id>.mp3`, con el `id` de `data/memorama-*.json` (único entre temas; 196 en total).
- Guion de grabación: `tts_es.txt` / `tts_en.txt` (UTF-8 sin BOM, LF, una línea `id|texto` por tarjeta, ordenadas por id).
  Son locales (`.gitignore`): se generan con `node scripts/generar-tts.js --escribir`; sin `--escribir` solo revisa
  los datos y lista los audios que faltan en `silk/audio/es` y `silk/audio/en`.
  Algunos textos se repiten con id distinto (p. ej. `208` y `407` = "helicóptero").
- **Estado actual: completos.** Los JSON tienen **196** tarjetas (incluidas Transportes 237–258 y Clima 715–718,
  agregadas después); `es/` 196/196 y `en/` 196/196, todos con id existente, ninguno vacío y con cabecera mp3 válida.
  Al cargar los 26 nuevos se subió `VERSION` de la descarga automática a `'juegos-2'` para que los equipos los
  descarguen en la siguiente apertura.
- Al agregar tarjetas: regenerar `tts_*.txt`, grabar sus mp3 con el nuevo id. La descarga automática los tomará
  sola en la revisión diaria; subir `VERSION` en `descarga.js` fuerza la revisión inmediata.

---

## 9. Datos persistentes (`localStorage`)

| Clave | Quién la usa | Contenido |
|---|---|---|
| `dotir2-mem-idiomas` | memorama-silk (fila "Nombres en:") | `["es-MX"]`, `["en-US"]` o ambos (valores fr/zh de la app completa se ignoran) |
| `dotir2-silk-visualizador` | shell Silk; lo escribe `diagnostico.html` | `off` = sin Web Audio (`window.DOTIR_SIN_WEBAUDIO`); ausente u `on` = con visualizador |
| `dotir2-silk-descarga` | `silk/core/descarga.js`; lo muestra `diagnostico.html` | estado de la descarga automática |
| `dotir2-perfiles`, `dotir2-perfil-activo` | `core/perfiles.js` (vía telemetría) | siempre "Invitado" en `/silk/` |

Telemetría: los eventos de Memorama y Multimedia de Silk llevan `silk: true`.
Como `localStorage` es por origen, `/silk/` y la versión completa comparten estas claves en un mismo dispositivo.

---

## 10. Compatibilidad con Silk

Evitado en el código nuevo: `AbortSignal.timeout` (se usa `AbortController` + `setTimeout`, y hay polyfill en el shell),
`inset`, `gap` en flexbox (se usan márgenes; en grid se usa `grid-gap`), `ctx.roundRect`, `backdrop-filter`,
transformaciones 3D, `scrollIntoView({inline:'center'})` y `requestAnimationFrame` para lógica que no pinta.

**Límite inferior real**: `core/ui.js` usa `??=` y el resto del core usa `?.`, por lo que se requiere
**Chromium ≥ 85** (Silk actualizado). No se transpila nada. `diagnostico.html` sí evita `?.`/`??=` para poder
informar la versión aunque Dótir no cargue.

---

## 11. Pruebas realizadas

No hubo pruebas en un dispositivo Fire TV. Se verificó en **Chrome headless** (Windows) con un arnés propio:

- Servidor estático Node que sirve el repo + páginas de prueba.
- Página con `<iframe src="/silk/">` (1280×720) que despacha `KeyboardEvent` (flechas, Enter, Escape) y registra
  `document.activeElement` en cada paso.
- Capturas con `--headless=new --virtual-time-budget=… --screenshot`.
- Pruebas con almacenamiento en **tiempo real**: Chrome headless con `--remote-debugging-port` (sin
  `--virtual-time-budget`); la página de prueba envía su registro por `POST /__log` al servidor local.
  ⚠️ Con `--virtual-time-budget` la Cache API casi se congela (`caches.open` ≈ 8 s, `cache.match` sin
  respuesta): las descargas **no** se pueden probar en ese modo.

Resultados (sin errores JS):

| Prueba | Resultado |
|---|---|
| Menú | exactamente `memorama, media`; sin PIN en el DOM; ◀ ▶ con topes |
| Modal de temas | foco inicial en el primer tema; ▲ sube a "Nombres en:"; elegir Inglés guarda `["en-US"]` y el acierto dice "onion" |
| Atrás en el menú | muestra "Para salir usa el botón Inicio del control" y sigue en la app; `history.back()` también se intercepta |
| Huecos del memorama (8 cartas encontradas; desde cada carta restante, las 4 direcciones) | 40 movimientos, 0 fallos |
| Foco de carta | `outline: 6px solid rgb(255,214,10)`, `offset 4px`, `transform: scale(1.05)` |
| Descarga automática | completa sola: 582/582 archivos, 340 mp3 del memorama, 0 canciones, 0 videos; no se repite al recargar (cuando había 170 tarjetas; hoy la lista es de 653 archivos) |
| Cuota llena simulada | probada sobre el código de Ajustes (paso 9): se deshicieron todas las escrituras de la corrida, incluidas las del SW; quedaron 0. `descarga.js` copia esa rutina, **no se re-probó** con cuota llena tras la mudanza |
| Diagnóstico "No se oye" | guarda `dotir2-silk-visualizador=off`; al abrir Dótir, `DOTIR_SIN_WEBAUDIO = true`, `analyser = null`, la canción suena y las barras simuladas se dibujan |
| `diagnostico.html` | carga y llena las 10 secciones, incluido el estado de la descarga automática |

Pruebas en el Fire TV Stick real: en Silk con `diagnostico.html` (§12.1) y con la app Android vía `adb` (§16.1).

### Capturas (`silk_pre/`, solo en la copia local; no se publican)
| Archivo | Pantalla |
|---|---|
| `cap-menu.png` | Menú: Memorama y Multimedia |
| `cap-memorama.png` | Elección de tema con la fila "Nombres en:" |
| `cap-juego.png` | Partida 6×3 con un par resuelto, una carta volteada y el **foco amarillo** en otra |
| `cap-acierto.png` | Aviso de par encontrado |
| `cap-media.png` | Multimedia (960×480, tamaño real del Fire TV): lista vertical a la izquierda, video a la derecha |
| `cap-media-audio.png` | Multimedia sonando una canción (carátula y título) |
| `diag 01–03.jpg` | Fotos del diagnóstico en el Fire TV Stick real |
| `cap-diagnostico.png` | Página de diagnóstico |


---

## 12. Limitaciones, riesgos y pendientes

### 12.1 Validar en el Fire TV con `silk/diagnostico.html`
Abrir `…/dotir2/silk/diagnostico.html` en Silk desde el Stick (después de abrir Dótir una vez con wifi, para que
el SW esté registrado y la descarga automática haya corrido). Un solo archivo, sin dependencias, sin `?.` ni `??=`;
▲ ▼ recorren secciones y botones.

| Sección | Qué responde |
|---|---|
| 1. Entorno | UA, versión de Chromium (≥ 85 requerido), Silk, ventana, `devicePixelRatio` |
| 2. Teclas | marca ✓ flechas, OK, Atrás, ☰, ⏯, ⏪, ⏩ y registra `key`/`code`/`keyCode`; Atrás también por `popstate` |
| 3. Cursor virtual | contador de `keydown` vs `mousemove`/`pointermove` |
| 4. Audio | `play()` de `silk/audio/es/101.mp3` |
| 5. Video | `canPlayType` H.264 / HEVC / VP9 y reproducción de `assets/videos/f.mp4` |
| 6. Web Audio | `createMediaElementSource` + `AnalyserNode`: estado del contexto, datos ≠ 0 y "¿se oye?". **"No se oye" apaga el visualizador de Dótir; "Sí se oye" lo enciende** |
| 7. Almacenamiento | `storage.estimate()`, persistencia, Cache API, `localStorage`, SW registrado y controlando, **estado de la descarga automática** |
| 8. Wake Lock | disponibilidad y resultado de `request('screen')` |
| 9. Funciones | flex `gap`, `inset`, `backdrop-filter`, `AbortSignal.timeout`, sintaxis `?.`/`??=`, cuadros de rAF en 1 s |
| 10. Resultados | texto completo para copiar o fotografiar |

Cómo decidir: si las flechas llegan como puntero → Silk está en modo cursor (☰); si Wake Lock no existe o se
libera → el protector de pantalla puede aparecer durante música larga (Dótir intenta además el video silencioso
de respaldo; si tampoco basta, es una limitación aceptada).

#### Resultados en el Fire TV Stick real (29-nov-2026, fotos `silk_pre/diag 01–03.jpg`)

| Punto | Resultado | Consecuencia |
|---|---|---|
| Navegador | Silk 138.21.1 (Chromium 138), Android 9, modelo AFTSSS | Compatible (≥ 85) |
| Pantalla | ventana **960×480 px CSS**, pantalla 960×540, `devicePixelRatio` 2 | La barra de Silk ocupa 60 px; diseñar para 960×480 |
| Teclas | **no llegan**: flechas, OK, ☰, ⏯. **Llegan**: ⏪ ⏩ (como tecla) y Atrás (como `popstate`). 7561 movimientos de puntero | **Silk está en modo cursor**: el D-pad mueve una flecha y OK hace clic. La app debe funcionar con clic (ya lo hace); el foco sigue al cursor; ▲ ▼ para listas. ⏪ ⏩ siguen saltando ±10 s |
| Audio | `play()` ok, terminó | ✓ |
| Video | H.264, HEVC y VP9 "probably"; `f.mp4` reproduce | ✓ |
| Web Audio | contexto `running`, analizador con datos (máx 239), "sí se oye" | Visualizador encendido sin problema |
| Almacenamiento | cuota 3059 MB, 13.8 MB usados, no persistente; SW registrado y controlando | Espacio de sobra para todo el contenido (≈ 220 MB) |
| Descarga automática | "incompleta, 601 de 653" | Los 52 fallos eran 404: mp3 de 26 tarjetas nuevas sin grabar (§8). Corregido: un 404 ya no fuerza reintentos en cada apertura |
| Wake Lock | disponible y concedido (`screen`) | El protector de pantalla no debería aparecer mientras la app está abierta |
| Funciones | flex `gap`, `inset`, `?.`, `??=`, `AbortSignal.timeout` sí; rAF 25 cuadros/s | ✓ |

**Sobre el modo cursor**: no se pudo cambiar a navegación por teclas desde la página (☰ no llega: lo usa Silk).
Si se necesitara navegación real con D-pad (sin flecha), la vía es envolver el sitio en una app Android con
`WebView` (§16), donde las teclas sí llegan a la página y `tv.js` ya las maneja.

### 12.2 Riesgos y pendientes
1. **Cursor virtual de Silk (Fire TV)**: **confirmado** en el Stick (§12.1). En Silk, Dótir se usa con la flecha y
   clic. **Resuelto con la app Android** (`firetv-app/`, §16.1): ahí las teclas sí llegan y el D-pad de `tv.js` funciona
   (verificado en el dispositivo). Uso recomendado en Fire TV: la app.
2. **Salir**: Atrás no sale; se sale con el botón Inicio del control.
3. **Audios del memorama**: completos en ambos idiomas; en el Stick se comprobó la reproducción de un mp3
   (`diagnostico.html`, sección 4) y de video en la app, pero no se escuchó una partida completa.
4. **Acoplamientos**: nombre de caché `dotir2-v4` en `descarga.js` (debe seguir a `sw.js`); la regla "el SW guarda
   .mp3/.mp4" (si cambia `sw.js`, revisar `_loGuardaElSW`); `VERSION` en `descarga.js` al cambiar contenido.
5. **Escrituras por reproducción**: `sw.js` (compartido, sin cambios) guarda en caché cada mp3/mp4 que se
   reproduce. Es lo que permite ver sin conexión lo ya visto, pero escribe en la eMMC; con el catálogo actual el
   máximo es ≈ 190 MB. Cambiarlo afecta a la versión completa; queda como decisión pendiente.
6. **Shell duplicado**: `silk/index.html` nació como copia de `/index.html`; cambios generales al shell deben replicarse.
7. **Sin forma de borrar descargas desde la app**: al no haber Ajustes, la caché se borra desde la configuración de
   Silk (datos del sitio) o desinstalando/limpiando datos del navegador.
8. **Instalaciones antiguas**: un acceso directo creado desde el antiguo `silk.html` (antes de moverlo a la carpeta) ya no abre.

---

## 13. Guía rápida para modificar

- **Agregar un módulo a `/silk/`**: crearlo en `silk/modules/<id>/`, importarlo en el `<script type="module">` de
  `silk/index.html`, añadirlo a `MODULE_REGISTRY` y a `UI_IMGS`, y ajustar `grid-template-columns` de `#menu-grid`.
  Que todo lo interactivo sea `<button>` o lleve `tabindex="0"` (o agregar su selector a `clicables`). Si tiene ventanas
  emergentes, registrarlas en `modales` con su `cerrar`. Opcional: zona inicial en `TV_AUTOFOCO`. Declarar sus archivos
  en `cache`/`buildCache` (los recoge la descarga automática) y subir `VERSION` en `descarga.js`.
- **Cambiar el número de pares**: `MAX_PARES` y `grid-template-columns/rows` de `#mem-grid` en `memorama-silk.js`.
- **Cambiar el nombre de la caché en `sw.js`**: actualizar también `CACHE_SW` en `silk/core/descarga.js`.
- **Rutas**: recordar §4 (imports relativos al archivo; fetch/img relativos a la raíz).

---

## 14. Bitácora de cambios

| Paso | Cambio |
|---|---|
| 1 | Variantes `*-silk.js` de Multimedia y Memorama optimizadas para Silk; shell `silk.html` con fondo estático, sin `backdrop-filter`, polyfill de `AbortSignal.timeout`; `manifest-silk.json`; redirección desde `index.html` |
| 2 | Todo se mueve a la carpeta `silk/` (`silk/index.html`, `silk/manifest.json`, `silk/modules/…`) usando `<base href="../">` |
| 3 | Generación de `tts_es.txt` y `tts_en.txt` (170 entradas cada uno) |
| 4 | Memorama sin TTS: audios `silk/audio/<es|en>/<id>.mp3` precargados por partida; solo español e inglés |
| 5 | Navegación con control remoto (`silk/core/tv.js`), PIN con teclado en pantalla, Ajustes reducido |
| 6 | Interfaz mínima para TV: menú sin barra, barra de módulo mínima, Memorama 6×3 con aviso de acierto, Multimedia de una sola vista |
| 7 | Carga de los 170 mp3 en español y 170 en inglés |
| 8 | `/silk/` reducido a Memorama y Multimedia (se quitan Comunicador, Temporizador y Libros) |
| 9 | Atención a `OBSERVACIONES_SILK_FIRETV.md`: `diagnostico.html`; foco de cartas; Atrás en el menú no sale; descargas por grupos con cuota y reversión; respaldo del visualizador (`core/audio.js` gana `DOTIR_SIN_WEBAUDIO`) |
| 10 | **Sin Ajustes ni PIN**: se elimina `silk/modules/ajustes/`; idioma en el modal de temas; descarga automática (`silk/core/descarga.js`) solo de app + memoramas; visualizador desde `diagnostico.html`; menú de dos mosaicos |
| 11 | Diagnóstico en el Stick real (§12.1): Silk en **modo cursor**. Multimedia en **dos columnas** (lista vertical a la izquierda con ▲ ▼, video grande a la derecha); el foco sigue al cursor; `tabindex="-1"` excluye controles solo-cursor del D-pad; descarga: 404 no fuerza reintentos y se informan los archivos con problema; `tts_*` regenerados (196) y `tts_*_faltantes.txt` (26) |
| 12 | `firetv-app/`: app Android (WebView) para instalación lateral con D-pad real, banner e íconos; pausa de medios al ocultarse la página |
| 13 | Audios de las 26 tarjetas nuevas (196/196 por idioma) y `VERSION = 'juegos-2'`; `.gitignore` deja fuera `silk_pre/`, `tts_*.txt`, salidas de compilación, `.apk` y claves (se quitaron del índice con `git rm --cached`); `scripts/generar-tts.js`; herramientas de compilación por línea de comandos; app compilada, instalada con `adb` y probada en el Fire TV Stick (§16.1) |

---

## 15. Seguimiento de `OBSERVACIONES_SILK_FIRETV.md`

| Punto | Estado | Dónde |
|---|---|---|
| §1.1 Foco de cartas casi invisible | ✅ Contorno 6 px por fuera + halo + `scale(1.05)` | §5.2 |
| §1.2 Huecos de cartas encontradas | ✅ Verificado: 40 movimientos en las 4 direcciones, 0 fallos | §11 |
| §1.3 Multimedia | Sin cambios (según la observación) | — |
| §2.1 Cursor virtual | ✅ Confirmado en Silk (flechas y OK no llegan): Dótir se adaptó al cursor (foco que sigue al cursor, ▲ ▼ en listas, todo con clic). Para D-pad real: app Android `firetv-app/`, verificada en el Stick | §6.3, §12.1, §16.1 |
| §2.2 Almacenamiento | ✅ Separado: lo necesario (≈ 30 MB) se descarga solo; música y videos solo al reproducirse. Reversión ante falta de espacio, una escritura por archivo. Espacio y estado visibles en el diagnóstico | §7.3 |
| §2.3 Visualizador | ✅ Barras simuladas si no hay analizador o da ceros; aviso si el `AudioContext` no arranca; apagado/encendido desde el diagnóstico | §5.1, §7.2 |
| §2.4 Protector de pantalla | ✅ Wake Lock disponible y concedido en el Stick | §12.1 |
| §2.5 Salir | ✅ Atrás en el menú muestra "Para salir usa el botón Inicio del control" | §6.3 |
| §2.6 1 GB de RAM | ✅ Precarga acotada y `objectURL` revocados. Videos ya en H.264 Main ≤ 480p con faststart (ffprobe) | §7.1 |
| §3 Recorte a dos módulos | ✅ | §3 |
| §3 Decisión sobre Ajustes y PIN | ✅ Decisión del usuario: **se eliminan**. El idioma pasa al modal de temas (como sugería la observación) | §7.1 |
| §4 Página de diagnóstico | ✅ `silk/diagnostico.html` | §12.1 |
| §6 Actualizar este documento | ✅ | — |

---

## 16. Publicación y uso en el Fire TV

**No hay que empaquetar nada para usarlo en Silk.** Es un sitio estático: basta con subir los archivos al
hosting (hoy GitHub Pages en `carloschee.github.io/dotir2/`). Tras hacer *commit* y *push* a `main`, queda en
`https://carloschee.github.io/dotir2/silk/` (Pages tarda ~1 min en publicar).

En el Fire TV:
1. Abrir **Amazon Silk** (desde la tienda de apps del Fire TV si no está instalado).
2. Escribir la URL con el teclado en pantalla; o abrir `…/dotir2/` y dejar que la redirección lleve a `/silk/`.
3. Guardarla en **favoritos/marcadores** de Silk para no volver a escribirla.
4. Primera vez con wifi: esperar ~1 minuto en el menú para que termine la descarga automática.
5. Abrir `…/silk/diagnostico.html` y revisar §12.1.

Silk en Fire TV funciona como navegador: no instala la PWA como app con ícono en la pantalla de inicio
(el manifiesto se mantiene por si algún día lo hace), y el control mueve una flecha (§12.1).
**Para el uso diario en el Fire TV se recomienda la app Android** (§16.1): ícono propio, pantalla completa y D-pad real.

### 16.1 App Android para instalación lateral — `firetv-app/`

Para tener ícono en la pantalla de inicio **y navegación real con el D-pad** (en Silk las teclas no llegan,
§12.1), existe `firetv-app/`: un proyecto Android mínimo (Java, sin dependencias, AGP 8.5.2 / Gradle 8.7,
`minSdk 22`, `targetSdk 34`, paquete `mx.dotir.tv`) con una sola `Activity` que abre
`https://carloschee.github.io/dotir2/silk/` en un `WebView` a pantalla completa.

- **No empaqueta el sitio**: lo carga. Lo publicado en GitHub Pages se ve en la app sin reinstalar; el service
  worker y la descarga automática funcionan igual (con su propia caché, separada de la de Silk).
- **WebView configurado**: JavaScript, DOM storage, `setMediaPlaybackRequiresUserGesture(false)`,
  `FLAG_KEEP_SCREEN_ON`, pantalla completa inmersiva, UA con sufijo `DotirTV/1.0`, enlaces a otros sitios ignorados.
- **Teclas**: el D-pad y ⏯ ⏪ ⏩ pasan a la página (las maneja `silk/core/tv.js`). **Atrás** lo intercepta la
  `Activity` y ejecuta JS: en el menú de Dótir → `finish()` (sale de la app); en un módulo o modal → envía
  `Escape` a la página (`tv.js` cierra el modal o vuelve al menú); fuera de Dótir (diagnóstico) → página anterior.
  **☰ Menú** abre `diagnostico.html`.
- **Fire TV**: `LEANBACK_LAUNCHER`, `android:banner` 320×180 (`res/drawable-xhdpi/banner.png`), íconos `mipmap-*`
  generados desde `assets/img/icon-512.png`, `touchscreen` y `leanback` no requeridos.
- **Pausa al salir**: `silk/index.html` pausa música y video en `visibilitychange → hidden` (botón Inicio).
- **Compilar e instalar**: pasos completos en `firetv-app/LEEME.md` (Android Studio → *Build APK(s)*;
  opciones de desarrollador del Fire TV; `adb connect <IP>:5555` + `adb install -r …apk`, o la app *Downloader*).
- **Firma**: clave de depuración de Android Studio; para actualizar hay que usar la misma (misma PC o respaldo
  de `%USERPROFILE%\.android\debug.keystore`) y subir `versionCode`.
- **Compilado** en la PC de desarrollo por línea de comandos (JDK 17 en `%LOCALAPPDATA%\Programs\jdk-17`, SDK en
  `%LOCALAPPDATA%\Android\Sdk`, `gradlew.bat assembleDebug`, 41 s): `app-debug.apk` de 139 KB, `mx.dotir.tv` 1.0,
  minSdk 22 / target 34, `leanback-launchable` con banner, firmado con la clave de depuración
  (`%USERPROFILE%\.android\debug.keystore`, respaldarla para poder actualizar).
- **Instalado y probado en el Fire TV Stick** (29-nov-2026) con `adb connect 192.168.1.69:5555` + `adb install -r`,
  enviando teclas con `adb shell input keyevent` y capturando con `screencap`:

  | Prueba | Resultado |
  |---|---|
  | WebView del sistema | Amazon WebView 138 (`…7204.244`), UA con `wv` y `DotirTV/1.0`; compatible |
  | Pantalla | 960×540 px CSS, sin barra de navegador |
  | D-pad | flechas y OK llegan como teclas: → mueve el recuadro a Multimedia, OK la abre, ↓ recorre la lista |
  | ⏯ ⏪ ⏩ | llegan a la página como teclas (diagnóstico en la app) |
  | Video | OK lo reproduce; el sistema reporta el reproductor de la app en `started` (`dumpsys audio`). `screencap` muestra negro el escenario porque el video va en una capa de hardware |
  | Atrás | 1.º: de Multimedia al menú; 2.º (en el menú): cierra la app y vuelve al inicio del Fire TV |
  | Inicio | el reproductor pasa a `stopped` (pausa al ocultarse) |
  | ☰ | abre `diagnostico.html`; Atrás regresa a Dótir |

  Pendiente de confirmar a simple vista: que ⏯ pause el video (la tecla llega, pero `dumpsys audio` no es
  concluyente porque la pista de audio de Chromium puede seguir "started" en pausa).

### 16.2 Amazon Appstore
No se publicará. Si algún día se quisiera, el mismo `.apk` (firmado con una clave de publicación) es la base;
revisar los requisitos vigentes de Amazon para apps de Fire TV.
