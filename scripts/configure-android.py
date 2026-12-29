from pathlib import Path

# 1. AndroidManifest permissions & Foreground Services (Camera, Mic, Notifications,
#    MediaProjection Screen Share, RemoteMessaging Keep-Alive, Battery Optimization, Gmail)
manifest = Path("android/app/src/main/AndroidManifest.xml")
txt = manifest.read_text()

required_perms = [
    '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '    <uses-permission android:name="android.permission.CAMERA" />',
    '    <uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
    '    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
    '    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '    <uses-permission android:name="android.permission.VIBRATE" />',
    '    <uses-permission android:name="android.permission.WAKE_LOCK" />',
    '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
    '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />',
    '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING" />',
    '    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />',
    '    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />',
    '    <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />',
]

missing_perms = [p for p in required_perms if p.strip() not in txt]
if missing_perms:
    extras = "\n".join(missing_perms) + "\n"
    if "hardware.camera" not in txt:
        extras += (
            '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n'
            '    <uses-feature android:name="android.hardware.microphone" android:required="false" />\n'
            '    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n'
        )
    if "com.google.android.gm" not in txt:
        extras += (
            "    <queries>\n"
            '        <package android:name="com.google.android.gm" />\n'
            "        <intent>\n"
            '            <action android:name="android.intent.action.SENDTO" />\n'
            '            <data android:scheme="mailto" />\n'
            "        </intent>\n"
            "    </queries>\n"
        )
    txt = txt.replace("</manifest>", extras + "</manifest>")

services_block = """        <service
            android:name=".ScreenShareService"
            android:exported="false"
            android:foregroundServiceType="mediaProjection" />
        <service
            android:name=".TextifyKeepAliveService"
            android:exported="false"
            android:stopWithTask="false"
            android:foregroundServiceType="remoteMessaging" />
        <receiver
            android:name=".BootReceiver"
            android:enabled="true"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="com.textify.app.RESTART_KEEPALIVE" />
            </intent-filter>
        </receiver>
    </application>"""

if "ScreenShareService" not in txt:
    txt = txt.replace("    </application>", services_block)

if "showWhenLocked" not in txt and 'android:name=".MainActivity"' in txt:
    txt = txt.replace(
        'android:name=".MainActivity"',
        'android:name=".MainActivity"\n            android:showWhenLocked="true"\n            android:turnScreenOn="true"',
        1,
    )

manifest.write_text(txt)

# 2. Disable aggressive R8 shrinking so Capacitor WebView bridge stays intact
gradle = Path("android/app/build.gradle")
gradle.write_text(gradle.read_text().replace("minifyEnabled true", "minifyEnabled false"))

# 3. Monochrome white 24x24dp notification small icon (prevents adaptive-icon drops on ColorOS/Android 12+)
stat_icon = Path("android/app/src/main/res/drawable/ic_stat_textify.xml")
stat_icon.parent.mkdir(parents=True, exist_ok=True)
stat_icon.write_text(
    """<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M20,2H4C2.9,2 2,2.9 2,4v18l4,-4h14c1.1,0 2,-0.9 2,-2V4C22,2.9 21.1,2 20,2zM8,11.5c-0.83,0 -1.5,-0.67 -1.5,-1.5s0.67,-1.5 1.5,-1.5 1.5,0.67 1.5,1.5 -0.67,1.5 -1.5,1.5zM12,11.5c-0.83,0 -1.5,-0.67 -1.5,-1.5s0.67,-1.5 1.5,-1.5 1.5,0.67 1.5,1.5 -0.67,1.5 -1.5,1.5zM16,11.5c-0.83,0 -1.5,-0.67 -1.5,-1.5s0.67,-1.5 1.5,-1.5 1.5,0.67 1.5,1.5 -0.67,1.5 -1.5,1.5z" />
</vector>
"""
)

# 3b. Unstretched layer-list splash drawable (fixed dp centered logo, NEVER squeezed!)
splash_layer = Path("android/app/src/main/res/drawable/splash_layer.xml")
splash_layer.parent.mkdir(parents=True, exist_ok=True)
splash_layer.write_text(
    """<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item>
        <shape android:shape="rectangle">
            <solid android:color="#FFFBF6" />
        </shape>
    </item>
    <item
        android:width="180dp"
        android:height="180dp"
        android:gravity="center"
        android:drawable="@drawable/splash_logo_textify" />
</layer-list>
"""
)

# 3c. Android 12+ native launch splash theme (#FFFBF6 + Textify logo, zero blue Capacitor X or stretch!)
styles_v31 = Path("android/app/src/main/res/values-v31/styles.xml")
styles_v31.parent.mkdir(parents=True, exist_ok=True)
styles_v31.write_text(
    """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowBackground">#FFFBF6</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLightStatusBar">true</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="AppTheme.NoActionBar">
        <item name="android:background">@drawable/splash_layer</item>
        <item name="android:windowBackground">@drawable/splash_layer</item>
        <item name="android:windowSplashScreenBackground">#FFFBF6</item>
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/splash_logo_textify</item>
        <item name="android:windowSplashScreenIconBackgroundColor">#FFFBF6</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:windowLightStatusBar">true</item>
    </style>
</resources>
"""
)

styles_xml = Path("android/app/src/main/res/values/styles.xml")
if styles_xml.exists():
    s_txt = styles_xml.read_text()
    if 'name="AppTheme.NoActionBarLaunch"' in s_txt:
        target = '<item name="android:background">@drawable/splash</item>'
        repl = (
            '<item name="android:background">@drawable/splash_layer</item>\n'
            '        <item name="android:windowBackground">@drawable/splash_layer</item>\n'
            '        <item name="android:statusBarColor">@android:color/transparent</item>\n'
            '        <item name="android:windowLightStatusBar">true</item>'
        )
        if target in s_txt:
            s_txt = s_txt.replace(target, repl, 1)
    if 'name="AppTheme.NoActionBar"' in s_txt and "windowLightStatusBar" not in s_txt:
        bar_target = '<item name="windowNoTitle">true</item>'
        bar_repl = (
            '<item name="windowNoTitle">true</item>\n'
            '        <item name="android:windowBackground">#FFFBF6</item>\n'
            '        <item name="android:statusBarColor">@android:color/transparent</item>\n'
            '        <item name="android:windowLightStatusBar">true</item>'
        )
        if bar_target in s_txt:
            s_txt = s_txt.replace(bar_target, bar_repl, 1)
    styles_xml.write_text(s_txt)

