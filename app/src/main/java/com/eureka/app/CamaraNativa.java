package com.eureka.app;

import android.app.Activity;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Base64;
import android.util.Range;
import android.util.Size;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;

import java.io.ByteArrayOutputStream;
import java.util.Arrays;

/**
 * Cámara NATIVA (como el APK PalletFlow Pesaje): vista previa detrás de la página (WebView transparente).
 * El zoom usa CONTROL_ZOOM_RATIO de la cámara lógica: en el S24 Ultra pasa solo al teleobjetivo (3×/5×/10×),
 * sin recortar la imagen. La página pide los cuadros (para leer el rótulo y la balanza) y las fotos.
 */
public class CamaraNativa implements TextureView.SurfaceTextureListener {

    public interface Eventos { void evento(String tipo, String json); }

    private final Activity act;
    private final TextureView tv;
    private final Eventos ev;
    private HandlerThread hilo;
    private Handler h;
    private CameraDevice dev;
    private CameraCaptureSession ses;
    private CaptureRequest.Builder rb;
    private Size prev;
    private int sensorOri = 90;
    private float zoom = 1f, zMin = 1f, zMax = 1f;
    private boolean zoomRatio = false, torch = false, hayFlash = false;
    private Rect activa;
    private Range<Integer> fps;
    private volatile boolean quiere = false;

    public CamaraNativa(Activity a, TextureView t, Eventos e) { act = a; tv = t; ev = e; tv.setSurfaceTextureListener(this); }

    public boolean activa() { return quiere; }

    public void iniciar() {
        quiere = true;
        act.runOnUiThread(new Runnable() { public void run() {
            tv.setVisibility(View.VISIBLE);
            if (tv.isAvailable()) abrir();
        } });
    }

    public void detener() {
        quiere = false;
        cerrar();
        act.runOnUiThread(new Runnable() { public void run() { tv.setVisibility(View.GONE); } });
    }

    /** Al salir de la app: se cierra la cámara pero se recuerda que estaba activa. */
    public void pausar() { cerrar(); }
    public void reanudar() { if (quiere) iniciar(); }

