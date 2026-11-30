// Proyecto raíz: solo declara el plugin de Android. La app no usa Kotlin ni AndroidX
// (una sola Activity en Java con el WebView del sistema), para que compile rápido y sin dependencias.
plugins {
    id("com.android.application") version "8.5.2" apply false
}