# 4. Native Android MediaProjection Foreground Service (real screen capture inside APK!)
screen_service = Path("android/app/src/main/java/com/textify/app/ScreenShareService.java")
screen_service.write_text(
    """package com.textify.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.Resources;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.util.Base64;
import android.util.DisplayMetrics;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class ScreenShareService extends Service {
    public static final String ACTION_START = "com.textify.app.SCREEN_START";
    public static final String ACTION_STOP = "com.textify.app.SCREEN_STOP";
    public static final String EXTRA_RESULT_CODE = "resultCode";
    public static final String EXTRA_RESULT_DATA = "resultData";

    private static final String CHANNEL_ID = "textify_screen_share";
    private static final int NOTIF_ID = 3001;
    private static final int MAX_DIM = 540;
    private static final long MIN_FRAME_INTERVAL_MS = 220;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread captureThread;
    private Handler captureHandler;
    private volatile long lastFrameMs = 0;
    private volatile boolean stopping = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            cleanupAndStop(true);
            return START_NOT_STICKY;
        }
        if (ACTION_START.equals(intent.getAction())) {
            stopping = false;
            ensureChannel();
            Notification notif = buildNotification();
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
                } else {
                    startForeground(NOTIF_ID, notif);
                }
            } catch (Exception ex) {
                cleanupAndStop(true);
                return START_NOT_STICKY;
            }

            int resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, -1);
            Intent resultData = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent.class)
                : intent.getParcelableExtra(EXTRA_RESULT_DATA);
            if (resultCode != android.app.Activity.RESULT_OK || resultData == null) {
                cleanupAndStop(true);
                return START_NOT_STICKY;
            }
            startCapture(resultCode, resultData);
        }
        return START_NOT_STICKY;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "Screen sharing",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Shown while you share your screen on a Textify call");
        ch.setSound(null, null);
        nm.createNotificationChannel(ch);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent openPi = PendingIntent.getActivity(this, 3001, open, piFlags);

        Intent stop = new Intent(this, ScreenShareService.class);
        stop.setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 3002, stop, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_textify)
            .setColor(0xFFEF8826)
            .setContentTitle("Textify screen sharing")
            .setContentText("Your screen is being shared on the active call.")
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(openPi)
            .addAction(0, "Stop", stopPi)
            .build();
    }

    private void startCapture(int resultCode, Intent resultData) {
        try {
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                cleanupAndStop(true);
                return;
            }
            mediaProjection = mpm.getMediaProjection(resultCode, resultData);
            if (mediaProjection == null) {
                cleanupAndStop(true);
                return;
            }

            // Mandatory on Android 14+ BEFORE createVirtualDisplay
            mediaProjection.registerCallback(new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    if (!stopping) {
                        cleanupAndStop(true);
                    }
                }
            }, new Handler(Looper.getMainLooper()));

            DisplayMetrics dm = Resources.getSystem().getDisplayMetrics();
            int rawW = Math.max(1, dm.widthPixels);
            int rawH = Math.max(1, dm.heightPixels);
            int dpi = Math.max(120, dm.densityDpi);

            float scale = Math.min(1f, (float) MAX_DIM / Math.max(rawW, rawH));
            final int capW = Math.max(160, (Math.round(rawW * scale) / 2) * 2);
            final int capH = Math.max(160, (Math.round(rawH * scale) / 2) * 2);

            captureThread = new HandlerThread("TextifyScreenCap");
            captureThread.start();
            captureHandler = new Handler(captureThread.getLooper());

            imageReader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2);
            imageReader.setOnImageAvailableListener(reader -> {
                Image img = null;
                Bitmap padded = null;
                Bitmap cropped = null;
                try {
                    img = reader.acquireLatestImage();
                    if (img == null || stopping) return;
                    long now = System.currentTimeMillis();
                    if (now - lastFrameMs < MIN_FRAME_INTERVAL_MS) return;
                    lastFrameMs = now;

                    Image.Plane[] planes = img.getPlanes();
                    if (planes == null || planes.length == 0) return;
                    ByteBuffer buffer = planes[0].getBuffer();
                    int pixelStride = planes[0].getPixelStride();
                    int rowStride = planes[0].getRowStride();
                    if (pixelStride <= 0) return;

                    int rowPadding = rowStride - pixelStride * capW;
                    int bmpW = capW + Math.max(0, rowPadding / pixelStride);
                    padded = Bitmap.createBitmap(bmpW, capH, Bitmap.Config.ARGB_8888);
                    padded.copyPixelsFromBuffer(buffer);
                    Bitmap finalBmp = padded;
                    if (bmpW != capW) {
                        cropped = Bitmap.createBitmap(padded, 0, 0, capW, capH);
                        finalBmp = cropped;
                    }

                    ByteArrayOutputStream out = new ByteArrayOutputStream(24 * 1024);
                    finalBmp.compress(Bitmap.CompressFormat.JPEG, 54, out);
                    String b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                    TextifyNativePlugin.emitScreenShareFrame("data:image/jpeg;base64," + b64);
                } catch (Exception ignored) {
                    // Ignore transient capture frame glitches
                } finally {
                    if (cropped != null) cropped.recycle();
                    if (padded != null) padded.recycle();
                    if (img != null) img.close();
                }
            }, captureHandler);

            virtualDisplay = mediaProjection.createVirtualDisplay(
                "TextifyScreenShare",
                capW,
                capH,
                dpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                imageReader.getSurface(),
                null,
                captureHandler
            );
        } catch (Exception ex) {
            cleanupAndStop(true);
        }
    }

    private void cleanupAndStop(boolean notifyJs) {
        if (stopping) return;
        stopping = true;
        try {
            if (virtualDisplay != null) {
                virtualDisplay.release();
                virtualDisplay = null;
            }
        } catch (Exception ignored) {}
        try {
            if (imageReader != null) {
                imageReader.setOnImageAvailableListener(null, null);
                imageReader.close();
                imageReader = null;
            }
        } catch (Exception ignored) {}
        try {
            if (mediaProjection != null) {
                mediaProjection.stop();
                mediaProjection = null;
            }
        } catch (Exception ignored) {}
        try {
            if (captureThread != null) {
                captureThread.quitSafely();
                captureThread = null;
                captureHandler = null;
            }
        } catch (Exception ignored) {}
        if (notifyJs) {
            TextifyNativePlugin.emitScreenShareStopped();
        }
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        cleanupAndStop(false);
        super.onDestroy();
    }
}
"""
)

