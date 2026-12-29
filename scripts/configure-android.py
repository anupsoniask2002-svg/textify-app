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
            android:foregroundServiceType="remoteMessaging" />
    </application>"""

if "ScreenShareService" not in txt:
    txt = txt.replace("    </application>", services_block)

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

# 5. Lightweight remoteMessaging Keep-Alive service so ColorOS/Android keeps
#    the WebView WebSocket alive while minimized (messages & calls arrive live!)
keepalive_service = Path("android/app/src/main/java/com/textify/app/TextifyKeepAliveService.java")
keepalive_service.write_text(
    """package com.textify.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

public class TextifyKeepAliveService extends Service {
    public static final String ACTION_START = "com.textify.app.KEEPALIVE_START";
    public static final String ACTION_STOP = "com.textify.app.KEEPALIVE_STOP";

    private static final String CHANNEL_ID = "textify_keep_alive";
    private static final int NOTIF_ID = 3010;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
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
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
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
        ch.setDescription("Keeps Textify connected for live messages and calls");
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
            .setContentText("Connected · Listening for messages and calls")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pi)
            .build();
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

@CapacitorPlugin(name = "TextifyNative")
public class TextifyNativePlugin extends Plugin {
    static final int NOTIF_REQUEST_CODE = 2002;
    static final String EXTRA_CHAT_ID = "openChatId";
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
        Context ctx = getContext();
        boolean enabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            enabled = enabled && ContextCompat.checkSelfPermission(
                ctx, Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return enabled;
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
        boolean isCall = Boolean.TRUE.equals(call.getBoolean("isCall", false));
        boolean sound = !Boolean.FALSE.equals(call.getBoolean("sound", true));
        boolean vibrate = !Boolean.FALSE.equals(call.getBoolean("vibrate", true));

        getActivity().runOnUiThread(() -> {
            if (!hasNotifPermission()) {
                JSObject ret = new JSObject();
                ret.put("shown", false);
                ret.put("reason", "permission_denied");
                call.resolve(ret);
                return;
            }
            try {
                Context ctx = getContext();
                ensureChannels(ctx);

                Intent launch = new Intent(ctx, MainActivity.class);
                launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                if (chatId != null && !chatId.isEmpty()) {
                    launch.putExtra(EXTRA_CHAT_ID, chatId);
                }
                int id = isCall ? 999 : ((chatId != null && !chatId.isEmpty())
                    ? Math.abs(chatId.hashCode())
                    : (notifCounter++));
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
                    .setContentTitle(title != null && !title.isEmpty() ? title : "Textify")
                    .setContentText(body != null ? body : "New message")
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(isCall
                        ? NotificationCompat.CATEGORY_CALL
                        : NotificationCompat.CATEGORY_MESSAGE)
                    .setAutoCancel(true)
                    .setDefaults(defaults)
                    .setContentIntent(pi);

                if (!sound) builder.setSilent(true);

                NotificationManagerCompat.from(ctx).notify(id, builder.build());
                JSObject ret = new JSObject();
                ret.put("shown", true);
                call.resolve(ret);
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("shown", false);
                ret.put("reason", ex.getMessage());
                call.resolve(ret);
            }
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
    private OnBackPressedCallback backCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TextifyNativePlugin.class);
        super.onCreate(savedInstanceState);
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
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().evaluateJavascript(
                "window.dispatchEvent(new Event('textify-resume')); if (window.__textifyResume) { window.__textifyResume(); }",
                null
            );
        }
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
print("Configured Android v1.0.7: ScreenShareService, TextifyKeepAliveService, TextifyNativePlugin, MainActivity, Manifest.")
