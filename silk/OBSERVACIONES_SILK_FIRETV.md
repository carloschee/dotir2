# Observaciones para Dótir 2 · Silk / Fire TV (versión Memorama + Multimedia)

> Revisión del `silk/DOCUMENTO_TECNICO.md` (estado al 29-nov-2026) y de las capturas en `/silk_pre`.
> Contexto: la versión en proceso tendrá **solo Memorama y Multimedia**. Uso **guiado por un adulto** con el control remoto.

## Dispositivos objetivo (son dos)

| | Fire TV Stick 3ª gen (2021) | Fire TV Stick HD (2026) |
|---|---|---|
| Uso | Dedicado a la niña | Uso común |
| Sistema | Fire OS 7 (base Android 9), 1 GB RAM, 8 GB eMMC | **Vega OS** (Linux, no Android) |
| Contenedor | **APK con WebView ya generado** (sideload por adb o Downloader) | Silk, o app **Vega WebView** (React Native para Vega) instalada con cuenta Amazon Developer + Vega CLI |
| Navegador | Silk (Chromium) | Navegador de Vega (confirmar que sea Silk y su versión de Chromium) |

- **Una sola base**: `/silk/` es la misma PWA para los dos dispositivos y los dos contenedores. Los contenedores solo cargan la URL; no meter lógica de la app en ellos.
- Confirmar en **ambos** que Chromium sea **≥ 85** (`?.` y `??=` en `core/`).
- `tv.js` debe aceptar los códigos de tecla de **los dos** sistemas (pueden diferir en Atrás, ☰ y botones de medios).
- Los APK no corren en Vega. Para el Stick HD solo hay dos opciones: Silk o app Vega.

### Revisión del APK (Stick 2021)
- `intent-filter` con categoría `LEANBACK_LAUNCHER` y `android:banner` 320×180 (sin eso no aparece en el inicio).
- La Activity **no se cierra con Atrás**: reenvía la tecla a la página (por ejemplo `evaluateJavascript` que dispare Escape) y deja que `tv.js` decida.
- WebView: `javaScriptEnabled`, `domStorageEnabled`, `setMediaPlaybackRequiresUserGesture(false)`.
- `FLAG_KEEP_SCREEN_ON` (evita el protector de pantalla).
- Pantalla completa inmersiva y foco inicial en el WebView.

### Decisión pendiente: app Vega para el Stick HD
- Motivo para hacerla: Silk pierde espacio de pantalla por su interfaz.
- **Primero probar la Fullscreen API en Silk** (§4, punto 11). Si funciona y se mantiene, la app Vega no es necesaria.
- Si se hace la app Vega:
  - El ID del paquete no puede empezar con `com.amazon`.
  - Atrás y las teclas se manejan en React Native y se pasan a la página con `injectJavaScript`.
  - Riesgo no documentado: no se sabe si la app sigue instalada al desactivar el modo desarrollador o después de una actualización del sistema.

---

## 1. Correcciones visibles en las capturas

### 1.1 Foco de las cartas del Memorama casi invisible (prioridad alta)
- En `cap-juego.png` y `cap-acierto.png` la carta enfocada muestra un **halo gris verdoso tenue**, no el contorno amarillo `#FFD60A` de 4 px que usan el modal de temas y Multimedia.
- Sobre el dorso rojo con textura se pierde; a 3 m de distancia será peor.
- Probable causa: una regla de `.mem-carta` (en `memorama-silk.js` o en el CSS del shell) que pisa a `html.tv :focus`, o un `outline-offset: -4px` combinado con `overflow` o `border-radius` que recorta el contorno.
- **Pedido**: unificar el foco de `.mem-carta` con el del resto (amarillo `#FFD60A`, grueso, con halo) y, opcionalmente, un `transform: scale(1.05)` en la carta enfocada. Hay que verificar que el escalado no cambie `offsetWidth/Height` ni afecte la navegación espacial.

