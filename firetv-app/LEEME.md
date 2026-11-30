# Dótir para Fire TV (app Android, instalación lateral)

App mínima que abre `https://carloschee.github.io/dotir2/silk/` a pantalla completa dentro de un `WebView`.
Probada en un Fire TV Stick 3ª gen. (Fire OS 7, Amazon WebView 138): D-pad, OK, ⏯ ⏪ ⏩, Atrás y video funcionan
(detalle en `silk/DOCUMENTO_TECNICO.md` §16.1).
No contiene el juego: **carga el sitio**. Cualquier cambio que publiques en GitHub Pages aparece en la app
sin reinstalarla. Solo hay que recompilar si cambias este proyecto (URL, ícono, nombre, comportamiento de teclas).

## Qué gana frente a abrirlo en Silk

| | Silk | Esta app |
|---|---|---|
| Ícono en la pantalla de inicio del Fire TV | no (favoritos de Silk) | sí |
| Barra del navegador | ocupa 60 px | no hay: pantalla completa (960×540 px CSS) |
| Control remoto | flecha de cursor (las teclas no llegan a la página) | **D-pad real**: flechas mueven el recuadro amarillo, OK elige, ⏯ ⏪ ⏩ funcionan |
| Atrás en el menú | muestra "usa el botón Inicio" | sale de la app |
| Pantalla encendida | Wake Lock de la página | además `FLAG_KEEP_SCREEN_ON` |

Teclas en la app: **Atrás** cierra ventanas / regresa al menú y, en el menú, sale. **☰ Menú** abre
`diagnostico.html` (Atrás regresa a Dótir).

## Estructura

```
firetv-app/
├── settings.gradle.kts, build.gradle.kts, gradle.properties
├── gradlew, gradlew.bat, gradle/wrapper/      (Gradle 8.7; gradlew lo descarga solo)
└── app/
    ├── build.gradle.kts                       (AGP 8.5.2, minSdk 22, targetSdk 34, sin dependencias)
    └── src/main/
        ├── AndroidManifest.xml                (LEANBACK_LAUNCHER, banner, sin táctil requerido)
        ├── java/mx/dotir/tv/MainActivity.java (WebView + teclas Atrás/Menú)
        └── res/  mipmap-*/ic_launcher.png, drawable-xhdpi/banner.png (320×180), values/strings.xml
```

## 1. Compilar el `.apk`

### Opción A: línea de comandos (así está configurada esta PC)

Herramientas instaladas en carpetas del usuario (sin permisos de administrador):

| Herramienta | Ruta |
|---|---|
| JDK 17 (Microsoft OpenJDK) | `%LOCALAPPDATA%\Programs\jdk-17` |
| Android SDK (cmdline-tools, platform 34, build-tools 34.0.0, platform-tools) | `%LOCALAPPDATA%\Android\Sdk` |
| Gradle | lo baja `gradlew` la primera vez (`%USERPROFILE%\.gradle`) |

`firetv-app/local.properties` (local, no va al repo) indica la ruta del SDK:
`sdk.dir=C:\\Users\\<usuario>\\AppData\\Local\\Android\\Sdk`

```powershell
cd firetv-app
$env:JAVA_HOME = "$env:LOCALAPPDATA\Programs\jdk-17"
.\gradlew.bat assembleDebug
# → app\build\outputs\apk\debug\app-debug.apk
```

En otra PC: instalar el JDK 17 y las *command-line tools* de Android, aceptar licencias con
`sdkmanager --licenses` e instalar `"platforms;android-34" "build-tools;34.0.0" "platform-tools"`; crear
`local.properties` con `sdk.dir` y ejecutar `gradlew.bat assembleDebug`.

### Opción B: Android Studio

1. Instala **Android Studio** (incluye Java y el SDK de Android): https://developer.android.com/studio
2. *File → Open…* y elige la carpeta `firetv-app`. Espera a que termine "Gradle sync" (la primera vez descarga
   Gradle, el plugin de Android y el SDK 34; si pide aceptar licencias, acéptalas).
3. *Build → Build App Bundle(s) / APK(s) → Build APK(s)*.
4. Al terminar, "locate" abre la carpeta del archivo:
   `firetv-app/app/build/outputs/apk/debug/app-debug.apk`

> Firma: Android Studio firma con una clave de depuración guardada en tu PC
> (`%USERPROFILE%\.android\debug.keystore`). Para **actualizar** la app ya instalada hay que firmar con la misma
> clave: compila siempre en la misma PC o respalda ese archivo. Si cambias de clave, desinstala la anterior primero.

## 2. Preparar el Fire TV (una vez)

1. *Configuración → Mi Fire TV → Acerca de* → presiona **OK 7 veces** sobre el nombre del dispositivo
   ("Fire TV Stick") hasta que diga que ya eres desarrollador.
2. Regresa a *Mi Fire TV → Opciones para desarrolladores*:
   - **Depuración ADB: Activada** (para instalar desde la PC).
   - **Instalar apps desconocidas / Apps de origen desconocido**: actívalo (para la app *Downloader*, si usas el método B).
3. Anota la IP: *Mi Fire TV → Acerca de → Red* (p. ej. `192.168.1.50`). La PC y el Fire TV deben estar en la misma red wifi.

## 3A. Instalar desde la PC con ADB (recomendado: ya tienes `adb` instalado)

```powershell
adb connect 192.168.1.50:5555
```
En la TV aparece *"¿Permitir depuración USB?"* → marca *Permitir siempre desde esta computadora* → **Aceptar**.
Si la primera vez dice `unauthorized`, acepta el aviso en la TV y repite el `connect`.

```powershell
adb install -r "firetv-app\app\build\outputs\apk\debug\app-debug.apk"
adb shell am start -n mx.dotir.tv/.MainActivity      # opcional: abrirla ya
adb disconnect
```

`-r` reemplaza la versión instalada conservando sus datos (descargas, idioma). La app aparece en
*Inicio → Tus apps y juegos* (al final de la lista); mantén ☰ sobre ella para moverla al principio.

## 3B. Instalar sin PC conectada, con la app "Downloader"

1. En el Fire TV instala **Downloader** (de AFTVnews) desde la tienda de Amazon.
2. En *Opciones para desarrolladores → Instalar apps desconocidas* activa **Downloader**.
3. Sube el `.apk` a una dirección accesible, por ejemplo una *Release* de GitHub, o súbelo al repo como
   `firetv-app/dotir-tv.apk` (quedaría en `https://carloschee.github.io/dotir2/firetv-app/dotir-tv.apk`).
4. En Downloader escribe esa URL → descarga → **Instalar**. Después puedes borrar el `.apk` descargado.

## Actualizar

- **Contenido / diseño de Dótir**: no hace falta reinstalar; se publica en GitHub Pages y la app lo carga.
- **Este proyecto** (Java, ícono, URL): sube `versionCode` en `app/build.gradle.kts` (2, 3, …), recompila y repite 3A o 3B.

## Comprobar dentro de la app

Presiona **☰** para abrir el diagnóstico *dentro del WebView* (su versión de Chromium puede ser distinta de la
de Silk). Revisa sobre todo: versión de Chromium **≥ 85** (si no, Dótir no carga), que las **flechas y OK sí
aparezcan como teclas** (sección 2) y que el audio suene.

## Desinstalar

*Configuración → Aplicaciones → Administrar aplicaciones instaladas → Dótir → Desinstalar*,
o `adb uninstall mx.dotir.tv`.
