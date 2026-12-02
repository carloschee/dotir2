package mx.dotir.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Dótir para Fire TV: abre la versión /silk/ del sitio a pantalla completa en un WebView.
 *
 * Diferencias con abrirlo en Silk:
 *  - No hay barra del navegador: la página usa toda la pantalla (960×540 px CSS).
 *  - El D-pad del control llega a la página como teclas (flechas, OK, ⏯ ⏪ ⏩), así que
 *    funciona la navegación con recuadro amarillo de silk/core/tv.js, sin flecha de cursor.
 *  - Atrás: cierra ventanas / regresa al menú dentro de Dótir; en el menú sale de la app.
 *  - Menú (☰): abre silk/diagnostico.html (Atrás regresa a Dótir).
 *  - La pantalla no se apaga mientras la app está abierta.
 */
public class MainActivity extends Activity {

    private static final String URL_APP  = "https://carloschee.github.io/dotir2/silk/";
    private static final String URL_DIAG = URL_APP + "diagnostico.html";
    private static final String VERSION  = "1.1";   // mantener igual a versionName de app/build.gradle.kts

    /**
     * Botón Atrás. Devuelve:
     *  'salir'     → estamos en el menú de Dótir: cerrar la app.
     *  'historial' → no es Dótir (p. ej. el diagnóstico): volver a la página anterior.
     *  'ok'        → se envió Escape a la página y silk/core/tv.js lo maneja
     *                (cierra el modal abierto o regresa al menú).
     */
    private static final String JS_ATRAS =
        "(function(){" +
        "  var b = document.body;" +
        "  if (!b || !window.DotirApp) return 'historial';" +
        "  if (b.classList.contains('en-menu') && !document.querySelector('.dotir-modal-overlay')) return 'salir';" +
        "  var e = new KeyboardEvent('keydown', {key:'Escape', code:'Escape', keyCode:27, bubbles:true, cancelable:true});" +
        "  (document.activeElement || b).dispatchEvent(e);" +
        "  return 'ok';" +
        "})()";

    private WebView web;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN
                | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Ni la ventana ni el WebView llevan fondo: el WebView de Amazon dibuja el <video> en
        // una capa de hardware DETRÁS de la ventana y le abre un hueco a la página; cualquier
        // fondo opaco aquí tapaba ese hueco y el video se veía negro. El color lo pone la página.
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        setContentView(web);
        ocultarBarras();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);                    // localStorage (idioma, visualizador, descarga)
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);    // nombres del memorama y música sin gesto previo
        s.setCacheMode(WebSettings.LOAD_DEFAULT);        // el service worker maneja el uso sin internet
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setUserAgentString(s.getUserAgentString() + " DotirTV/" + VERSION);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Todo se queda dentro de la app; los enlaces a otros sitios se ignoran.
                Uri u = request.getUrl();
                return u == null || !"carloschee.github.io".equals(u.getHost());
            }
        });

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(URL_APP);
        }
        web.requestFocus();
    }

    private void ocultarBarras() {
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();

        if (code == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) atras();
            return true;   // consumir también ACTION_DOWN para que Android no cierre la app
        }
        if (code == KeyEvent.KEYCODE_MENU) {
            if (event.getAction() == KeyEvent.ACTION_UP) web.loadUrl(URL_DIAG);
            return true;
        }
        // Flechas, OK y teclas multimedia pasan al WebView (llegan a la página como keydown/keyup)
        return super.dispatchKeyEvent(event);
    }

    private void atras() {
        web.evaluateJavascript(JS_ATRAS, valor -> {
            if ("\"salir\"".equals(valor)) {
                finish();
            } else if ("\"historial\"".equals(valor) || valor == null || "null".equals(valor)) {
                if (web.canGoBack()) web.goBack(); else web.loadUrl(URL_APP);
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        ocultarBarras();
    }

    @Override
    protected void onPause() {
        // La página pausa música y video al quedar oculta (visibilitychange en silk/index.html)
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