    private void abrir() {
        if (dev != null || !quiere) return;
        try {
            if (hilo == null) { hilo = new HandlerThread("camara"); hilo.start(); h = new Handler(hilo.getLooper()); }
            CameraManager cm = (CameraManager) act.getSystemService(Context.CAMERA_SERVICE);
            String id = null;
            for (String c : cm.getCameraIdList()) {
                Integer f = cm.getCameraCharacteristics(c).get(CameraCharacteristics.LENS_FACING);
                if (f != null && f == CameraCharacteristics.LENS_FACING_BACK) { id = c; break; }   // la 1.ª trasera = cámara lógica (cambia de lente sola)
            }
            if (id == null) { ev.evento("error", "{\"msg\":\"No hay cámara trasera\"}"); return; }
            CameraCharacteristics ch = cm.getCameraCharacteristics(id);
            Integer so = ch.get(CameraCharacteristics.SENSOR_ORIENTATION); if (so != null) sensorOri = so;
            activa = ch.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE);
            Boolean fl = ch.get(CameraCharacteristics.FLASH_INFO_AVAILABLE); hayFlash = fl != null && fl;
            // rango de zoom real (Android 11+): incluye el cambio de lente
            zoomRatio = false; zMin = 1f; zMax = 1f;
            try {
                Object key = CameraCharacteristics.class.getField("CONTROL_ZOOM_RATIO_RANGE").get(null);
                @SuppressWarnings("unchecked") Range<Float> r = (Range<Float>) ch.get((CameraCharacteristics.Key<Range<Float>>) key);
                if (r != null) { zMin = r.getLower(); zMax = r.getUpper(); zoomRatio = true; }
            } catch (Throwable t) { /* Android antiguo */ }
            if (!zoomRatio) { Float md = ch.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM); zMax = md != null ? md : 1f; }
            // 30 cuadros por segundo (como el APK)
            Range<Integer>[] rs = ch.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
            fps = null;
            if (rs != null) for (Range<Integer> r : rs) if (r.getLower() == 30 && r.getUpper() == 30) fps = r;
            // tamaño de la vista previa: el mayor 16:9 hasta 1920×1080
            StreamConfigurationMap map = ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size mejor = null;
            for (Size s : map.getOutputSizes(SurfaceTexture.class)) {
                if (s.getWidth() > 1920 || s.getHeight() > 1080) continue;
                boolean r169 = Math.abs((float) s.getWidth() / s.getHeight() - 16f / 9f) < 0.02f;
                if (mejor == null) { mejor = s; continue; }
                boolean m169 = Math.abs((float) mejor.getWidth() / mejor.getHeight() - 16f / 9f) < 0.02f;
                if ((r169 && !m169) || (r169 == m169 && s.getWidth() * s.getHeight() > mejor.getWidth() * mejor.getHeight())) mejor = s;
            }
            prev = mejor != null ? mejor : new Size(1280, 720);
            cm.openCamera(id, new CameraDevice.StateCallback() {
                public void onOpened(CameraDevice d) { dev = d; if (!quiere) { cerrar(); return; } sesion(); }
                public void onDisconnected(CameraDevice d) { d.close(); dev = null; }
                public void onError(CameraDevice d, int e) { d.close(); dev = null; ev.evento("error", "{\"msg\":\"La cámara dio error " + e + "\"}"); }
            }, h);
        } catch (SecurityException e) {
            ev.evento("error", "{\"msg\":\"Sin permiso de cámara\"}");
        } catch (Throwable e) {
            ev.evento("error", "{\"msg\":" + org.json.JSONObject.quote(String.valueOf(e)) + "}");
        }
    }

    private void sesion() {
        try {
            SurfaceTexture st = tv.getSurfaceTexture();
            st.setDefaultBufferSize(prev.getWidth(), prev.getHeight());
            final Surface s = new Surface(st);
            rb = dev.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            rb.addTarget(s);
            act.runOnUiThread(new Runnable() { public void run() { transformar(); } });
            dev.createCaptureSession(Arrays.asList(s), new CameraCaptureSession.StateCallback() {
                public void onConfigured(CameraCaptureSession c) {
                    ses = c; aplicar();
                    ev.evento("lista", "{\"zMin\":" + zMin + ",\"zMax\":" + zMax + ",\"real\":" + zoomRatio + ",\"flash\":" + hayFlash + ",\"w\":" + prev.getWidth() + ",\"h\":" + prev.getHeight() + "}");
                }
                public void onConfigureFailed(CameraCaptureSession c) { ev.evento("error", "{\"msg\":\"No se pudo iniciar la vista previa\"}"); }
            }, h);
        } catch (Throwable e) {
            ev.evento("error", "{\"msg\":" + org.json.JSONObject.quote(String.valueOf(e)) + "}");
        }
    }

    @SuppressWarnings("unchecked")
    private void aplicar() {
        if (ses == null || rb == null) return;
        try {
            rb.set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO);
            rb.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
            rb.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON);
            if (fps != null) rb.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, fps);
            rb.set(CaptureRequest.FLASH_MODE, torch ? CaptureRequest.FLASH_MODE_TORCH : CaptureRequest.FLASH_MODE_OFF);
            float z = Math.max(zMin, Math.min(zMax, zoom));
            if (zoomRatio) {
                Object key = CaptureRequest.class.getField("CONTROL_ZOOM_RATIO").get(null);
                rb.set((CaptureRequest.Key<Float>) key, z);
            } else if (activa != null) {
                int cw = (int) (activa.width() / z), chh = (int) (activa.height() / z);
                int x = (activa.width() - cw) / 2, y = (activa.height() - chh) / 2;
                rb.set(CaptureRequest.SCALER_CROP_REGION, new Rect(x, y, x + cw, y + chh));
            }
            ses.setRepeatingRequest(rb.build(), null, h);
        } catch (Throwable e) { /* sesión cerrada */ }
    }

    public void zoom(final float z) { zoom = z; if (h != null) h.post(new Runnable() { public void run() { aplicar(); } }); }
    public void linterna(final boolean on) { torch = on; if (h != null) h.post(new Runnable() { public void run() { aplicar(); } }); }

    private void cerrar() {
        try { if (ses != null) ses.close(); } catch (Throwable e) {}
        try { if (dev != null) dev.close(); } catch (Throwable e) {}
        ses = null; dev = null; rb = null;
    }

    /** La vista previa "cubre" la pantalla (como object-fit: cover), derecha en vertical u horizontal. */
    private void transformar() {
        if (prev == null) return;
        int vw = tv.getWidth(), vh = tv.getHeight(); if (vw == 0 || vh == 0) return;
        int rot = act.getWindowManager().getDefaultDisplay().getRotation();
        Matrix m = new Matrix();
        RectF vista = new RectF(0, 0, vw, vh);
        float cx = vista.centerX(), cy = vista.centerY();
        if (rot == Surface.ROTATION_90 || rot == Surface.ROTATION_270) {
            RectF buf = new RectF(0, 0, prev.getHeight(), prev.getWidth());
            buf.offset(cx - buf.centerX(), cy - buf.centerY());
            m.setRectToRect(vista, buf, Matrix.ScaleToFit.FILL);
            float esc = Math.max((float) vh / prev.getHeight(), (float) vw / prev.getWidth());
            m.postScale(esc, esc, cx, cy);
            m.postRotate(90 * (rot - 2), cx, cy);
        } else {
            boolean gira = sensorOri == 90 || sensorOri == 270;
            float bw = gira ? prev.getHeight() : prev.getWidth(), bh = gira ? prev.getWidth() : prev.getHeight();
            float esc = Math.max(vw / bw, vh / bh);
            m.setScale(bw * esc / vw, bh * esc / vh, cx, cy);
            if (rot == Surface.ROTATION_180) m.postRotate(180, cx, cy);
        }
        tv.setTransform(m);
    }

    public interface ConBitmap { void listo(Bitmap b); void error(String e); }
    /** Lo que se ve en pantalla, sin estirar, con el lado mayor = 'lado' (se entrega en el hilo de la cámara). */
    public void captura(final int lado, final ConBitmap cb) {
        act.runOnUiThread(new Runnable() { public void run() {
            try {
                int vw = tv.getWidth(), vh = tv.getHeight();
                if (!tv.isAvailable() || vw == 0 || dev == null || prev == null) { cb.error("sin imagen"); return; }
                int rot = act.getWindowManager().getDefaultDisplay().getRotation();
                boolean vertical = rot == Surface.ROTATION_0 || rot == Surface.ROTATION_180;
                boolean gira = (sensorOri == 90 || sensorOri == 270) == vertical;
                float bw = gira ? prev.getHeight() : prev.getWidth(), bh = gira ? prev.getWidth() : prev.getHeight();
                float esc = Math.max(vw / bw, vh / bh), visW = vw / esc, visH = vh / esc;
                float k = Math.min(1f, (float) lado / Math.max(visW, visH));
                int BW = Math.max(1, Math.round(bw * k)), BH = Math.max(1, Math.round(bh * k));
                Bitmap full = tv.getBitmap(BW, BH);
                if (full == null) { cb.error("sin imagen"); return; }
                int cw = Math.max(1, Math.min(BW, Math.round(visW * k))), chh = Math.max(1, Math.min(BH, Math.round(visH * k)));
                final Bitmap b = (cw == BW && chh == BH) ? full : Bitmap.createBitmap(full, (BW - cw) / 2, (BH - chh) / 2, cw, chh);
                if (h != null) h.post(new Runnable() { public void run() { cb.listo(b); } }); else cb.listo(b);
            } catch (Throwable e) { cb.error(String.valueOf(e)); }
        } });
    }

    /** Un cuadro de lo que se ve (en el tamaño de la pantalla, reducido a 'lado'), en JPEG base64. */
    public void cuadro(final String id, final int lado, final boolean foto) {
        act.runOnUiThread(new Runnable() { public void run() {
            try {
                int vw = tv.getWidth(), vh = tv.getHeight();
                if (!tv.isAvailable() || vw == 0 || dev == null) { ev.evento(foto ? "foto" : "cuadro", "{\"id\":" + org.json.JSONObject.quote(id) + ",\"error\":\"sin imagen\"}"); return; }
                // getBitmap() NO aplica el ajuste de pantalla (setTransform): se pide la imagen con las
                // proporciones reales de la cámara y se recorta lo que se ve en pantalla → sin estirar
                int rot = act.getWindowManager().getDefaultDisplay().getRotation();
                boolean vertical = rot == Surface.ROTATION_0 || rot == Surface.ROTATION_180;
                boolean gira = (sensorOri == 90 || sensorOri == 270) == vertical;
                float bw = gira ? prev.getHeight() : prev.getWidth(), bh = gira ? prev.getWidth() : prev.getHeight();
                float esc = Math.max(vw / bw, vh / bh);
                float visW = vw / esc, visH = vh / esc;                     // lo visible, en píxeles de la cámara
                float k = Math.min(1f, (float) lado / Math.max(visW, visH));
                int BW = Math.max(1, Math.round(bw * k)), BH = Math.max(1, Math.round(bh * k));
                Bitmap full = tv.getBitmap(BW, BH);
                if (full == null) { ev.evento(foto ? "foto" : "cuadro", "{\"id\":" + org.json.JSONObject.quote(id) + ",\"error\":\"sin imagen\"}"); return; }
                int cw = Math.max(1, Math.min(BW, Math.round(visW * k))), chh = Math.max(1, Math.min(BH, Math.round(visH * k)));
                final Bitmap b = (cw == BW && chh == BH) ? full : Bitmap.createBitmap(full, (BW - cw) / 2, (BH - chh) / 2, cw, chh);
                if (b == null) { ev.evento(foto ? "foto" : "cuadro", "{\"id\":" + org.json.JSONObject.quote(id) + ",\"error\":\"sin imagen\"}"); return; }
                new Thread(new Runnable() { public void run() {
                    ByteArrayOutputStream o = new ByteArrayOutputStream();
                    b.compress(Bitmap.CompressFormat.JPEG, foto ? 92 : 80, o);
                    String b64 = Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP);
                    ev.evento(foto ? "foto" : "cuadro", "{\"id\":" + org.json.JSONObject.quote(id) + ",\"w\":" + b.getWidth() + ",\"h\":" + b.getHeight() + ",\"b64\":\"" + b64 + "\"}");
                    b.recycle();
                } }).start();
            } catch (Throwable e) {
                ev.evento(foto ? "foto" : "cuadro", "{\"id\":" + org.json.JSONObject.quote(id) + ",\"error\":" + org.json.JSONObject.quote(String.valueOf(e)) + "}");
            }
        } });
    }

    // --- TextureView ---
    public void onSurfaceTextureAvailable(SurfaceTexture s, int w, int hh) { if (quiere) abrir(); }
    public void onSurfaceTextureSizeChanged(SurfaceTexture s, int w, int hh) { transformar(); }
    public boolean onSurfaceTextureDestroyed(SurfaceTexture s) { cerrar(); return true; }
    public void onSurfaceTextureUpdated(SurfaceTexture s) {}
}