### 1.2 Huecos de cartas encontradas
- Las cartas encontradas desaparecen visualmente. Para TV está bien.
- **Verificar** que la navegación espacial salte el hueco en las cuatro direcciones (por ejemplo, de una fila a otra cuando la carta directamente arriba o abajo ya no está) y que nunca quede el foco en `body`.

### 1.3 Multimedia
- Sin cambios necesarios. El mosaico cortado al final del cintillo sirve como pista de desplazamiento.

---

## 2. Riesgos a validar en el dispositivo real

| # | Riesgo | Qué hacer |
|---|---|---|
| 1 | **Cursor virtual de Silk**: el D-pad podría mover el cursor de Silk en lugar de entregar flechas a la página | Validar primero que nada (ver §4). Si ocurre, documentar en pantalla cómo alternar con ☰ |
| 2 | **Almacenamiento**: "Descargar todo" incluye videos; 8 GB de eMMC, cuota de Silk desconocida. Amazon advierte que las escrituras excesivas por caché de medios desgastan la eMMC y pueden dañar el dispositivo | Separar en **"Descargar juegos"** (shell, JSON, imágenes, mp3 del memorama) y **"Descargar videos"** (opcional). Mostrar uso y cuota con `navigator.storage.estimate()`. Manejar `QuotaExceededError` sin dejar la caché a medias |
| 3 | **Visualizador de barras**: si usa `createMediaElementSource` + `AnalyserNode`, en algunos Chromium de TV silencia o desincroniza el audio | Detectar fallo (audio en silencio o `AudioContext` en `suspended`) y tener un respaldo sin visualizador (animación falsa o carátula estática). Considerar un interruptor en Ajustes |
| 4 | **Protector de pantalla de Fire TV** durante audio largo sin interacción | Probar si Wake Lock API existe en Silk y si el video silencioso de respaldo lo evita. Si no, aceptar la limitación y documentarla |
| 5 | **Salir de la app**: `history.go` + `window.close()` muy probablemente no cierran Silk | Quitar el aviso "Presiona Atrás otra vez para salir". En el menú, Atrás no hace nada (o muestra "Usa el botón Inicio del control"). El botón Inicio del Fire TV ya sale |
| 6 | **Rendimiento con 1 GB de RAM** | Mantener la precarga actual (9 imágenes + 18 mp3 como blobs). Revocar los `objectURL` al cambiar de tema y en `destroy()`. Videos en 720p H.264 con `-movflags +faststart` |

---

## 3. Ajustes derivados del recorte a dos módulos

- Retirar de `MODULE_REGISTRY`, `UI_IMGS`, `TV_AUTOFOCO`, `clicables`, `modales` y del CSS del shell todo lo de **Comunicador, Temporizador y Libros**. Eso elimina:
  - los overrides CSS de §8 del documento técnico (y su acoplamiento con ids de módulos compartidos),
  - el problema de pdf.js sin conexión,
  - el texto "Toca para configurar" y el error de `&#11088;` del Comunicador.
- `buildCache` de "Descargar todo": quitar pictogramas del SAAC y PDFs de Libros.
- Menú: con 2 módulos (+ Ajustes) el menú 3×2 queda con huecos. Rediseñar a **3 mosaicos grandes en una fila** (o 2 grandes + Ajustes más pequeño).
- **Pendiente de decisión del usuario**: si se mantienen **Ajustes y el PIN**. Si Ajustes se elimina, el idioma del memorama (`dotir2-mem-idiomas`) necesita otro lugar (por ejemplo, un selector en el modal de temas). No implementar hasta confirmar.
- Actualizar `DOCUMENTO_TECNICO.md` al terminar (estructura, registro de módulos, §8, §13).

---

## 4. Página de diagnóstico (hacer antes de seguir puliendo)

Crear `silk/diagnostico.html`: un solo archivo, sin dependencias, modo oscuro, texto grande legible en TV y sin `?.` ni `??=`, para que cargue aun en Silk antiguo. Se abre en Silk desde el Stick y muestra:

