plugins {
    id("com.android.application")
}

android {
    namespace = "mx.dotir.tv"
    compileSdk = 34

    defaultConfig {
        applicationId = "mx.dotir.tv"
        minSdk = 22          // Fire OS 5 en adelante (el Fire TV Stick 3ª gen. usa Fire OS 7 = API 28)
        targetSdk = 34
        versionCode = 2      // súbelo (2, 3, …) en cada versión nueva que instales encima
        versionName = "1.1"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Para instalación lateral basta la firma de depuración de Android Studio.
            // IMPORTANTE: para actualizar la app instalada hay que firmar con la MISMA clave;
            // compila siempre desde la misma computadora (o crea una clave propia, ver LEEME.md).
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