# 5. Native Java Background Sync Engine (runs independently of WebView so messages,
#    double-tick delivered receipts & incoming call alerts arrive even when swiped from Recents!)
keepalive_service = Path("android/app/src/main/java/com/textify/app/TextifyKeepAliveService.java")
keepalive_service.write_text(
    """package com.textify.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class TextifyKeepAliveService extends Service {
    public static final String ACTION_START = "com.textify.app.KEEPALIVE_START";
    public static final String ACTION_STOP = "com.textify.app.KEEPALIVE_STOP";
    public static final String ACTION_RESTART = "com.textify.app.RESTART_KEEPALIVE";
    public static final String PREFS = "textify_bg";

    private static final String CHANNEL_ID = "textify_keep_alive";
    private static final int NOTIF_ID = 3010;

    private volatile boolean running = false;
    private volatile boolean pingsForbidden = false;
    private volatile long lastPingsProbeMs = 0;
    private Thread syncThread;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            running = false;
            try {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } catch (Exception ignored) {}
            stopSelf();
            return START_NOT_STICKY;
        }
        ensureChannel();
        Notification notif = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } catch (Exception ignored) {
            // Android 14/15 may block starting FGS directly from background/boot; fail safely
            stopSelf();
            return START_NOT_STICKY;
        }
        startSyncLoop();
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (!prefs.getBoolean("enabled", true)) return;
        if (prefs.getString("uid", "").isEmpty() || prefs.getString("refreshToken", "").isEmpty()) return;
        try {
            Intent restart = new Intent(this, BootReceiver.class);
            restart.setAction(ACTION_RESTART);
            int flags = PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(this, 3011, restart, flags);
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 2500L, pi);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        running = false;
        if (syncThread != null) {
            syncThread.interrupt();
            syncThread = null;
        }
        super.onDestroy();
    }

    private synchronized void startSyncLoop() {
        if (running && syncThread != null && syncThread.isAlive()) return;
        running = true;
        syncThread = new Thread(this::loop, "TextifyBgSync");
        syncThread.setDaemon(true);
        syncThread.start();
    }

    private void loop() {
        while (running) {
            long delayMs = 10_000L;
            try {
                SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
                boolean enabled = prefs.getBoolean("enabled", true);
                String uid = prefs.getString("uid", "");
                String refreshToken = prefs.getString("refreshToken", "");
                String apiKey = prefs.getString("apiKey", "");
                String projectId = prefs.getString("projectId", "");

                if (!enabled || uid.isEmpty() || refreshToken.isEmpty() || apiKey.isEmpty() || projectId.isEmpty()) {
                    delayMs = 15_000L;
                } else if (MainActivity.isForeground) {
                    // WebView onSnapshot handles foreground in real time with zero extra polling
                    delayMs = 5_000L;
                } else if (!isNetworkOnline()) {
                    delayMs = 15_000L;
                } else {
                    boolean interactive = isScreenInteractive();
                    String idToken = ensureFreshToken(prefs, apiKey, refreshToken);
                    if (idToken != null && !idToken.isEmpty()) {
                        long now = System.currentTimeMillis();
                        if (pingsForbidden && now - lastPingsProbeMs > 15 * 60_000L) {
                            pingsForbidden = false;
                        }
                        if (!pingsForbidden) {
                            int status = pollPingsDoc(prefs, projectId, idToken, uid);
                            if (status == 401) {
                                prefs.edit().putLong("tokenExpiryMs", 0L).apply();
                            } else if (status == 403) {
                                pingsForbidden = true;
                                lastPingsProbeMs = now;
                                pollFallbackQueries(prefs, projectId, idToken, uid);
                            }
                            delayMs = interactive ? 10_000L : 20_000L;
                        } else {
                            pollFallbackQueries(prefs, projectId, idToken, uid);
                            delayMs = interactive ? 30_000L : 60_000L;
                        }
                    } else {
                        delayMs = 30_000L;
                    }
                }
            } catch (Exception ignored) {
                delayMs = 20_000L;
            }
            try {
                Thread.sleep(delayMs);
            } catch (InterruptedException ie) {
                if (!running) break;
            }
        }
    }

    private boolean isNetworkOnline() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network net = cm.getActiveNetwork();
            if (net == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception ignored) {
            return true;
        }
    }

    private boolean isScreenInteractive() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isInteractive();
        } catch (Exception ignored) {
            return true;
        }
    }

    private Set<String> loadBlockedIds(SharedPreferences prefs) {
        Set<String> set = new HashSet<>();
        try {
            JSONArray arr = new JSONArray(prefs.getString("blockedIds", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                String v = arr.optString(i, "");
                if (!v.isEmpty()) set.add(v);
            }
        } catch (Exception ignored) {}
        return set;
    }

    private String ensureFreshToken(SharedPreferences prefs, String apiKey, String refreshToken) {
        String idToken = prefs.getString("idToken", "");
        long expiryMs = prefs.getLong("tokenExpiryMs", 0L);
        long now = System.currentTimeMillis();
        if (!idToken.isEmpty() && now < expiryMs - 300_000L) {
            return idToken;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://securetoken.googleapis.com/v1/token?key=" + URLEncoder.encode(apiKey, "UTF-8"));
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            String body = "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refreshToken, "UTF-8");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
            if (conn.getResponseCode() == 200) {
                JSONObject json = new JSONObject(readStream(conn.getInputStream()));
                String nextToken = json.optString("id_token", "");
                String nextRefresh = json.optString("refresh_token", refreshToken);
                long expiresInSec = Long.parseLong(json.optString("expires_in", "3600"));
                if (!nextToken.isEmpty()) {
                    prefs.edit()
                        .putString("idToken", nextToken)
                        .putString("refreshToken", nextRefresh)
                        .putLong("tokenExpiryMs", System.currentTimeMillis() + expiresInSec * 1000L)
                        .apply();
                    return nextToken;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return idToken;
    }

    private int pollPingsDoc(SharedPreferences prefs, String projectId, String idToken, String myUid) {
        HttpURLConnection conn = null;
        try {
            String endpoint = "https://firestore.googleapis.com/v1/projects/" + projectId
                + "/databases/(default)/documents/pings/" + URLEncoder.encode(myUid, "UTF-8");
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Authorization", "Bearer " + idToken);
            int code = conn.getResponseCode();
            if (code != 200) return code;

            JSONObject doc = new JSONObject(readStream(conn.getInputStream()));
            JSONObject fields = doc.optJSONObject("fields");
            if (fields == null) return 200;

            boolean sound = prefs.getBoolean("sound", true);
            boolean vibrate = prefs.getBoolean("vibrate", true);
            boolean callAlerts = prefs.getBoolean("callAlerts", true);
            Set<String> blocked = loadBlockedIds(prefs);

            // 1. Check incoming message ping
            long msgAt = readLongField(fields, "lastMsgAt");
            long savedMsgAt = prefs.getLong("lastMsgAt", 0L);
            if (msgAt > 0) {
                if (savedMsgAt == 0L) {
                    prefs.edit().putLong("lastMsgAt", msgAt).apply();
                } else if (msgAt > savedMsgAt) {
                    String chatId = readStringField(fields, "lastMsgChatId");
                    String msgId = readStringField(fields, "lastMsgId");
                    String senderId = readStringField(fields, "lastMsgSenderId");
                    String senderName = readStringField(fields, "lastMsgSenderName");
                    String preview = readStringField(fields, "lastMsgPreview");
                    prefs.edit().putLong("lastMsgAt", msgAt).apply();
                    if (!myUid.equals(senderId) && !blocked.contains(senderId)) {
                        String dedupKey = !msgId.isEmpty() ? msgId : (chatId + "|" + msgAt);
                        TextifyNativePlugin.showNativeNotification(
                            this,
                            senderName.isEmpty() ? "Textify" : senderName,
                            preview.isEmpty() ? "New message" : preview,
                            chatId,
                            false,
                            sound,
                            vibrate,
                            dedupKey
                        );
                        if (!chatId.isEmpty()) {
                            markChatDeliveredRest(projectId, idToken, chatId, myUid);
                        }
                    }
                }
            }

            // 2. Check incoming call ping
            long callAt = readLongField(fields, "lastCallAt");
            long savedCallAt = prefs.getLong("lastCallAt", 0L);
            if (callAt > 0) {
                if (savedCallAt == 0L) {
                    prefs.edit().putLong("lastCallAt", callAt).apply();
                } else if (callAt > savedCallAt) {
                    String callId = readStringField(fields, "lastCallId");
                    String callerId = readStringField(fields, "lastCallCallerId");
                    String callerName = readStringField(fields, "lastCallCallerName");
                    String callType = readStringField(fields, "lastCallType");
                    prefs.edit().putLong("lastCallAt", callAt).apply();
                    boolean fresh = System.currentTimeMillis() - callAt < 120_000L;
                    if (fresh && callAlerts && !myUid.equals(callerId) && !blocked.contains(callerId)) {
                        String typeLabel = "video".equals(callType) ? "video" : "voice";
                        String dedupKey = "call:" + (!callId.isEmpty() ? callId : String.valueOf(callAt));
                        TextifyNativePlugin.showNativeNotification(
                            this,
                            "Incoming " + typeLabel + " call",
                            (callerName.isEmpty() ? "Friend" : callerName) + " is calling you…",
                            "",
                            true,
                            sound,
                            vibrate,
                            dedupKey
                        );
                    }
                }
            }
            return 200;
        } catch (Exception ignored) {
            return -1;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void pollFallbackQueries(SharedPreferences prefs, String projectId, String idToken, String myUid) {
        boolean sound = prefs.getBoolean("sound", true);
        boolean vibrate = prefs.getBoolean("vibrate", true);
        boolean callAlerts = prefs.getBoolean("callAlerts", true);
        Set<String> blocked = loadBlockedIds(prefs);

        // Fallback: query chats directly if /pings security rules aren't deployed yet
        try {
            JSONObject body = new JSONObject();
            JSONObject sq = new JSONObject();
            sq.put("from", new JSONArray().put(new JSONObject().put("collectionId", "chats")));
            sq.put("where", new JSONObject().put("fieldFilter", new JSONObject()
                .put("field", new JSONObject().put("fieldPath", "participants"))
                .put("op", "ARRAY_CONTAINS")
                .put("value", new JSONObject().put("stringValue", myUid))));
            body.put("structuredQuery", sq);

            JSONArray arr = runQuery(projectId, idToken, body);
            if (arr != null) {
                long newestSeen = prefs.getLong("lastMsgAt", 0L);
                long maxAt = newestSeen;
                boolean seeding = (newestSeen == 0L);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject doc = arr.optJSONObject(i) != null ? arr.optJSONObject(i).optJSONObject("document") : null;
                    if (doc == null) continue;
                    String fullName = doc.optString("name", "");
                    String chatId = fullName.contains("/") ? fullName.substring(fullName.lastIndexOf('/') + 1) : "";
                    JSONObject f = doc.optJSONObject("fields");
                    if (f == null) continue;
                    String senderId = readStringField(f, "lastMessageSenderId");
                    String status = readStringField(f, "lastMessageStatus");
                    String text = readStringField(f, "lastMessageText");
                    long atMs = readTimestampMillis(f, "lastMessageAt");
                    if (atMs > maxAt) maxAt = atMs;
                    if (!seeding && atMs > newestSeen && !text.isEmpty() && !myUid.equals(senderId) && !blocked.contains(senderId)) {
                        boolean isGroup = f.optJSONObject("isGroup") != null && f.optJSONObject("isGroup").optBoolean("booleanValue", false);
                        String title = isGroup ? readStringField(f, "groupName") : readParticipantName(f, senderId);
                        String msgId = readStringField(f, "lastMessageId");
                        String dedupKey = !msgId.isEmpty() ? msgId : (chatId + "|" + atMs);
                        TextifyNativePlugin.showNativeNotification(this, title.isEmpty() ? "Textify" : title, text, chatId, false, sound, vibrate, dedupKey);
                        if ("sent".equals(status) && !chatId.isEmpty()) {
                            markChatDeliveredRest(projectId, idToken, chatId, myUid);
                        }
                    }
                }
                if (maxAt > 0L) prefs.edit().putLong("lastMsgAt", maxAt).apply();
            }
        } catch (Exception ignored) {}

        // Fallback: query calls directly
        if (!callAlerts) return;
        try {
            JSONObject body = new JSONObject();
            JSONObject sq = new JSONObject();
            sq.put("from", new JSONArray().put(new JSONObject().put("collectionId", "calls")));
            sq.put("where", new JSONObject().put("fieldFilter", new JSONObject()
                .put("field", new JSONObject().put("fieldPath", "participants"))
                .put("op", "ARRAY_CONTAINS")
                .put("value", new JSONObject().put("stringValue", myUid))));
            body.put("structuredQuery", sq);

            JSONArray arr = runQuery(projectId, idToken, body);
            if (arr != null) {
                long savedCallAt = prefs.getLong("lastCallAt", 0L);
                long maxCall = savedCallAt;
                boolean seeding = (savedCallAt == 0L);
                long now = System.currentTimeMillis();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject doc = arr.optJSONObject(i) != null ? arr.optJSONObject(i).optJSONObject("document") : null;
                    if (doc == null) continue;
                    JSONObject f = doc.optJSONObject("fields");
                    if (f == null) continue;
                    String calleeId = readStringField(f, "calleeId");
                    String callerId = readStringField(f, "callerId");
                    String status = readStringField(f, "status");
                    long callAt = readLongField(f, "callerCreatedAt");
                    if (callAt <= 0L) callAt = readTimestampMillis(f, "createdAt");
                    if (callAt > maxCall) maxCall = callAt;
                    if (!seeding && callAt > savedCallAt && myUid.equals(calleeId) && "ringing".equals(status)
                        && (now - callAt) < 120_000L && !blocked.contains(callerId)) {
                        String callerName = readStringField(f, "callerName");
                        String callType = readStringField(f, "type");
                        String fullName = doc.optString("name", "");
                        String callId = fullName.contains("/") ? fullName.substring(fullName.lastIndexOf('/') + 1) : "";
                        String dedupKey = "call:" + (!callId.isEmpty() ? callId : String.valueOf(callAt));
                        TextifyNativePlugin.showNativeNotification(
                            this,
                            "Incoming " + ("video".equals(callType) ? "video" : "voice") + " call",
                            (callerName.isEmpty() ? "Friend" : callerName) + " is calling you…",
                            "",
                            true,
                            sound,
                            vibrate,
                            dedupKey
                        );
                    }
                }
                if (maxCall > 0L) prefs.edit().putLong("lastCallAt", maxCall).apply();
            }
        } catch (Exception ignored) {}
    }

    private JSONArray runQuery(String projectId, String idToken, JSONObject body) {
        HttpURLConnection conn = null;
        try {
            String endpoint = "https://firestore.googleapis.com/v1/projects/" + projectId
                + "/databases/(default)/documents:runQuery";
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Authorization", "Bearer " + idToken);
            conn.setRequestProperty("Content-Type", "application/json");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            if (conn.getResponseCode() == 200) {
                return new JSONArray(readStream(conn.getInputStream()));
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private void markChatDeliveredRest(String projectId, String idToken, String chatId, String myUid) {
        HttpURLConnection getConn = null;
        HttpURLConnection patchConn = null;
        try {
            String endpoint = "https://firestore.googleapis.com/v1/projects/" + projectId
                + "/databases/(default)/documents/chats/" + URLEncoder.encode(chatId, "UTF-8");
            getConn = (HttpURLConnection) new URL(endpoint).openConnection();
            getConn.setRequestMethod("GET");
            getConn.setConnectTimeout(6000);
            getConn.setReadTimeout(6000);
            getConn.setRequestProperty("Authorization", "Bearer " + idToken);
            if (getConn.getResponseCode() != 200) return;
            JSONObject doc = new JSONObject(readStream(getConn.getInputStream()));
            JSONObject f = doc.optJSONObject("fields");
            if (f == null) return;
            String senderId = readStringField(f, "lastMessageSenderId");
            String status = readStringField(f, "lastMessageStatus");
            if (myUid.equals(senderId) || !"sent".equals(status)) return;

            // Use POST + X-HTTP-Method-Override: PATCH because Android HttpURLConnection rejects raw PATCH
            String patchUrl = endpoint + "?updateMask.fieldPaths=lastMessageStatus";
            patchConn = (HttpURLConnection) new URL(patchUrl).openConnection();
            patchConn.setRequestMethod("POST");
            patchConn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            patchConn.setRequestProperty("Authorization", "Bearer " + idToken);
            patchConn.setRequestProperty("Content-Type", "application/json");
            patchConn.setConnectTimeout(6000);
            patchConn.setReadTimeout(6000);
            patchConn.setDoOutput(true);
            JSONObject payload = new JSONObject().put("fields", new JSONObject()
                .put("lastMessageStatus", new JSONObject().put("stringValue", "delivered")));
            try (OutputStream os = patchConn.getOutputStream()) {
                os.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }
            patchConn.getResponseCode();
        } catch (Exception ignored) {
        } finally {
            if (getConn != null) getConn.disconnect();
            if (patchConn != null) patchConn.disconnect();
        }
    }

    private static String readStringField(JSONObject fields, String key) {
        JSONObject v = fields.optJSONObject(key);
        return v == null ? "" : v.optString("stringValue", "");
    }

    private static String readParticipantName(JSONObject fields, String senderId) {
        try {
            JSONObject pp = fields.optJSONObject("participantProfiles");
            JSONObject ppFields = pp != null ? pp.optJSONObject("mapValue") : null;
            ppFields = ppFields != null ? ppFields.optJSONObject("fields") : null;
            JSONObject senderObj = ppFields != null ? ppFields.optJSONObject(senderId) : null;
            JSONObject sFields = senderObj != null ? senderObj.optJSONObject("mapValue") : null;
            sFields = sFields != null ? sFields.optJSONObject("fields") : null;
            String n = sFields != null ? readStringField(sFields, "name") : "";
            return n.isEmpty() ? "New message" : n;
        } catch (Exception ignored) {
            return "New message";
        }
    }

    private static long readLongField(JSONObject fields, String key) {
        JSONObject v = fields.optJSONObject(key);
        if (v == null) return 0L;
        if (v.has("integerValue")) {
            try { return Long.parseLong(v.optString("integerValue", "0")); } catch (Exception ignored) {}
        }
        if (v.has("doubleValue")) return (long) v.optDouble("doubleValue", 0.0);
        return 0L;
    }

    private static long readTimestampMillis(JSONObject fields, String key) {
        JSONObject v = fields.optJSONObject(key);
        if (v == null) return 0L;
        if (v.has("integerValue") || v.has("doubleValue")) return readLongField(fields, key);
        String ts = v.optString("timestampValue", "");
        if (ts.isEmpty()) return 0L;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                return java.time.Instant.parse(ts).toEpochMilli();
            }
        } catch (Exception ignored) {}
        return 0L;
    }

    private static String readStream(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
        }
        return sb.toString();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "Background connection",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Keeps Textify connected for messages and calls even when closed");
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 3010, open, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_textify)
            .setColor(0xFFEF8826)
            .setContentTitle("Textify")
            .setContentText("Connected · Ready for messages & calls")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pi)
            .build();
    }
}
"""
)

