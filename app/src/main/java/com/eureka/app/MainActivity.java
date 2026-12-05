package com.eureka.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.WindowManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.speech.tts.TextToSpeech;
import java.util.Locale;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Point;
import android.graphics.Rect;
import org.json.JSONObject;
import com.google.android.gms.tasks.OnFailureListener;
import com.google.android.gms.tasks.OnSuccessListener;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.ArrayList;
import org.json.JSONArray;
import android.content.ClipData;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * EUREKA: contenedor nativo de la app web.
 * La app se sirve desde assets/ bajo un origen https propio (así localStorage,
 * IndexedDB y el portapapeles funcionan igual que en el navegador).
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int REQ_FILE = 1001;
    private static final int REQ_PERM = 1002;
    private static final int REQ_CAM = 1003;
    private PermissionRequest camPendiente;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private JSONArray pendingFiles = new JSONArray();
    private boolean pageLoaded = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#050506"));
        // cámara nativa DETRÁS de la página (como el APK de Pesaje): la página se vuelve transparente encima
        android.widget.FrameLayout raiz = new android.widget.FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);
        android.view.TextureView tvCam = new android.view.TextureView(this);
        tvCam.setVisibility(View.GONE);
        raiz.addView(tvCam, new android.widget.FrameLayout.LayoutParams(-1, -1));
        raiz.addView(web, new android.widget.FrameLayout.LayoutParams(-1, -1));
        setContentView(raiz);
        camara = new CamaraNativa(this, tvCam, new CamaraNativa.Eventos() {
            public void evento(final String tipo, final String json) {
                runOnUiThread(new Runnable() { public void run() {
                    web.evaluateJavascript("window.__ekCamEv && window.__ekCamEv(" + JSONObject.quote(tipo) + "," + json + ")", null);
                } });
            }
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

        web.addJavascriptInterface(new Bridge(), "EurekaAndroid");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return serveAsset(u.getPath());
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                Uri u = Uri.parse(url);
                if (HOST.equals(u.getHost())) return false;
                openExternal(u);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageLoaded = true;
                notifyFiles();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                return showFileChooser(callback, params);
            }

            // Cámara dentro de la página (Pesaje por fotos)
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        boolean video = false;
                        for (String r : request.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) video = true;
                        if (!video) { request.deny(); return; }
                        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                        } else {
                            camPendiente = request;
                            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM);
                        }
                    }
                });
            }
        });

        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String ua, String cd, String mime, long len) {
                if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                    openExternal(Uri.parse(url));
                }
            }
        });

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            handleIntent(getIntent());
            web.loadUrl(START_URL);
        }
    }

    // ---------- PDF / fotos recibidos desde otras apps ----------

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
        notifyFiles();
    }

    private void handleIntent(Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        List<Uri> uris = new ArrayList<Uri>();
        String action = intent.getAction();
        try {
            if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
                uris.add(intent.getData());
            } else if (Intent.ACTION_SEND.equals(action)) {
                Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) uris.add(u);
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) uris.addAll(list);
            }
        } catch (Exception ignored) {}
        int n = 0;
        for (Uri u : uris) {
            if (n >= 10) break;
            try {
                JSONObject o = new JSONObject();
                String mime = getContentResolver().getType(u);
                if (mime == null) mime = intent.getType();
                String name = displayName(u);
                if (mime == null || mime.contains("*")) {
                    mime = name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/jpeg";
                }
                o.put("name", name);
                o.put("mime", mime);
                o.put("b64", Base64.encodeToString(readAll(u), Base64.NO_WRAP));
                pendingFiles.put(o);
                n++;
            } catch (Exception e) {
                Toast.makeText(this, "No se pudo abrir el archivo", Toast.LENGTH_SHORT).show();
            }
        }
    }

    private String displayName(Uri u) {
        String name = null;
        try {
            Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null) {
                if (c.moveToFirst()) name = c.getString(0);
                c.close();
            }
        } catch (Exception ignored) {}
        if (name == null) name = u.getLastPathSegment();
        if (name == null) name = "guia.pdf";
        if (name.contains("/")) name = name.substring(name.lastIndexOf('/') + 1);
        return name;
    }

    private byte[] readAll(Uri u) throws Exception {
        InputStream in = getContentResolver().openInputStream(u);
        if (in == null) throw new Exception("sin datos");
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int r;
        while ((r = in.read(buf)) > 0) bo.write(buf, 0, r);
        in.close();
        return bo.toByteArray();
    }

    private void notifyFiles() {
        if (!pageLoaded || pendingFiles.length() == 0) return;
        web.evaluateJavascript("window.ekNativeFiles && window.ekNativeFiles()", null);
    }

    // ---------- Assets ----------

    private static final Map<String, String> MIME = new HashMap<String, String>();
    static {
        MIME.put("html", "text/html");
        MIME.put("js", "application/javascript");
        MIME.put("mjs", "application/javascript");
        MIME.put("css", "text/css");
        MIME.put("json", "application/json");
        MIME.put("woff2", "font/woff2");
        MIME.put("woff", "font/woff");
        MIME.put("ttf", "font/ttf");
        MIME.put("png", "image/png");
        MIME.put("jpg", "image/jpeg");
        MIME.put("jpeg", "image/jpeg");
        MIME.put("svg", "image/svg+xml");
        MIME.put("webp", "image/webp");
        MIME.put("ico", "image/x-icon");
        MIME.put("wasm", "application/wasm");
    }

    private WebResourceResponse serveAsset(String path) {
        if (path == null || path.equals("") || path.equals("/")) path = "/index.html";
        String p = path.startsWith("/") ? path.substring(1) : path;
        String ext = p.contains(".") ? p.substring(p.lastIndexOf('.') + 1).toLowerCase() : "";
        String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-cache");
        try {
            InputStream in = getAssets().open(p);
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", headers,
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    private void openExternal(Uri u) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, u);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No hay una app para abrir este enlace", Toast.LENGTH_SHORT).show();
        }
    }

    // ---------- Selección de archivos / cámara ----------

    private boolean showFileChooser(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = callback;
        cameraUri = null;

        String[] accept = params.getAcceptTypes();
        boolean images = false, pdf = false, other = false;
        if (accept != null) {
            for (String a0 : accept) {
                for (String a : a0.split(",")) {
                    a = a.trim().toLowerCase();
                    if (a.length() == 0) continue;
                    if (a.startsWith("image/")) images = true;
                    else if (a.equals("application/pdf") || a.equals(".pdf")) pdf = true;
                    else other = true;
                }
            }
        }

        Intent get = new Intent(Intent.ACTION_GET_CONTENT);
        get.addCategory(Intent.CATEGORY_OPENABLE);
        if (images && !pdf && !other) get.setType("image/*");
        else if (pdf && !images && !other) get.setType("application/pdf");
        else get.setType("*/*");
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
            get.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }

        Intent camera = null;
        if (images) camera = buildCameraIntent();

        try {
            if (camera != null && params.isCaptureEnabled()) {
                startActivityForResult(camera, REQ_FILE);
            } else {
                Intent chooser = Intent.createChooser(get, "Seleccionar archivo");
                if (camera != null) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                startActivityForResult(chooser, REQ_FILE);
            }
        } catch (ActivityNotFoundException e) {
            fileCallback.onReceiveValue(null);
            fileCallback = null;
            return false;
        }
        return true;
    }

    private Intent buildCameraIntent() {
        try {
            // con el permiso CAMERA declarado, la cámara del sistema solo abre si ya se concedió
            if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_PERM);
                return null;
            }
            Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            if (cam.resolveActivity(getPackageManager()) == null) return null;
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.Images.Media.DISPLAY_NAME, "eureka_" + System.currentTimeMillis() + ".jpg");
            cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            if (Build.VERSION.SDK_INT >= 29) cv.put("relative_path", "Pictures/EUREKA");
            cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
            if (cameraUri == null) return null;
            cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            return cam;
        } catch (Exception e) {
            cameraUri = null;
            return null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQ_FILE) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        Uri[] result = null;
        boolean usedCamera = false;
        if (resultCode == RESULT_OK) {
            List<Uri> list = new ArrayList<Uri>();
            if (data != null && data.getClipData() != null) {
                for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                    list.add(data.getClipData().getItemAt(i).getUri());
                }
            } else if (data != null && data.getData() != null) {
                list.add(data.getData());
            }
            if (list.isEmpty() && cameraUri != null) {
                list.add(cameraUri);
                usedCamera = true;
            }
            if (!list.isEmpty()) result = list.toArray(new Uri[0]);
        }
        if (cameraUri != null && !usedCamera) {
            try { getContentResolver().delete(cameraUri, null, null); } catch (Exception ignored) {}
        }
        cameraUri = null;
        if (fileCallback != null) fileCallback.onReceiveValue(result);
        fileCallback = null;
    }

    // ---------- Descargas (PDF, Excel, JSON...) ----------

    private CamaraNativa camara;
    private static final int REQ_CAMNAT = 1004;
    private void camaraIniciar() {
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMNAT); return;
        }
        runOnUiThread(new Runnable() { public void run() { web.setBackgroundColor(Color.TRANSPARENT); } });
        camara.iniciar();
    }

    private void camEv(final String tipo, final String json) {
        runOnUiThread(new Runnable() { public void run() {
            web.evaluateJavascript("window.__ekCamEv && window.__ekCamEv(" + JSONObject.quote(tipo) + "," + json + ")", null);
        } });
    }

    private TextRecognizer lectorTexto;
    private synchronized TextRecognizer lector() {
        if (lectorTexto == null) {
            com.google.mlkit.common.sdkinternal.MlKitContext.initializeIfNeeded(getApplicationContext());
            lectorTexto = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        }
        return lectorTexto;
    }
    private void ocrResponder(final String id, final String json) {
        runOnUiThread(new Runnable() { public void run() {
            web.evaluateJavascript("window.__ekOcrRes && window.__ekOcrRes(" + JSONObject.quote(id) + "," + json + ")", null);
        } });
    }

    private TextToSpeech tts; private boolean ttsListo = false; private String ttsPend = null;
    private void hablarNativo(final String t){
        runOnUiThread(new Runnable(){ public void run(){
            if (tts == null) {
                ttsPend = t;
                tts = new TextToSpeech(MainActivity.this, new TextToSpeech.OnInitListener(){ public void onInit(int st){
                    if (st == TextToSpeech.SUCCESS) {
                        ttsListo = true;
                        try { int r = tts.setLanguage(new Locale("es", "PE")); if (r < 0) tts.setLanguage(new Locale("es")); } catch (Exception e) {}
                        if (ttsPend != null) { tts.speak(ttsPend, TextToSpeech.QUEUE_FLUSH, null); ttsPend = null; }
                    }
                }});
            } else if (ttsListo) tts.speak(t, TextToSpeech.QUEUE_FLUSH, null);
            else ttsPend = t;
        }});
    }
    private class Bridge {
        @JavascriptInterface
        public void hablar(String t) { hablarNativo(t); }

        @JavascriptInterface
        public String saveFile(String name, String mime, String base64) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (name == null || name.trim().length() == 0) name = "archivo";
                name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                if (mime == null || mime.length() == 0) {
                    String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase() : "";
                    mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                    if (mime == null) mime = "application/octet-stream";
                }
                Uri saved = writeToDownloads(name, mime, bytes);
                if (saved == null) return "Concede el permiso de almacenamiento y vuelve a intentarlo";
                final Uri fUri = saved;
                final String fName = name, fMime = mime;
                runOnUiThread(new Runnable() {
                    public void run() { onSaved(fName, fMime, fUri); }
                });
                return "ok";
            } catch (Exception e) {
                return "Error: " + e.getMessage();
            }
        }

        @JavascriptInterface
        public String takeSharedFiles() {
            String out = pendingFiles.toString();
            pendingFiles = new JSONArray();
            return out;
        }

        @JavascriptInterface
        public String saveFileSilent(String name, String mime, String base64) {
            try {
                Uri u = writeToDownloads(name, mime, Base64.decode(base64, Base64.DEFAULT));
                return u != null ? "ok" : "sin permiso";
            } catch (Exception e) {
                return "Error: " + e.getMessage();
            }
        }

        @JavascriptInterface
        public void shareFile(String name, String mime, String base64) {
            try {
                name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                File f = new File(ShareProvider.dir(MainActivity.this), name);
                FileOutputStream out = new FileOutputStream(f);
                out.write(Base64.decode(base64, Base64.DEFAULT));
                out.close();
                final Uri uri = Uri.parse("content://" + ShareProvider.AUTHORITY + "/" + Uri.encode(name));
                final String fMime = mime;
                runOnUiThread(new Runnable() {
                    public void run() {
                        Intent i = new Intent(Intent.ACTION_SEND);
                        i.setType(fMime);
                        i.putExtra(Intent.EXTRA_STREAM, uri);
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(i, "Enviar respaldo"));
                    }
                });
            } catch (Exception e) {
                toast("No se pudo compartir");
            }
        }

        /* Fotos del pesaje: se preparan una por una y se envían juntas (como el APK de Pesaje) */
        @JavascriptInterface
        public void shareClear() {
            File[] fs = ShareProvider.dir(MainActivity.this).listFiles();
            if (fs != null) for (File f : fs) if (f.getName().startsWith("pz_")) f.delete();
        }

        @JavascriptInterface
        public String sharePrepare(String name, String base64) {
            try {
                name = "pz_" + name.replaceAll("[\\\\/:*?\"<>|]", "_");
                FileOutputStream out = new FileOutputStream(new File(ShareProvider.dir(MainActivity.this), name));
                out.write(Base64.decode(base64, Base64.DEFAULT));
                out.close();
                return "ok";
            } catch (Exception e) {
                return "error";
            }
        }

        @JavascriptInterface
        public String shareSend(String namesJson, final String text, final String mime, final boolean whatsapp) {
            try {
                JSONArray a = new JSONArray(namesJson);
                final ArrayList<Uri> uris = new ArrayList<Uri>();
                for (int k = 0; k < a.length(); k++) {
                    String n = "pz_" + a.getString(k).replaceAll("[\\\\/:*?\"<>|]", "_");
                    uris.add(Uri.parse("content://" + ShareProvider.AUTHORITY + "/" + Uri.encode(n)));
                }
                if (uris.isEmpty()) return "vacio";
                runOnUiThread(new Runnable() {
                    public void run() {
                        Intent i = new Intent(uris.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
                        i.setType(mime == null || mime.isEmpty() ? "image/jpeg" : mime);
                        if (uris.size() > 1) i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                        else i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                        if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
                        ClipData cd = ClipData.newRawUri("", uris.get(0));
                        for (int k = 1; k < uris.size(); k++) cd.addItem(new ClipData.Item(uris.get(k)));
                        i.setClipData(cd);
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        if (whatsapp) {
                            String[] pk = {"com.whatsapp", "com.whatsapp.w4b"};
                            for (String p : pk) {
                                try {
                                    Intent w = new Intent(i); w.setPackage(p);
                                    // igual que el APK de Pesaje: un solo texto; WhatsApp lo pone en la 1.ª foto
                                    startActivity(w); return;
                                }
                                catch (ActivityNotFoundException e) { }
                            }
                        }
                        try { startActivity(Intent.createChooser(i, "Enviar fotos")); }
                        catch (Exception e) { toast("No se pudo compartir"); }
                    }
                });
                return "ok";
            } catch (Exception e) {
                return "error";
            }
        }

        @JavascriptInterface
        public void openFile(String name, String mime, String base64) {
            try {
                name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                File f = new File(ShareProvider.dir(MainActivity.this), name);
                FileOutputStream out = new FileOutputStream(f);
                out.write(Base64.decode(base64, Base64.DEFAULT));
                out.close();
                final Uri uri = Uri.parse("content://" + ShareProvider.AUTHORITY + "/" + Uri.encode(name));
                final String fMime = mime;
                runOnUiThread(new Runnable() {
                    public void run() {
                        try {
                            Intent i = new Intent(Intent.ACTION_VIEW);
                            i.setDataAndType(uri, fMime);
                            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            startActivity(Intent.createChooser(i, "Abrir con"));
                        } catch (Exception e) {
                            Toast.makeText(MainActivity.this, "No hay una app para abrir este archivo", Toast.LENGTH_SHORT).show();
                        }
                    }
                });
            } catch (Exception e) {
                toast("No se pudo abrir el archivo");
            }
        }

        @JavascriptInterface
        public void setKeepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() {
                public void run() {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        @JavascriptInterface
        public void setFullscreen(final boolean on) {
            runOnUiThread(new Runnable() {
                public void run() {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                }
            });
        }

        @JavascriptInterface
        public void setBarColor(final String hex, final boolean light) {
            runOnUiThread(new Runnable() {
                public void run() {
                    try {
                        int c = Color.parseColor(hex);
                        getWindow().setStatusBarColor(c);
                        getWindow().setNavigationBarColor(c);
                        web.setBackgroundColor(c);
                        int flags = getWindow().getDecorView().getSystemUiVisibility();
                        int lightFlags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (Build.VERSION.SDK_INT >= 26 ? 0x10 : 0);
                        flags = light ? (flags | lightFlags) : (flags & ~lightFlags);
                        getWindow().getDecorView().setSystemUiVisibility(flags);
                    } catch (Exception ignored) {}
                }
            });
        }

        /* Lector de texto NATIVO (ML Kit, el mismo del APK PalletFlow Pesaje).
           La página manda la imagen (JPEG en base64); la respuesta llega a window.__ekOcrRes(id, json). */
        @JavascriptInterface
        public boolean ocrNativo() { return true; }

        // ---- cámara nativa (vista previa detrás de la página, zoom con cambio de lente) ----
        @JavascriptInterface public boolean camaraNativa() { return true; }
        @JavascriptInterface public void camaraIniciar() { MainActivity.this.camaraIniciar(); }
        @JavascriptInterface public void camaraDetener() {
            camara.detener();
            runOnUiThread(new Runnable() { public void run() { web.setBackgroundColor(Color.parseColor("#050506")); } });
        }
        @JavascriptInterface public void camaraZoom(float z) { camara.zoom(z); }
        @JavascriptInterface public void camaraLinterna(boolean on) { camara.linterna(on); }
        @JavascriptInterface public void camaraCuadro(String id, int lado) { camara.cuadro(id, lado, false); }
        @JavascriptInterface public void camaraFoto(String id) { camara.cuadro(id, 4096, true); }
        /* Lectura en vivo SIN viajes de ida y vuelta (como el APK): el cuadro se lee aquí con ML Kit
           (todo o solo la zona del rótulo) y a la página llegan las líneas + una imagen chica.
           roi = "x,y,w,h" en coordenadas del cuadro ('lado'); ladoImg = tamaño de la imagen que se manda. */
        @JavascriptInterface public void camaraLeer(final String id, final int lado, final boolean ocr, final String roi, final int ladoImg, final int calidad) {
            camara.captura(lado, new CamaraNativa.ConBitmap() {
                public void error(String e) { camEv("leer", "{\"id\":" + JSONObject.quote(id) + ",\"error\":" + JSONObject.quote(e) + "}"); }
                public void listo(final Bitmap b) {
                    try {
                        final int W = b.getWidth(), H = b.getHeight();
                        String b64 = "";
                        if (ladoImg > 0) {
                            float k = Math.min(1f, (float) ladoImg / Math.max(W, H));
                            Bitmap sm = k < 1f ? Bitmap.createScaledBitmap(b, Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k)), true) : b;
                            java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
                            sm.compress(Bitmap.CompressFormat.JPEG, calidad > 0 ? calidad : 75, o);
                            b64 = Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP);
                            if (sm != b) sm.recycle();
                        }
                        final String img = b64;
                        if (!ocr) { camEv("leer", "{\"id\":" + JSONObject.quote(id) + ",\"w\":" + W + ",\"h\":" + H + ",\"b64\":\"" + img + "\"}"); b.recycle(); return; }
                        int rx = 0, ry = 0; Bitmap src = b;
                        if (roi != null && roi.length() > 0) {
                            String[] q = roi.split(",");
                            rx = Math.max(0, (int) Float.parseFloat(q[0])); ry = Math.max(0, (int) Float.parseFloat(q[1]));
                            int rw = Math.min(W - rx, (int) Float.parseFloat(q[2])), rh = Math.min(H - ry, (int) Float.parseFloat(q[3]));
                            if (rw > 20 && rh > 20) src = Bitmap.createBitmap(b, rx, ry, rw, rh); else { rx = 0; ry = 0; }
                        }
                        final int ox = rx, oy = ry; final Bitmap fuente = src; final long t0 = System.currentTimeMillis();
                        lector().process(InputImage.fromBitmap(fuente, 0))
                            .addOnSuccessListener(new OnSuccessListener<Text>() { public void onSuccess(Text t) {
                                try {
                                    JSONArray ls = new JSONArray();
                                    for (Text.TextBlock bl : t.getTextBlocks()) for (Text.Line ln : bl.getLines()) {
                                        Rect r = ln.getBoundingBox(); if (r == null) continue;
                                        JSONObject o2 = new JSONObject();
                                        o2.put("text", ln.getText());
                                        o2.put("x", r.left + ox); o2.put("y", r.top + oy); o2.put("w", r.width()); o2.put("h", r.height());
                                        Point[] cp = ln.getCornerPoints();
                                        if (cp != null && cp.length == 4) { JSONArray qq = new JSONArray(); for (Point pt : cp) { JSONArray xy = new JSONArray(); xy.put(pt.x + ox); xy.put(pt.y + oy); qq.put(xy); } o2.put("cp", qq); }
                                        ls.put(o2);
                                    }
                                    camEv("leer", "{\"id\":" + JSONObject.quote(id) + ",\"w\":" + W + ",\"h\":" + H + ",\"ms\":" + (System.currentTimeMillis() - t0) + ",\"lineas\":" + ls.toString() + ",\"b64\":\"" + img + "\"}");
                                } catch (Exception e) { camEv("leer", "{\"id\":" + JSONObject.quote(id) + ",\"error\":\"json\"}"); }
                                if (fuente != b) fuente.recycle(); b.recycle();
                            } })
                            .addOnFailureListener(new OnFailureListener() { public void onFailure(Exception e) {
                                camEv("leer", "{\"id\":" + JSONObject.quote(id) + ",\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + ",\"b64\":\"" + img + "\",\"w\":" + W + ",\"h\":" + H + "}");
                            } });
                    } catch (Throwable e) { camEv("leer", "{\"id\":" + JSONObject.quote(id) + ",\"error\":" + JSONObject.quote(String.valueOf(e)) + "}"); }
                }
            });
        }

        @JavascriptInterface
        public void ocr(final String id, final String b64) {
            try {
                byte[] b = Base64.decode(b64, Base64.DEFAULT);
                Bitmap bm = BitmapFactory.decodeByteArray(b, 0, b.length);
                if (bm == null) { ocrResponder(id, "{\"error\":\"imagen\",\"lineas\":[]}"); return; }
                final long t0 = System.currentTimeMillis();
                final int W = bm.getWidth(), H = bm.getHeight();
                lector().process(InputImage.fromBitmap(bm, 0))
                    .addOnSuccessListener(new OnSuccessListener<Text>() { public void onSuccess(Text t) {
                        try {
                            JSONArray ls = new JSONArray();
                            for (Text.TextBlock bl : t.getTextBlocks()) for (Text.Line ln : bl.getLines()) {
                                Rect r = ln.getBoundingBox(); if (r == null) continue;
                                JSONObject o = new JSONObject();
                                o.put("text", ln.getText());
                                o.put("x", r.left); o.put("y", r.top); o.put("w", r.width()); o.put("h", r.height());
                                Point[] cp = ln.getCornerPoints();
                                if (cp != null && cp.length == 4) { JSONArray q = new JSONArray(); for (Point pt : cp) { JSONArray xy = new JSONArray(); xy.put(pt.x); xy.put(pt.y); q.put(xy); } o.put("cp", q); }
                                ls.put(o);
                            }
                            JSONObject res = new JSONObject();
                            res.put("lineas", ls); res.put("ms", System.currentTimeMillis() - t0); res.put("w", W); res.put("h", H);
                            ocrResponder(id, res.toString());
                        } catch (Exception e) { ocrResponder(id, "{\"error\":\"json\",\"lineas\":[]}"); }
                    } })
                    .addOnFailureListener(new OnFailureListener() { public void onFailure(Exception e) { ocrResponder(id, "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + ",\"lineas\":[]}"); } });
            } catch (Throwable e) {
                ocrResponder(id, "{\"error\":" + JSONObject.quote(String.valueOf(e)) + ",\"lineas\":[]}");
            }
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }
    }

    private void toast(final String t) {
        runOnUiThread(new Runnable() {
            public void run() { Toast.makeText(MainActivity.this, t, Toast.LENGTH_SHORT).show(); }
        });
    }

    private Uri writeToDownloads(String name, String mime, byte[] bytes) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues cv = new ContentValues();
            cv.put("_display_name", name);
            cv.put("mime_type", mime);
            cv.put("relative_path", Environment.DIRECTORY_DOWNLOADS + "/EUREKA");
            cv.put("is_pending", 1);
            Uri col = Uri.parse("content://media/external/downloads");
            Uri u = getContentResolver().insert(col, cv);
            if (u == null) throw new Exception("No se pudo crear el archivo");
            OutputStream out = getContentResolver().openOutputStream(u);
            out.write(bytes);
            out.close();
            ContentValues done = new ContentValues();
            done.put("is_pending", 0);
            getContentResolver().update(u, done, null, null);
            return u;
        }
        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(new Runnable() {
                public void run() {
                    requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_PERM);
                }
            });
            return null;
        }
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "EUREKA");
        dir.mkdirs();
        File f = new File(dir, name);
        FileOutputStream out = new FileOutputStream(f);
        out.write(bytes);
        out.close();
        MediaScannerConnection.scanFile(this, new String[]{f.getAbsolutePath()}, new String[]{mime}, null);
        return Uri.fromFile(f);
    }

    private void onSaved(final String name, final String mime, final Uri uri) {
        if (isFinishing()) return;
        boolean canOpen = !"file".equals(uri.getScheme());
        AlertDialog.Builder b = new AlertDialog.Builder(this)
                .setTitle("Archivo guardado")
                .setMessage(name + "\n\nEn: Descargas/EUREKA")
                .setNegativeButton("OK", null);
        if (canOpen) {
            b.setPositiveButton("Abrir", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int w) {
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW);
                        i.setDataAndType(uri, mime);
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(i, "Abrir con"));
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "No hay una app para abrir este archivo", Toast.LENGTH_SHORT).show();
                    }
                }
            });
            b.setNeutralButton("Compartir", new DialogInterface.OnClickListener() {
                public void onClick(DialogInterface d, int w) {
                    try {
                        Intent i = new Intent(Intent.ACTION_SEND);
                        i.setType(mime);
                        i.putExtra(Intent.EXTRA_STREAM, uri);
                        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(i, "Compartir"));
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "No se pudo compartir", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }
        b.show();
    }

    // ---------- Ciclo de vida ----------

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAM && camPendiente != null) {
            boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) camPendiente.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else { camPendiente.deny(); Toast.makeText(this, "Sin permiso de cámara", Toast.LENGTH_SHORT).show(); }
            camPendiente = null;
        }
        if (requestCode == REQ_CAMNAT) {
            boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) camaraIniciar();
            else web.evaluateJavascript("window.__ekCamEv && window.__ekCamEv('error',{msg:'Sin permiso de cámara'})", null);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        if (camara != null) camara.pausar();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (camara != null) camara.reanudar();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