1. **Entorno**: `navigator.userAgent`, versión de Chromium extraída del UA, `window.innerWidth/innerHeight`, `devicePixelRatio`.
2. **Teclas**: registro en vivo de cada `keydown`/`keyup` con `key`, `code`, `keyCode` y tiempo. Pedir en pantalla que se presionen: flechas, OK, Atrás, ☰, ⏯, ⏪, ⏩. Indicar con ✓ cuáles llegaron. Registrar también `popstate` (para el botón Atrás físico).
3. **Cursor virtual**: indicar si las flechas llegan como `keydown` o si en cambio hay `mousemove`/`pointermove`.
4. **Audio**: botón (activado con OK) que reproduce un mp3 de `silk/audio/es/` y reporta éxito o error de `play()`.
5. **Video**: reproducir un video corto del catálogo y reportar `canPlayType` para H.264, HEVC y VP9.
6. **Web Audio**: probar `createMediaElementSource` + `AnalyserNode` sobre el mp3 y reportar si se sigue oyendo y si el analizador devuelve datos distintos de cero.
7. **Almacenamiento**: `navigator.storage.estimate()` (uso y cuota), disponibilidad de Cache API, `localStorage` y si el service worker está registrado y controlando la página.
8. **Wake Lock**: `'wakeLock' in navigator` e intento de `request('screen')` con el resultado.
9. **Funciones CSS/JS**: soporte de `gap` en flexbox, `inset`, `backdrop-filter`, `AbortSignal.timeout`, `requestAnimationFrame` (contar cuadros en 1 s).
10. **Pantalla completa** (decide si hace falta la app Vega):
    - Botón que, al pulsar OK, llama `document.documentElement.requestFullscreen()` (con respaldo `webkitRequestFullscreen`) y reporta éxito o el error.
    - Medir `innerWidth`/`innerHeight` y `screen.width`/`screen.height` **antes y después**, para cuantificar el espacio que ocupa la interfaz del navegador.
    - Registrar `fullscreenchange` con marca de tiempo: si Atrás saca de pantalla completa, si la página recibe esa tecla Atrás (keydown o `popstate`) y si la pantalla completa se cae sola con el tiempo, al reproducir video o al aparecer el menú ☰.
    - Probar volver a pedir pantalla completa con el siguiente OK después de que se cierre.
    - Reportar `matchMedia('(display-mode: fullscreen)').matches` y `document.fullscreenElement`.
11. Botón **"Copiar resultados"** o un bloque de texto final fácil de fotografiar con el celular.

**Correr el diagnóstico en tres entornos**: Silk del Stick 2021, APK del Stick 2021 y Silk del Stick HD 2026. Incluir en el encabezado del reporte cuál es cuál (detectar WebView del APK por User-Agent o por un parámetro `?contenedor=apk`).

Con el resultado se confirman o descartan los riesgos de §2.

### Si la pantalla completa funciona en Silk, integrarla a la app
- El primer OK en el menú de Dótir pide pantalla completa (sin aviso visible).
- En `fullscreenchange`, si se salió, volver a pedirla en el siguiente OK.
- Considerar que Atrás puede consumirse al salir de pantalla completa sin llegar a `tv.js`; no debe dejar la navegación en un estado incoherente.
- Ajustar el layout con `document.fullscreenElement` o `@media (display-mode: fullscreen)`.
- Recordar al usuario revisar en Silk la opción **"Calibrar tamaño de pantalla"**, que también puede recortar el área útil.

---

## 5. Orden sugerido

1. Página de diagnóstico (§4) → probar en los tres entornos (Silk 2021, APK 2021, Silk 2026).
1b. Según el resultado de pantalla completa en el Stick HD: integrarla en la PWA o hacer la app Vega WebView.
2. Foco de cartas (§1.1).
3. Recorte a dos módulos y menú nuevo (§3), según la decisión sobre Ajustes y PIN.
4. División de descargas y cuota (§2.2).
5. Ajustes según el diagnóstico: visualizador, salida y protector de pantalla (§2.3 a §2.5).
6. Actualizar `DOCUMENTO_TECNICO.md`.