# 5b. BootReceiver: restart native background sync after reboot/update/task removal (Android 15 safe!)
boot_receiver = Path("android/app/src/main/java/com/textify/app/BootReceiver.java")
boot_receiver.write_text(
    """package com.textify.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.core.content.ContextCompat;

public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
            && !TextifyKeepAliveService.ACTION_RESTART.equals(action)) {
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences(TextifyKeepAliveService.PREFS, Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("enabled", true);
        String uid = prefs.getString("uid", "");
        String refresh = prefs.getString("refreshToken", "");
        if (!enabled || uid.isEmpty() || refresh.isEmpty()) return;
        try {
            Intent svc = new Intent(context, TextifyKeepAliveService.class);
            svc.setAction(TextifyKeepAliveService.ACTION_START);
            ContextCompat.startForegroundService(context, svc);
        } catch (Exception ignored) {
            // Safely ignore ForegroundServiceStartNotAllowedException on Android 14/15
        }
    }
}
"""
)

# 6. Official Capacitor Plugin registered BEFORE super.onCreate() — zero load race!
plugin_java = Path("android/app/src/main/java/com/textify/app/TextifyNativePlugin.java")
plugin_java.write_text(
    """package com.textify.app;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;

@CapacitorPlugin(name = "TextifyNative")
public class TextifyNativePlugin extends Plugin {
    static final int NOTIF_REQUEST_CODE = 2002;
    static final String EXTRA_CHAT_ID = "openChatId";
    private static final Object DEDUP_LOCK = new Object();
    private static final int MAX_DEDUP_KEYS = 60;
    private static volatile TextifyNativePlugin instance;
    private int notifCounter = 100;

    @Override
    public void load() {
        super.load();
        instance = this;
    }

    static void emitScreenShareFrame(String dataUrl) {
        TextifyNativePlugin inst = instance;
        if (inst == null || dataUrl == null) return;
        JSObject ret = new JSObject();
        ret.put("data", dataUrl);
        inst.notifyListeners("screenFrame", ret);
    }

    static void emitScreenShareStopped() {
        TextifyNativePlugin inst = instance;
        if (inst == null) return;
        inst.notifyListeners("screenStopped", new JSObject());
    }

    static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null) return;

        Uri msgSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes msgAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        Uri callSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        AudioAttributes callAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        createChannel(nm, "textify_msg_sv", "Messages (Sound & Vibrate)", true, true, msgSound, msgAttrs);
        createChannel(nm, "textify_msg_s", "Messages (Sound only)", true, false, msgSound, msgAttrs);
        createChannel(nm, "textify_msg_v", "Messages (Vibrate only)", false, true, null, null);
        createChannel(nm, "textify_msg_silent", "Messages (Silent)", false, false, null, null);

        createChannel(nm, "textify_call_sv", "Calls (Sound & Vibrate)", true, true, callSound, callAttrs);
        createChannel(nm, "textify_call_s", "Calls (Sound only)", true, false, callSound, callAttrs);
        createChannel(nm, "textify_call_v", "Calls (Vibrate only)", false, true, null, null);
        createChannel(nm, "textify_call_silent", "Calls (Silent)", false, false, null, null);
    }

    private static void createChannel(
        NotificationManager nm,
        String id,
        String name,
        boolean sound,
        boolean vibrate,
        Uri soundUri,
        AudioAttributes attrs
    ) {
        NotificationChannel ch = new NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Textify real-time alerts");
        ch.enableVibration(vibrate);
        if (sound && soundUri != null) {
            ch.setSound(soundUri, attrs);
        } else {
            ch.setSound(null, null);
        }
        nm.createNotificationChannel(ch);
    }

    private static String pickChannelId(boolean isCall, boolean sound, boolean vibrate) {
        String prefix = isCall ? "textify_call_" : "textify_msg_";
        if (sound && vibrate) return prefix + "sv";
        if (sound) return prefix + "s";
        if (vibrate) return prefix + "v";
        return prefix + "silent";
    }

    private boolean hasNotifPermission() {
        return hasNotifPermissionStatic(getContext());
    }

    static boolean hasNotifPermissionStatic(Context ctx) {
        boolean enabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            enabled = enabled && ContextCompat.checkSelfPermission(
                ctx, Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return enabled;
    }

    private static boolean shouldPostNotification(Context ctx, String dedupKey, String fallbackFingerprint) {
        synchronized (DEDUP_LOCK) {
            SharedPreferences prefs = ctx.getSharedPreferences(TextifyKeepAliveService.PREFS, Context.MODE_PRIVATE);
            String key = dedupKey == null ? "" : dedupKey.trim();
            if (!key.isEmpty()) {
                try {
                    JSONArray arr = new JSONArray(prefs.getString("notified_keys", "[]"));
                    for (int i = 0; i < arr.length(); i++) {
                        if (key.equals(arr.optString(i, ""))) {
                            return false;
                        }
                    }
                    JSONArray next = new JSONArray();
                    int start = Math.max(0, arr.length() - (MAX_DEDUP_KEYS - 1));
                    for (int i = start; i < arr.length(); i++) {
                        next.put(arr.optString(i, ""));
                    }
                    next.put(key);
                    prefs.edit().putString("notified_keys", next.toString()).apply();
                    return true;
                } catch (Exception ignored) {
                    // Fall through to time-window fingerprint if prefs JSON is corrupted
                }
            }
            if (fallbackFingerprint != null && !fallbackFingerprint.isEmpty()) {
                long now = System.currentTimeMillis();
                String lastFp = prefs.getString("last_fp", "");
                long lastFpMs = prefs.getLong("last_fp_ms", 0L);
                if (fallbackFingerprint.equals(lastFp) && (now - lastFpMs) < 12_000L) {
                    return false;
                }
                prefs.edit()
                    .putString("last_fp", fallbackFingerprint)
                    .putLong("last_fp_ms", now)
                    .apply();
            }
            return true;
        }
    }

    static boolean showNativeNotification(
        Context ctx,
        String title,
        String body,
        String chatId,
        boolean isCall,
        boolean sound,
        boolean vibrate,
        String dedupKey
    ) {
        return "shown".equals(showNativeNotificationStatus(ctx, title, body, chatId, isCall, sound, vibrate, dedupKey));
    }

    static String showNativeNotificationStatus(
        Context ctx,
        String title,
        String body,
        String chatId,
        boolean isCall,
        boolean sound,
        boolean vibrate,
        String dedupKey
    ) {
        if (!hasNotifPermissionStatic(ctx)) return "permission_denied";
        String safeChat = chatId != null ? chatId : "";
        String safeTitle = title != null && !title.isEmpty() ? title : "Textify";
        String safeBody = body != null ? body : "New message";
        String fp = safeChat + "|" + safeTitle + "|" + safeBody;
        if (!shouldPostNotification(ctx, dedupKey, fp)) {
            return "duplicate";
        }
        try {
            ensureChannels(ctx);

            Intent launch = new Intent(ctx, MainActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            if (!safeChat.isEmpty()) {
                launch.putExtra(EXTRA_CHAT_ID, safeChat);
            }
            int id = isCall ? 999 : (!safeChat.isEmpty()
                ? Math.abs(safeChat.hashCode())
                : (int) (System.currentTimeMillis() & 0x7FFFFFF));
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pi = PendingIntent.getActivity(ctx, id, launch, flags);

            String channelId = pickChannelId(isCall, sound, vibrate);
            int defaults = 0;
            if (sound) defaults |= NotificationCompat.DEFAULT_SOUND;
            if (vibrate) defaults |= NotificationCompat.DEFAULT_VIBRATE;

            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, channelId)
                .setSmallIcon(R.drawable.ic_stat_textify)
                .setColor(0xFFEF8826)
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                .setPriority(isCall ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_HIGH)
                .setCategory(isCall
                    ? NotificationCompat.CATEGORY_CALL
                    : NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setDefaults(defaults)
                .setContentIntent(pi);

            if (isCall) {
                builder.setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
                boolean allowFull = true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    NotificationManager nm = ctx.getSystemService(NotificationManager.class);
                    allowFull = nm != null && nm.canUseFullScreenIntent();
                }
                if (allowFull) {
                    builder.setFullScreenIntent(pi, true);
                }
            }
            if (!sound) builder.setSilent(true);

            NotificationManagerCompat.from(ctx).notify(id, builder.build());
            return "shown";
        } catch (Exception ignored) {
            return "notify_failed";
        }
    }

    @PluginMethod
    public void isNotificationsEnabled(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("enabled", hasNotifPermission());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotifications(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (hasNotifPermission()) {
                JSObject ret = new JSObject();
                ret.put("enabled", true);
                call.resolve(ret);
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                boolean granted = ContextCompat.checkSelfPermission(
                    getContext(), Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED;
                if (!granted && !MainActivity.notifPromptedOnce) {
                    MainActivity.notifPromptedOnce = true;
                    ActivityCompat.requestPermissions(
                        getActivity(),
                        new String[] { Manifest.permission.POST_NOTIFICATIONS },
                        NOTIF_REQUEST_CODE
                    );
                    JSObject ret = new JSObject();
                    ret.put("requested", true);
                    call.resolve(ret);
                    return;
                }
            }
            try {
                Intent settings = new Intent();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    settings.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    settings.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
                } else {
                    settings.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    settings.setData(Uri.parse("package:" + getContext().getPackageName()));
                }
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settings);
            } catch (Exception ignored) {}
            JSObject ret = new JSObject();
            ret.put("openedSettings", true);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void consumePendingChatId(PluginCall call) {
        String value = MainActivity.pendingChatId;
        MainActivity.pendingChatId = "";
        JSObject ret = new JSObject();
        ret.put("chatId", value == null ? "" : value);
        call.resolve(ret);
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        String title = call.getString("title", "Textify");
        String body = call.getString("body", "New message");
        String chatId = call.getString("chatId", "");
        String dedupKey = call.getString("dedupKey", "");
        boolean isCall = Boolean.TRUE.equals(call.getBoolean("isCall", false));
        boolean sound = !Boolean.FALSE.equals(call.getBoolean("sound", true));
        boolean vibrate = !Boolean.FALSE.equals(call.getBoolean("vibrate", true));

        getActivity().runOnUiThread(() -> {
            String status = showNativeNotificationStatus(
                getContext(), title, body, chatId, isCall, sound, vibrate, dedupKey
            );
            JSObject ret = new JSObject();
            ret.put("shown", "shown".equals(status));
            if (!"shown".equals(status)) ret.put("reason", status);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void setStatusBarStyle(PluginCall call) {
        boolean isDark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            try {
                WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(
                    getActivity().getWindow(),
                    getActivity().getWindow().getDecorView()
                );
                ctrl.setAppearanceLightStatusBars(!isDark);
                ctrl.setAppearanceLightNavigationBars(!isDark);
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void startScreenShare(PluginCall call) {
        try {
            MediaProjectionManager mpm = (MediaProjectionManager)
                getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
            if (mpm == null) {
                call.reject("Screen capture unavailable on this device.");
                return;
            }
            Intent captureIntent = mpm.createScreenCaptureIntent();
            startActivityForResult(call, captureIntent, "handleScreenShareResult");
        } catch (Exception ex) {
            call.reject(ex.getMessage() != null ? ex.getMessage() : "Could not start screen share.");
        }
    }

    @ActivityCallback
    private void handleScreenShareResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Screen share cancelled.");
            return;
        }
        try {
            Intent svc = new Intent(getContext(), ScreenShareService.class);
            svc.setAction(ScreenShareService.ACTION_START);
            svc.putExtra(ScreenShareService.EXTRA_RESULT_CODE, result.getResultCode());
            svc.putExtra(ScreenShareService.EXTRA_RESULT_DATA, result.getData());
            ContextCompat.startForegroundService(getContext(), svc);
            JSObject ret = new JSObject();
            ret.put("started", true);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject(ex.getMessage() != null ? ex.getMessage() : "Could not start screen share service.");
        }
    }

    @PluginMethod
    public void stopScreenShare(PluginCall call) {
        try {
            Intent svc = new Intent(getContext(), ScreenShareService.class);
            svc.setAction(ScreenShareService.ACTION_STOP);
            getContext().startService(svc);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void setKeepAliveEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        try {
            Intent svc = new Intent(getContext(), TextifyKeepAliveService.class);
            if (enabled) {
                svc.setAction(TextifyKeepAliveService.ACTION_START);
                ContextCompat.startForegroundService(getContext(), svc);
            } else {
                svc.setAction(TextifyKeepAliveService.ACTION_STOP);
                getContext().startService(svc);
            }
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void isIgnoringBatteryOptimizations(PluginCall call) {
        boolean ignoring = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            ignoring = pm == null || pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        }
        JSObject ret = new JSObject();
        ret.put("ignoring", ignoring);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    i.setData(Uri.parse("package:" + getContext().getPackageName()));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(i);
                } catch (Exception ex) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(fallback);
                    } catch (Exception ignored) {}
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void syncBackgroundSession(PluginCall call) {
        try {
            android.content.SharedPreferences prefs =
                getContext().getSharedPreferences(TextifyKeepAliveService.PREFS, Context.MODE_PRIVATE);
            String prevUid = prefs.getString("uid", "");
            String nextUid = call.getString("uid", "");
            boolean enabled = !Boolean.FALSE.equals(call.getBoolean("enabled", true));
            org.json.JSONArray blockedArr = new org.json.JSONArray();
            com.getcapacitor.JSArray rawBlocked = call.getArray("blockedIds");
            if (rawBlocked != null) {
                for (int i = 0; i < rawBlocked.length(); i++) {
                    String item = rawBlocked.optString(i, "");
                    if (!item.isEmpty()) blockedArr.put(item);
                }
            }
            android.content.SharedPreferences.Editor ed = prefs.edit()
                .putBoolean("enabled", enabled)
                .putString("uid", nextUid)
                .putString("idToken", call.getString("idToken", ""))
                .putString("refreshToken", call.getString("refreshToken", ""))
                .putLong("tokenExpiryMs", call.getDouble("tokenExpiryMs", 0.0).longValue())
                .putString("apiKey", call.getString("apiKey", ""))
                .putString("projectId", call.getString("projectId", ""))
                .putBoolean("sound", !Boolean.FALSE.equals(call.getBoolean("sound", true)))
                .putBoolean("vibrate", !Boolean.FALSE.equals(call.getBoolean("vibrate", true)))
                .putBoolean("callAlerts", !Boolean.FALSE.equals(call.getBoolean("callAlerts", true)))
                .putString("blockedIds", blockedArr.toString());

            // Seed timestamps on first login/account switch so old history never spams notifications
            if (!nextUid.equals(prevUid) || prefs.getLong("lastMsgAt", 0L) == 0L) {
                long now = System.currentTimeMillis();
                ed.putLong("lastMsgAt", now);
                ed.putLong("lastCallAt", now);
                if (!nextUid.equals(prevUid)) {
                    ed.remove("notified_keys").remove("last_fp").remove("last_fp_ms");
                }
            }
            ed.apply();

            Intent svc = new Intent(getContext(), TextifyKeepAliveService.class);
            if (enabled && nextUid != null && !nextUid.isEmpty()) {
                svc.setAction(TextifyKeepAliveService.ACTION_START);
                ContextCompat.startForegroundService(getContext(), svc);
            } else {
                svc.setAction(TextifyKeepAliveService.ACTION_STOP);
                getContext().startService(svc);
            }
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void clearBackgroundSession(PluginCall call) {
        try {
            getContext()
                .getSharedPreferences(TextifyKeepAliveService.PREFS, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .apply();
            Intent svc = new Intent(getContext(), TextifyKeepAliveService.class);
            svc.setAction(TextifyKeepAliveService.ACTION_STOP);
            getContext().startService(svc);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void canUseFullScreenIntent(PluginCall call) {
        boolean allowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = getContext().getSystemService(NotificationManager.class);
            allowed = nm != null && nm.canUseFullScreenIntent();
        }
        JSObject ret = new JSObject();
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestFullScreenIntentPermission(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                try {
                    Intent i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                    i.setData(Uri.parse("package:" + getContext().getPackageName()));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(i);
                } catch (Exception ignored) {}
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void openEmail(PluginCall call) {
        String to = call.getString("to", "anupsoni.in@gmail.com");
        String subject = call.getString("subject", "Textify Support");
        String body = call.getString("body", "");

        getActivity().runOnUiThread(() -> {
            String mailtoUri = "mailto:" + Uri.encode(to)
                + "?subject=" + Uri.encode(subject)
                + "&body=" + Uri.encode(body);
            try {
                Intent gmail = new Intent(Intent.ACTION_SENDTO, Uri.parse(mailtoUri));
                gmail.setPackage("com.google.android.gm");
                gmail.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(gmail);
                call.resolve();
                return;
            } catch (ActivityNotFoundException ignored) {}
            try {
                Intent generic = new Intent(Intent.ACTION_SENDTO, Uri.parse(mailtoUri));
                generic.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(Intent.createChooser(generic, "Email Textify Support"));
                call.resolve();
            } catch (Exception ex) {
                call.reject("No email app found on this device.");
            }
        });
    }
}
"""
)

# 7. MainActivity: register TextifyNativePlugin BEFORE super.onCreate(), dispatch textify-resume, keep light bars
main_java = Path("android/app/src/main/java/com/textify/app/MainActivity.java")
main_java.write_text(
    """package com.textify.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.SystemBarStyle;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int PERM_REQUEST_CODE = 2001;
    static volatile String pendingChatId = "";
    static volatile boolean notifPromptedOnce = false;
    static volatile boolean isForeground = false;
    private OnBackPressedCallback backCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TextifyNativePlugin.class);
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        EdgeToEdge.enable(
            this,
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        );
        WindowInsetsControllerCompat barCtrl =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        barCtrl.setAppearanceLightStatusBars(true);
        barCtrl.setAppearanceLightNavigationBars(true);

        TextifyNativePlugin.ensureChannels(this);
        captureLaunchChat(getIntent());

        List<String> needed = new ArrayList<>();
        String[] basePerms = new String[] {
            Manifest.permission.CAMERA,
            Manifest.permission.RECORD_AUDIO
        };
        for (String p : basePerms) {
            if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) {
                needed.add(p);
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS);
                notifPromptedOnce = true;
            }
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), PERM_REQUEST_CODE);
        }

        backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "window.__textifyHandleBack ? window.__textifyHandleBack() : false",
                        value -> {
                            if (!"true".equals(value)) {
                                runOnUiThread(() -> {
                                    backCallback.setEnabled(false);
                                    getOnBackPressedDispatcher().onBackPressed();
                                    backCallback.setEnabled(true);
                                });
                            }
                        }
                    );
                } else {
                    backCallback.setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    backCallback.setEnabled(true);
                }
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backCallback);
    }

    @Override
    public void onResume() {
        super.onResume();
        isForeground = true;
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().evaluateJavascript(
                "window.dispatchEvent(new Event('textify-resume')); if (window.__textifyResume) { window.__textifyResume(); }",
                null
            );
        }
    }

    @Override
    public void onPause() {
        isForeground = false;
        super.onPause();
    }

    @Override
    public void onDestroy() {
        isForeground = false;
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String chatId = captureLaunchChat(intent);
        if (!chatId.isEmpty() && bridge != null && bridge.getWebView() != null) {
            String jsArg = JSONObject.quote(chatId);
            runOnUiThread(() ->
                bridge.getWebView().evaluateJavascript(
                    "if (window.__textifyOpenChat) { window.__textifyOpenChat(" + jsArg + "); }",
                    null
                )
            );
        }
    }

    private String captureLaunchChat(Intent intent) {
        if (intent == null) return "";
        String chatId = intent.getStringExtra(TextifyNativePlugin.EXTRA_CHAT_ID);
        if (chatId != null && !chatId.isEmpty()) {
            pendingChatId = chatId;
            return chatId;
        }
        return "";
    }
}
"""
)
print("Configured Android v1.0.9: shared native notification dedup cache, background sync service, BootReceiver, full-screen call alerts, ScreenShareService, TextifyNativePlugin, MainActivity, Manifest.")