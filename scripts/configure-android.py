from pathlib import Path
import re

# 1. AndroidManifest permissions, FCM MessagingService & defaults (NO persistent keep-alive service!)
manifest = Path("android/app/src/main/AndroidManifest.xml")
txt = manifest.read_text()

# Remove deprecated keep-alive / battery / boot permissions if present from older runs
for legacy_perm in [
    "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
    "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
    "android.permission.RECEIVE_BOOT_COMPLETED",
]:
    txt = re.sub(
        rf'\s*<uses-permission[^>]*android:name="{re.escape(legacy_perm)}"[^>]*/>',
        "",
        txt,
    )

# Remove legacy keep-alive service & boot receiver if present
txt = re.sub(
    r'\s*<service[^>]*android:name="\.TextifyKeepAliveService"[\s\S]*?/>',
    "",
    txt,
)
txt = re.sub(
    r'\s*<receiver[^>]*android:name="\.BootReceiver"[\s\S]*?</receiver>',
    "",
    txt,
)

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
    '    <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />',
    '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />',
    '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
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

app_components_block = ""
if "ScreenShareService" not in txt:
    app_components_block += (
        '        <service\n'
        '            android:name=".ScreenShareService"\n'
        '            android:exported="false"\n'
        '            android:foregroundServiceType="mediaProjection" />\n'
    )
if "TextifyMessagingService" not in txt:
    app_components_block += (
        '        <service\n'
        '            android:name=".TextifyMessagingService"\n'
        '            android:exported="false">\n'
        '            <intent-filter>\n'
        '                <action android:name="com.google.firebase.MESSAGING_EVENT" />\n'
        '            </intent-filter>\n'
        '        </service>\n'
    )
if "IncomingCallActivity" not in txt:
    app_components_block += (
        '        <activity\n'
        '            android:name=".IncomingCallActivity"\n'
        '            android:exported="false"\n'
        '            android:launchMode="singleTop"\n'
        '            android:excludeFromRecents="true"\n'
        '            android:showWhenLocked="true"\n'
        '            android:turnScreenOn="true"\n'
        '            android:configChanges="orientation|screenSize|keyboardHidden"\n'
        '            android:theme="@style/AppTheme.NoActionBar" />\n'
    )
if "com.google.firebase.messaging.default_notification_icon" not in txt:
    app_components_block += (
        '        <meta-data\n'
        '            android:name="com.google.firebase.messaging.default_notification_icon"\n'
        '            android:resource="@drawable/ic_stat_textify" />\n'
    )
if "com.google.firebase.messaging.default_notification_color" not in txt:
    app_components_block += (
        '        <meta-data\n'
        '            android:name="com.google.firebase.messaging.default_notification_color"\n'
        '            android:resource="@color/textify_notif_accent" />\n'
    )
if "com.google.firebase.messaging.default_notification_channel_id" not in txt:
    app_components_block += (
        '        <meta-data\n'
        '            android:name="com.google.firebase.messaging.default_notification_channel_id"\n'
        '            android:value="textify_msg_sv" />\n'
    )
if "UpdateFileProvider" not in txt:
    app_components_block += (
        '        <provider\n'
        '            android:name=".UpdateFileProvider"\n'
        '            android:authorities="${applicationId}.updater"\n'
        '            android:exported="false"\n'
        '            android:grantUriPermissions="true">\n'
        '            <meta-data\n'
        '                android:name="android.support.FILE_PROVIDER_PATHS"\n'
        '                android:resource="@xml/update_paths" />\n'
        '        </provider>\n'
    )

if app_components_block:
    txt = txt.replace("    </application>", app_components_block + "    </application>")

if "showWhenLocked" not in txt and 'android:name=".MainActivity"' in txt:
    txt = txt.replace(
        'android:name=".MainActivity"',
        'android:name=".MainActivity"\n            android:showWhenLocked="true"\n            android:turnScreenOn="true"\n            android:windowSoftInputMode="adjustResize"',
        1,
    )
elif "windowSoftInputMode" not in txt and 'android:name=".MainActivity"' in txt:
    txt = txt.replace(
        'android:name=".MainActivity"',
        'android:name=".MainActivity"\n            android:windowSoftInputMode="adjustResize"',
        1,
    )

manifest.write_text(txt)

# 2. Bump monotonic versionCode/versionName from package.json, wire permanent signingConfig
#    (so every future APK updates cleanly in place without uninstalling!), disable aggressive R8
#    shrinking, and add Firebase Messaging & WorkManager dependencies.
import json
pkg_version = json.loads(Path("package.json").read_text())["version"]
parts = [int(x) for x in re.findall(r"\d+", pkg_version)[:3]]
while len(parts) < 3:
    parts.append(0)
computed_version_code = parts[0] * 10000 + parts[1] * 100 + parts[2]

gradle = Path("android/app/build.gradle")
g_txt = gradle.read_text().replace("minifyEnabled true", "minifyEnabled false")
g_txt = re.sub(r'versionCode\s+\d+', f'versionCode {computed_version_code}', g_txt, count=1)
g_txt = re.sub(r'versionName\s+"[^"]*"', f'versionName "{pkg_version}"', g_txt, count=1)

signing_block = """    signingConfigs {
        textifyPermanent {
            def ksPath = System.getenv("TEXTIFY_KEYSTORE_PATH")
            if (ksPath != null && new File(ksPath).exists()) {
                storeFile file(ksPath)
                storeType "PKCS12"
                storePassword System.getenv("TEXTIFY_KEYSTORE_PASS")
                keyAlias System.getenv("TEXTIFY_KEY_ALIAS") ?: "textify"
                keyPassword System.getenv("TEXTIFY_KEY_PASS") ?: System.getenv("TEXTIFY_KEYSTORE_PASS")
            }
        }
    }
"""
if "textifyPermanent" not in g_txt and "    buildTypes {" in g_txt:
    g_txt = g_txt.replace("    buildTypes {", signing_block + "    buildTypes {", 1)
    g_txt = g_txt.replace(
        "        release {",
        "        debug {\n            if (System.getenv(\"TEXTIFY_KEYSTORE_PATH\")) {\n                signingConfig signingConfigs.textifyPermanent\n            }\n        }\n        release {\n            if (System.getenv(\"TEXTIFY_KEYSTORE_PATH\")) {\n                signingConfig signingConfigs.textifyPermanent\n            }",
        1,
    )

fcm_deps = (
    "    implementation platform('com.google.firebase:firebase-bom:33.7.0')\n"
    "    implementation 'com.google.firebase:firebase-messaging'\n"
    "    implementation 'androidx.work:work-runtime:2.9.1'\n"
)
if "com.google.firebase:firebase-messaging" not in g_txt:
    anchor = "dependencies {\n"
    if anchor in g_txt:
        g_txt = g_txt.replace(anchor, anchor + fcm_deps, 1)
    else:
        g_txt += "\ndependencies {\n" + fcm_deps + "}\n"

gradle.write_text(g_txt)

# 3. Ensure Notification Accent Color exists in res/values/colors.xml
colors_xml = Path("android/app/src/main/res/values/colors.xml")
colors_xml.parent.mkdir(parents=True, exist_ok=True)
if colors_xml.exists():
    c_txt = colors_xml.read_text()
    if "textify_notif_accent" not in c_txt:
        c_txt = c_txt.replace(
            "</resources>",
            '    <color name="textify_notif_accent">#EF8826</color>\n</resources>',
        )
        colors_xml.write_text(c_txt)
else:
    colors_xml.write_text(
        """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="textify_notif_accent">#EF8826</color>
</resources>
"""
    )

# 3b. Monochrome white 24x24dp notification small icon (prevents adaptive-icon drops on ColorOS/Android 12+)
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

# 3c. Unstretched layer-list splash drawable (fixed dp centered logo, NEVER squeezed!)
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

# 3d. Android 12+ native launch splash theme (#FFFBF6 + Textify logo, zero blue Capacitor X or stretch!)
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

# Clean up any legacy Java files if re-running locally on an existing android/ dir
for legacy_file in [
    "android/app/src/main/java/com/textify/app/TextifyKeepAliveService.java",
    "android/app/src/main/java/com/textify/app/BootReceiver.java",
]:
    p = Path(legacy_file)
    if p.exists():
        p.unlink()

# 4. Native Android MediaProjection Foreground Service (real screen capture inside APK!)
update_paths_xml = Path("android/app/src/main/res/xml/update_paths.xml")
update_paths_xml.parent.mkdir(parents=True, exist_ok=True)
update_paths_xml.write_text(
    """<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="updates" path="updates/" />
</paths>
"""
)

update_provider_java = Path("android/app/src/main/java/com/textify/app/UpdateFileProvider.java")
update_provider_java.parent.mkdir(parents=True, exist_ok=True)
update_provider_java.write_text(
    """package com.textify.app;

import androidx.core.content.FileProvider;

/** Dedicated FileProvider authority (${applicationId}.updater) for in-app APK updates. */
public class UpdateFileProvider extends FileProvider {
}
"""
)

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
    private static final int STOPPED_NOTIF_ID = 3002;
    private static final long STOPPED_TIMEOUT_MS = 1800L;
    private static final int MAX_DIM = 540;
    private static final long MIN_FRAME_INTERVAL_MS = 220;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread captureThread;
    private Handler captureHandler;
    private volatile long lastFrameMs = 0;
    private volatile boolean stopping = false;
    private volatile boolean stoppedNotifPosted = false;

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
            stoppedNotifPosted = false;
            cancelStoppedNotification(this);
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

    static void cancelOngoingNotification(Context ctx) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIF_ID);
        } catch (Exception ignored) {}
    }

    static void cancelStoppedNotification(Context ctx) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(STOPPED_NOTIF_ID);
        } catch (Exception ignored) {}
    }

    private void removeOngoingNotification() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {}
        cancelOngoingNotification(this);
    }

    private void showStoppedNotification() {
        if (stoppedNotifPosted) return;
        stoppedNotifPosted = true;
        final Context appCtx = getApplicationContext();
        try {
            ensureChannel();
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationCompat.Builder b = new NotificationCompat.Builder(appCtx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_textify)
                .setColor(0xFFEF8826)
                .setContentTitle("Screen sharing stopped")
                .setContentText("Your screen is no longer being shared.")
                .setOngoing(false)
                .setAutoCancel(true)
                .setSilent(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                b.setTimeoutAfter(STOPPED_TIMEOUT_MS);
            }
            nm.notify(STOPPED_NOTIF_ID, b.build());
            new Handler(Looper.getMainLooper()).postDelayed(
                () -> cancelStoppedNotification(appCtx),
                STOPPED_TIMEOUT_MS
            );
        } catch (Exception ignored) {}
    }

    private void cleanupAndStop(boolean notifyJs) {
        boolean wasActive = (mediaProjection != null || virtualDisplay != null || imageReader != null);
        if (stopping) {
            removeOngoingNotification();
            stopSelf();
            return;
        }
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
        removeOngoingNotification();
        if (wasActive && notifyJs) {
            showStoppedNotification();
        }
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

# 5. WorkManager worker that reliably marks BOTH the specific message doc and chat preview
#    as "delivered" over Firestore REST (even when the app is closed / in Doze!).
delivered_worker = Path("android/app/src/main/java/com/textify/app/DeliveredReceiptWorker.java")
delivered_worker.write_text(
    """package com.textify.app;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.work.Data;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public class DeliveredReceiptWorker extends Worker {
    public static final String KEY_CHAT_ID = "chatId";
    public static final String KEY_MSG_ID = "msgId";

    public DeliveredReceiptWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        // v1.1.5: Push notifications alone are NEVER treated as successful delivery
        // acknowledgements. Real delivery acks are emitted strictly AFTER the message
        // is durably committed to IndexedDB inside the app. Disarm any legacy queued jobs.
        // (Static REST helpers below remain for TextifyMessagingService.onNewToken and IncomingCallActivity.)
        return Result.success();
    }

    static String ensureFreshToken(SharedPreferences prefs, String apiKey, String refreshToken, boolean force) {
        String idToken = prefs.getString("idToken", "");
        long expiryMs = prefs.getLong("tokenExpiryMs", 0L);
        long now = System.currentTimeMillis();
        if (!force && !idToken.isEmpty() && now < expiryMs - 300_000L) {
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
        return force ? "" : idToken;
    }

    static RestResponse httpGet(String endpoint, String idToken) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Authorization", "Bearer " + idToken);
            int code = conn.getResponseCode();
            String body = code == 200 ? readStream(conn.getInputStream()) : "";
            return new RestResponse(code, body);
        } catch (Exception ignored) {
            return new RestResponse(-1, "");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    static int httpPatch(String endpoint, String idToken, JSONObject payload) {
        HttpURLConnection conn = null;
        try {
            // POST + X-HTTP-Method-Override: PATCH because Android HttpURLConnection rejects raw PATCH
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            conn.setRequestProperty("Authorization", "Bearer " + idToken);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }
            return conn.getResponseCode();
        } catch (Exception ignored) {
            return -1;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    static String readString(JSONObject fields, String key) {
        JSONObject v = fields.optJSONObject(key);
        return v == null ? "" : v.optString("stringValue", "");
    }

    static String readStream(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
        }
        return sb.toString();
    }

    static final class RestResponse {
        final int code;
        final String body;
        RestResponse(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }
}
"""
)

# 6. FirebaseMessagingService: true OS-level wake-up for closed/Doze/Recents-removed apps!
messaging_service = Path("android/app/src/main/java/com/textify/app/TextifyMessagingService.java")
messaging_service.write_text(
    """package com.textify.app;

import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.net.URLEncoder;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public class TextifyMessagingService extends FirebaseMessagingService {

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        if (token.isEmpty()) return;
        SharedPreferences prefs = getSharedPreferences(TextifyNativePlugin.PREFS, MODE_PRIVATE);
        String deviceId = TextifyNativePlugin.getOrCreateDeviceId(this);
        prefs.edit().putString("fcmToken", token).apply();

        // Notify WebView immediately if running
        TextifyNativePlugin.emitFcmToken(token, deviceId);

        // Also persist rotated token directly via Firestore REST if signed in (works even when app is closed!)
        String uid = prefs.getString("uid", "");
        String refreshToken = prefs.getString("refreshToken", "");
        String apiKey = prefs.getString("apiKey", "");
        String projectId = prefs.getString("projectId", "");
        boolean callAlerts = prefs.getBoolean("callAlerts", true);
        if (uid.isEmpty() || refreshToken.isEmpty() || apiKey.isEmpty() || projectId.isEmpty()) {
            return;
        }
        try {
            String idToken = DeliveredReceiptWorker.ensureFreshToken(prefs, apiKey, refreshToken, false);
            if (idToken == null || idToken.isEmpty()) return;

            SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            iso.setTimeZone(TimeZone.getTimeZone("UTC"));
            String nowIso = iso.format(new Date());

            String endpoint = "https://firestore.googleapis.com/v1/projects/" + projectId
                + "/databases/(default)/documents/users/" + URLEncoder.encode(uid, "UTF-8")
                + "/devices/" + URLEncoder.encode(deviceId, "UTF-8")
                + "?updateMask.fieldPaths=token"
                + "&updateMask.fieldPaths=platform"
                + "&updateMask.fieldPaths=callAlerts"
                + "&updateMask.fieldPaths=updatedAt";

            JSONObject fields = new JSONObject()
                .put("token", new JSONObject().put("stringValue", token))
                .put("platform", new JSONObject().put("stringValue", "android"))
                .put("callAlerts", new JSONObject().put("booleanValue", callAlerts))
                .put("updatedAt", new JSONObject().put("timestampValue", nowIso));

            int code = DeliveredReceiptWorker.httpPatch(endpoint, idToken, new JSONObject().put("fields", fields));
            if (code == 401) {
                idToken = DeliveredReceiptWorker.ensureFreshToken(prefs, apiKey, refreshToken, true);
                if (idToken != null && !idToken.isEmpty()) {
                    DeliveredReceiptWorker.httpPatch(endpoint, idToken, new JSONObject().put("fields", fields));
                }
            }
        } catch (Exception ignored) {
            // Next app launch will re-register the cached token cleanly
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Map<String, String> data = remoteMessage.getData();
        if (data == null || data.isEmpty()) return;

        SharedPreferences prefs = getSharedPreferences(TextifyNativePlugin.PREFS, MODE_PRIVATE);
        String myUid = prefs.getString("uid", "");
        if (myUid.isEmpty()) return;

        String type = safe(data.get("type"));
        String chatId = safe(data.get("chatId"));
        String msgId = safe(data.get("msgId"));
        String callId = safe(data.get("callId"));
        String senderId = safe(data.get("senderId"));
        String title = safe(data.get("title"));
        String body = safe(data.get("body"));
        boolean isCall = "call".equals(type) || "1".equals(safe(data.get("isCall")));
        long tsMs = parseLong(data.get("ts"));

        // Self-push & blocked-user safety guards
        if (!senderId.isEmpty() && myUid.equals(senderId)) return;
        if (!senderId.isEmpty() && loadBlockedIds(prefs).contains(senderId)) return;

        boolean sound = prefs.getBoolean("sound", true);
        boolean vibrate = prefs.getBoolean("vibrate", true);
        boolean callAlerts = prefs.getBoolean("callAlerts", true);

        if (isCall) {
            if (!callAlerts) return;
            // Drop expired ringing pushes (older than 90s)
            if (tsMs > 0 && (System.currentTimeMillis() - tsMs) > 90_000L) return;
            // When app is visible, IncomingCallModal handles ringing in-app without duplicate shade alert
            if (MainActivity.isForeground) return;
            if (!callId.isEmpty() && callId.equals(IncomingCallActivity.activeCallId)) return;

            String callerName = safe(data.get("callerName"));
            if (callerName.isEmpty()) {
                callerName = body.replace(" is calling you…", "").replace(" is calling you...", "").trim();
            }
            if (callerName.isEmpty()) callerName = "Friend";
            String callerHandle = safe(data.get("callerHandle"));
            if (callerHandle.isEmpty()) callerHandle = "@friend";
            String rawType = safe(data.get("callType"));
            String callType = ("video".equalsIgnoreCase(rawType) || title.toLowerCase(Locale.US).contains("video"))
                ? "video"
                : "voice";
            String dedupKey = "call:" + (!callId.isEmpty() ? callId : String.valueOf(tsMs));
            TextifyNativePlugin.showIncomingCallNotification(
                this,
                callId,
                senderId,
                callerName,
                callerHandle,
                callType,
                title.isEmpty() ? ("Incoming " + callType + " call") : title,
                body.isEmpty() ? (callerName + " is calling you…") : body,
                sound,
                vibrate,
                dedupKey
            );
            return;
        }

        // v1.1.5: Do NOT mark messages delivered from an FCM push notification alone!
        // Messages remain preserved in Firebase until the app durably commits them to
        // local IndexedDB and sends a verified delivery acknowledgement.

        // Suppress OS alert ONLY when user is actively viewing this exact conversation in foreground
        if (MainActivity.isForeground && !chatId.isEmpty() && chatId.equals(MainActivity.activeChatId)) {
            return;
        }

        String dedupKey = !msgId.isEmpty() ? msgId : (chatId + "|" + tsMs);
        TextifyNativePlugin.showNativeNotification(
            this,
            title.isEmpty() ? "Textify" : title,
            body.isEmpty() ? "New message" : body,
            chatId,
            false,
            sound,
            vibrate,
            dedupKey
        );
    }

    private void enqueueDeliveredReceipt(String chatId, String msgId) {
        try {
            Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
            Data data = new Data.Builder()
                .putString(DeliveredReceiptWorker.KEY_CHAT_ID, chatId)
                .putString(DeliveredReceiptWorker.KEY_MSG_ID, msgId)
                .build();
            OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(DeliveredReceiptWorker.class)
                .setConstraints(constraints)
                .setInputData(data)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.SECONDS)
                .build();
            WorkManager.getInstance(this).enqueueUniqueWork(
                "deliver_" + msgId,
                ExistingWorkPolicy.KEEP,
                req
            );
        } catch (Exception ignored) {
            // Next foreground open will also mark delivered/read cleanly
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

    private static String safe(String s) {
        return s == null ? "" : s;
    }

    private static long parseLong(String s) {
        if (s == null || s.isEmpty()) return 0L;
        try {
            return Long.parseLong(s);
        } catch (Exception ignored) {
            return 0L;
        }
    }
}
"""
)

# 6b. Pure native IncomingCallActivity: appears FIRST over lockscreen / before Splash & Home!
incoming_call_java = Path("android/app/src/main/java/com/textify/app/IncomingCallActivity.java")
incoming_call_java.write_text(
    """package com.textify.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.net.URLEncoder;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

public class IncomingCallActivity extends Activity {
    static volatile String activeCallId = "";

    private String callId = "";
    private String callerId = "";
    private String callerName = "Friend";
    private String callerHandle = "@friend";
    private String callType = "voice";

    private MediaPlayer ringPlayer;
    private Vibrator vibrator;
    private ScheduledExecutorService poller;
    private volatile boolean handled = false;
    private TextView nameView;
    private TextView initialView;
    private TextView subtitleView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            );
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getWindow().setStatusBarColor(0xFFFFFBF6);
            getWindow().setNavigationBarColor(0xFFFFFBF6);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        readCallExtras(getIntent());
        activeCallId = callId;
        buildUi();
        startRinging();
        startStatusPolling();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readCallExtras(intent);
        activeCallId = callId;
        refreshUi();
    }

    private void readCallExtras(Intent intent) {
        if (intent == null) return;
        callId = safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALL_ID));
        callerId = safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALLER_ID));
        String n = safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALLER_NAME));
        callerName = n.isEmpty() ? "Friend" : n;
        String h = safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALLER_HANDLE));
        callerHandle = h.isEmpty() ? "@friend" : h;
        callType = "video".equalsIgnoreCase(safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALL_TYPE)))
            ? "video"
            : "voice";
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()
        ));
    }

    private String initialsOf(String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty()) return "T";
        String[] parts = trimmed.split("\\\\s+");
        if (parts.length >= 2) {
            return ("" + parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
        }
        return trimmed.substring(0, Math.min(2, trimmed.length())).toUpperCase();
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xFFFFFBF6);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setPadding(dp(24), dp(52), dp(24), dp(56));

        // Brand badge
        TextView brand = new TextView(this);
        brand.setText("Textify");
        brand.setTextColor(0xFF501B00);
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brand.setLetterSpacing(-0.02f);
        root.addView(brand);

        // Top spacer
        View topSpacer = new View(this);
        root.addView(topSpacer, new LinearLayout.LayoutParams(1, 0, 1f));

        // Halo + Orange ring + Initial circle
        FrameLayout haloFrame = new FrameLayout(this);
        GradientDrawable halo = new GradientDrawable();
        halo.setShape(GradientDrawable.OVAL);
        halo.setColor(0xFFFBDAB7);
        haloFrame.setBackground(halo);
        FrameLayout.LayoutParams ringLp = new FrameLayout.LayoutParams(dp(156), dp(156), Gravity.CENTER);

        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setColor(0xFFFCEBD8);
        ring.setStroke(dp(4), 0xFFEF8826);

        initialView = new TextView(this);
        initialView.setBackground(ring);
        initialView.setGravity(Gravity.CENTER);
        initialView.setTextColor(0xFF501B00);
        initialView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 48);
        initialView.setTypeface(Typeface.DEFAULT_BOLD);
        haloFrame.addView(initialView, ringLp);

        LinearLayout.LayoutParams haloLp = new LinearLayout.LayoutParams(dp(188), dp(188));
        haloLp.gravity = Gravity.CENTER_HORIZONTAL;
        root.addView(haloFrame, haloLp);

        nameView = new TextView(this);
        nameView.setTextColor(0xFF501B00);
        nameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        nameView.setTypeface(Typeface.DEFAULT_BOLD);
        nameView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams nameLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        nameLp.topMargin = dp(24);
        root.addView(nameView, nameLp);

        subtitleView = new TextView(this);
        subtitleView.setTextColor(0xFF68594F);
        subtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        subtitleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subLp.topMargin = dp(6);
        root.addView(subtitleView, subLp);

        // Bottom spacer
        View botSpacer = new View(this);
        root.addView(botSpacer, new LinearLayout.LayoutParams(1, 0, 1.1f));

        // Decline & Answer row
        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER);

        actions.addView(buildActionColumn(0xFFEB522A, "Decline", true, v -> handleDecline()));
        View gap = new View(this);
        actions.addView(gap, new LinearLayout.LayoutParams(dp(64), 1));
        actions.addView(buildActionColumn(0xFF24B452, "Answer", false, v -> handleAnswer()));

        root.addView(actions);
        refreshUi();
        setContentView(root);
    }

    private void refreshUi() {
        if (initialView != null) initialView.setText(initialsOf(callerName));
        if (nameView != null) nameView.setText(callerName);
        if (subtitleView != null) {
            subtitleView.setText("video".equals(callType) ? "Incoming Video Call…" : "Incoming Voice Call…");
        }
    }

    private LinearLayout buildActionColumn(int bgColor, String label, boolean declineIcon, View.OnClickListener click) {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);

        FrameLayout btn = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(bgColor);
        btn.setBackground(bg);
        btn.setElevation(dp(6));
        btn.setContentDescription(label);
        btn.setOnClickListener(click);

        View glyph = new CallGlyphView(this, declineIcon);
        FrameLayout.LayoutParams glp = new FrameLayout.LayoutParams(dp(30), dp(30), Gravity.CENTER);
        btn.addView(glyph, glp);

        col.addView(btn, new LinearLayout.LayoutParams(dp(70), dp(70)));

        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(0xFF24160E);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        tlp.topMargin = dp(8);
        col.addView(tv, tlp);
        return col;
    }

    private void startRinging() {
        SharedPreferences prefs = getSharedPreferences(TextifyNativePlugin.PREFS, MODE_PRIVATE);
        boolean sound = prefs.getBoolean("sound", true);
        boolean vibrate = prefs.getBoolean("vibrate", true);

        if (sound) {
            try {
                Uri ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                if (ringUri != null) {
                    ringPlayer = new MediaPlayer();
                    ringPlayer.setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    );
                    ringPlayer.setDataSource(this, ringUri);
                    ringPlayer.setLooping(true);
                    ringPlayer.prepare();
                    ringPlayer.start();
                }
            } catch (Exception ignored) {
                ringPlayer = null;
            }
        }

        if (vibrate) {
            try {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator()) {
                    long[] pattern = new long[] { 0, 650, 450 };
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                    } else {
                        vibrator.vibrate(pattern, 0);
                    }
                }
            } catch (Exception ignored) {
                vibrator = null;
            }
        }
    }

    private void stopRinging() {
        try {
            if (ringPlayer != null) {
                if (ringPlayer.isPlaying()) ringPlayer.stop();
                ringPlayer.release();
                ringPlayer = null;
            }
        } catch (Exception ignored) {}
        try {
            if (vibrator != null) {
                vibrator.cancel();
                vibrator = null;
            }
        } catch (Exception ignored) {}
    }

    private void startStatusPolling() {
        if (callId.isEmpty()) return;
        poller = Executors.newSingleThreadScheduledExecutor();
        poller.scheduleAtFixedRate(() -> {
            if (handled) return;
            try {
                SharedPreferences prefs = getSharedPreferences(TextifyNativePlugin.PREFS, MODE_PRIVATE);
                String refreshToken = prefs.getString("refreshToken", "");
                String apiKey = prefs.getString("apiKey", "");
                String projectId = prefs.getString("projectId", "");
                if (refreshToken.isEmpty() || apiKey.isEmpty() || projectId.isEmpty()) return;

                String idToken = DeliveredReceiptWorker.ensureFreshToken(prefs, apiKey, refreshToken, false);
                if (idToken == null || idToken.isEmpty()) return;

                String endpoint = "https://firestore.googleapis.com/v1/projects/" + projectId
                    + "/databases/(default)/documents/calls/" + URLEncoder.encode(callId, "UTF-8");
                DeliveredReceiptWorker.RestResponse res = DeliveredReceiptWorker.httpGet(endpoint, idToken);
                if (res.code == 401) {
                    idToken = DeliveredReceiptWorker.ensureFreshToken(prefs, apiKey, refreshToken, true);
                    if (idToken != null && !idToken.isEmpty()) {
                        res = DeliveredReceiptWorker.httpGet(endpoint, idToken);
                    }
                }
                if (res.code == 200) {
                    JSONObject fields = new JSONObject(res.body).optJSONObject("fields");
                    String status = DeliveredReceiptWorker.readString(fields != null ? fields : new JSONObject(), "status");
                    if (!status.isEmpty() && !"ringing".equals(status)) {
                        runOnUiThread(() -> closeSilently(true));
                    }
                } else if (res.code == 404) {
                    runOnUiThread(() -> closeSilently(true));
                }
            } catch (Exception ignored) {}
        }, 2000L, 2000L, TimeUnit.MILLISECONDS);
    }

    private void stopPolling() {
        if (poller != null) {
            poller.shutdownNow();
            poller = null;
        }
    }

    private void closeSilently(boolean cancelNotif) {
        if (handled) return;
        handled = true;
        stopPolling();
        stopRinging();
        if (cancelNotif) {
            TextifyNativePlugin.cancelCallNotificationStatic(this);
        }
        if (callId.equals(activeCallId)) activeCallId = "";
        finish();
    }

    private void handleDecline() {
        if (handled) return;
        handled = true;
        stopPolling();
        stopRinging();
        TextifyNativePlugin.cancelCallNotificationStatic(this);
        if (callId.equals(activeCallId)) activeCallId = "";

        final String targetCallId = callId;
        if (!targetCallId.isEmpty()) {
            final Context appCtx = getApplicationContext();
            new Thread(() -> {
                try {
                    SharedPreferences prefs = appCtx.getSharedPreferences(TextifyNativePlugin.PREFS, MODE_PRIVATE);
                    String refreshToken = prefs.getString("refreshToken", "");
                    String apiKey = prefs.getString("apiKey", "");
                    String projectId = prefs.getString("projectId", "");
                    if (refreshToken.isEmpty() || apiKey.isEmpty() || projectId.isEmpty()) return;
                    String idToken = DeliveredReceiptWorker.ensureFreshToken(prefs, apiKey, refreshToken, false);
                    if (idToken == null || idToken.isEmpty()) return;
                    String endpoint = "https://firestore.googleapis.com/v1/projects/" + projectId
                        + "/databases/(default)/documents/calls/" + URLEncoder.encode(targetCallId, "UTF-8")
                        + "?updateMask.fieldPaths=status&updateMask.fieldPaths=durationSec";
                    JSONObject payload = new JSONObject().put("fields", new JSONObject()
                        .put("status", new JSONObject().put("stringValue", "declined"))
                        .put("durationSec", new JSONObject().put("integerValue", "0")));
                    int code = DeliveredReceiptWorker.httpPatch(endpoint, idToken, payload);
                    if (code == 401) {
                        idToken = DeliveredReceiptWorker.ensureFreshToken(prefs, apiKey, refreshToken, true);
                        if (idToken != null && !idToken.isEmpty()) {
                            DeliveredReceiptWorker.httpPatch(endpoint, idToken, payload);
                        }
                    }
                } catch (Exception ignored) {}
            }).start();
        }
        finish();
    }

    private void handleAnswer() {
        if (handled) return;
        handled = true;
        stopPolling();
        stopRinging();
        TextifyNativePlugin.cancelCallNotificationStatic(this);
        if (callId.equals(activeCallId)) activeCallId = "";

        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        open.putExtra(TextifyNativePlugin.EXTRA_CALL_ID, callId);
        open.putExtra(TextifyNativePlugin.EXTRA_CALLER_ID, callerId);
        open.putExtra(TextifyNativePlugin.EXTRA_CALLER_NAME, callerName);
        open.putExtra(TextifyNativePlugin.EXTRA_CALLER_HANDLE, callerHandle);
        open.putExtra(TextifyNativePlugin.EXTRA_CALL_TYPE, callType);
        open.putExtra(TextifyNativePlugin.EXTRA_AUTO_ACCEPT, true);
        startActivity(open);
        finish();
    }

    @Override
    public void onBackPressed() {
        // Silence ringer and dismiss full-screen view while keeping the notification tap active
        closeSilently(false);
    }

    @Override
    protected void onDestroy() {
        stopPolling();
        stopRinging();
        if (callId.equals(activeCallId)) activeCallId = "";
        super.onDestroy();
    }

    private static String safe(String s) {
        return s == null ? "" : s;
    }

    private static final class CallGlyphView extends View {
        private final boolean decline;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        CallGlyphView(Context ctx, boolean decline) {
            super(ctx);
            this.decline = decline;
            paint.setColor(Color.WHITE);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            paint.setStrokeWidth(Math.max(4f, w * 0.14f));
            canvas.save();
            if (decline) {
                canvas.rotate(135f, w / 2f, h / 2f);
            }
            Path p = new Path();
            p.moveTo(w * 0.22f, h * 0.26f);
            p.quadTo(w * 0.20f, h * 0.78f, w * 0.74f, h * 0.78f);
            canvas.drawPath(p, paint);
            paint.setStyle(Paint.Style.FILL);
            canvas.drawCircle(w * 0.26f, h * 0.24f, w * 0.11f, paint);
            canvas.drawCircle(w * 0.76f, h * 0.74f, w * 0.11f, paint);
            paint.setStyle(Paint.Style.STROKE);
            canvas.restore();
        }
    }
}
"""
)

# 7. Official Capacitor Plugin registered BEFORE super.onCreate() — FCM token, prefs, dedup, device auth & screen share
plugin_java = Path("android/app/src/main/java/com/textify/app/TextifyNativePlugin.java")
plugin_java.write_text(
    """package com.textify.app;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaScannerConnection;
import android.media.RingtoneManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "TextifyNative")
public class TextifyNativePlugin extends Plugin {
    static final String PREFS = "textify_fcm";
    static final int NOTIF_REQUEST_CODE = 2002;
    static final int CALL_NOTIF_ID = 999;
    static final String EXTRA_CHAT_ID = "openChatId";
    static final String EXTRA_CALL_ID = "openCallId";
    static final String EXTRA_CALLER_ID = "openCallerId";
    static final String EXTRA_CALLER_NAME = "openCallerName";
    static final String EXTRA_CALLER_HANDLE = "openCallerHandle";
    static final String EXTRA_CALL_TYPE = "openCallType";
    static final String EXTRA_AUTO_ACCEPT = "autoAcceptCall";
    private static final Object DEDUP_LOCK = new Object();
    private static final int MAX_DEDUP_KEYS = 60;
    private static volatile TextifyNativePlugin instance;
    private boolean callAudioActive = false;
    private int prevAudioMode = AudioManager.MODE_NORMAL;
    private AudioFocusRequest callFocusRequest = null;
    private final AudioManager.OnAudioFocusChangeListener callFocusListener = focusChange -> {};

    @Override
    public void load() {
        super.load();
        instance = this;
        cleanupStaleUpdateApk();
    }

    @Override
    protected void handleOnDestroy() {
        restoreCallAudio();
        super.handleOnDestroy();
    }

    static synchronized String getOrCreateDeviceId(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String existing = prefs.getString("deviceId", "");
        if (existing != null && !existing.isEmpty()) return existing;
        String generated = "and_" + UUID.randomUUID().toString().replace("-", "");
        prefs.edit().putString("deviceId", generated).apply();
        return generated;
    }

    static void emitFcmToken(String token, String deviceId) {
        TextifyNativePlugin inst = instance;
        if (inst == null || token == null || token.isEmpty()) return;
        JSObject ret = new JSObject();
        ret.put("token", token);
        ret.put("deviceId", deviceId);
        inst.notifyListeners("fcmToken", ret);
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
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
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

    static void cancelCallNotificationStatic(Context ctx) {
        try {
            NotificationManagerCompat.from(ctx).cancel(CALL_NOTIF_ID);
        } catch (Exception ignored) {}
    }

    static String showIncomingCallNotification(
        Context ctx,
        String callId,
        String callerId,
        String callerName,
        String callerHandle,
        String callType,
        String title,
        String body,
        boolean sound,
        boolean vibrate,
        String dedupKey
    ) {
        if (!hasNotifPermissionStatic(ctx)) return "permission_denied";
        String safeCallId = callId != null ? callId : "";
        String safeCallerName = (callerName != null && !callerName.isEmpty()) ? callerName : "Friend";
        String safeCallerHandle = (callerHandle != null && !callerHandle.isEmpty()) ? callerHandle : "@friend";
        String safeType = "video".equalsIgnoreCase(callType) ? "video" : "voice";
        String safeTitle = (title != null && !title.isEmpty()) ? title : ("Incoming " + safeType + " call");
        String safeBody = (body != null && !body.isEmpty()) ? body : (safeCallerName + " is calling you…");
        String fp = "call|" + safeCallId + "|" + safeCallerName;
        if (!shouldPostNotification(ctx, dedupKey, fp)) {
            return "duplicate";
        }
        try {
            ensureChannels(ctx);

            Intent fullIntent = new Intent(ctx, IncomingCallActivity.class);
            fullIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_NO_USER_ACTION
            );
            fullIntent.putExtra(EXTRA_CALL_ID, safeCallId);
            fullIntent.putExtra(EXTRA_CALLER_ID, callerId != null ? callerId : "");
            fullIntent.putExtra(EXTRA_CALLER_NAME, safeCallerName);
            fullIntent.putExtra(EXTRA_CALLER_HANDLE, safeCallerHandle);
            fullIntent.putExtra(EXTRA_CALL_TYPE, safeType);

            Intent answerIntent = new Intent(ctx, MainActivity.class);
            answerIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            answerIntent.putExtra(EXTRA_CALL_ID, safeCallId);
            answerIntent.putExtra(EXTRA_CALLER_ID, callerId != null ? callerId : "");
            answerIntent.putExtra(EXTRA_CALLER_NAME, safeCallerName);
            answerIntent.putExtra(EXTRA_CALLER_HANDLE, safeCallerHandle);
            answerIntent.putExtra(EXTRA_CALL_TYPE, safeType);
            answerIntent.putExtra(EXTRA_AUTO_ACCEPT, true);

            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent fullPi = PendingIntent.getActivity(ctx, CALL_NOTIF_ID, fullIntent, flags);
            PendingIntent answerPi = PendingIntent.getActivity(ctx, CALL_NOTIF_ID + 1, answerIntent, flags);

            String channelId = pickChannelId(true, sound, vibrate);
            int defaults = 0;
            if (sound) defaults |= NotificationCompat.DEFAULT_SOUND;
            if (vibrate) defaults |= NotificationCompat.DEFAULT_VIBRATE;

            NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, channelId)
                .setSmallIcon(R.drawable.ic_stat_textify)
                .setColor(0xFFEF8826)
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setAutoCancel(true)
                .setTimeoutAfter(60_000L)
                .setDefaults(defaults)
                .setContentIntent(fullPi)
                .addAction(0, "Answer", answerPi);

            boolean allowFull = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                NotificationManager nm = ctx.getSystemService(NotificationManager.class);
                allowFull = nm != null && nm.canUseFullScreenIntent();
            }
            if (allowFull) {
                builder.setFullScreenIntent(fullPi, true);
            }
            if (!sound) builder.setSilent(true);

            NotificationManagerCompat.from(ctx).notify(CALL_NOTIF_ID, builder.build());
            return "shown";
        } catch (Exception ignored) {
            return "notify_failed";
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
    public void getFcmToken(PluginCall call) {
        String deviceId = getOrCreateDeviceId(getContext());
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (!task.isSuccessful() || task.getResult() == null || task.getResult().isEmpty()) {
                    call.reject("FCM token unavailable (verify google-services.json and Play Services).");
                    return;
                }
                String token = task.getResult();
                getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .putString("fcmToken", token)
                    .apply();
                JSObject ret = new JSObject();
                ret.put("token", token);
                ret.put("deviceId", deviceId);
                call.resolve(ret);
            });
        } catch (Exception ex) {
            call.reject(ex.getMessage() != null ? ex.getMessage() : "FCM initialization failed.");
        }
    }

    @PluginMethod
    public void setActiveChatId(PluginCall call) {
        String chatId = call.getString("chatId", "");
        MainActivity.activeChatId = chatId == null ? "" : chatId;
        call.resolve();
    }

    @PluginMethod
    public void syncPushPrefs(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String prevUid = prefs.getString("uid", "");
            String nextUid = call.getString("uid", "");
            String providedDeviceId = call.getString("deviceId", "");
            String deviceId = (providedDeviceId != null && !providedDeviceId.isEmpty())
                ? providedDeviceId
                : getOrCreateDeviceId(getContext());

            JSONArray blockedArr = new JSONArray();
            JSArray rawBlocked = call.getArray("blockedIds");
            if (rawBlocked != null) {
                for (int i = 0; i < rawBlocked.length(); i++) {
                    String item = rawBlocked.optString(i, "");
                    if (!item.isEmpty()) blockedArr.put(item);
                }
            }

            SharedPreferences.Editor ed = prefs.edit()
                .putString("uid", nextUid == null ? "" : nextUid)
                .putString("deviceId", deviceId)
                .putString("idToken", call.getString("idToken", ""))
                .putString("refreshToken", call.getString("refreshToken", ""))
                .putLong("tokenExpiryMs", call.getDouble("tokenExpiryMs", 0.0).longValue())
                .putString("apiKey", call.getString("apiKey", ""))
                .putString("projectId", call.getString("projectId", ""))
                .putBoolean("sound", !Boolean.FALSE.equals(call.getBoolean("sound", true)))
                .putBoolean("vibrate", !Boolean.FALSE.equals(call.getBoolean("vibrate", true)))
                .putBoolean("callAlerts", !Boolean.FALSE.equals(call.getBoolean("callAlerts", true)))
                .putString("blockedIds", blockedArr.toString());

            if (nextUid != null && !nextUid.equals(prevUid)) {
                ed.remove("notified_keys").remove("last_fp").remove("last_fp_ms");
            }
            ed.apply();
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void clearPushPrefs(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String deviceId = prefs.getString("deviceId", "");
            prefs.edit()
                .remove("uid")
                .remove("idToken")
                .remove("refreshToken")
                .remove("tokenExpiryMs")
                .remove("blockedIds")
                .remove("fcmToken")
                .remove("notified_keys")
                .remove("last_fp")
                .remove("last_fp_ms")
                .putString("deviceId", deviceId == null ? "" : deviceId)
                .apply();
            MainActivity.activeChatId = "";
            FirebaseMessaging.getInstance().deleteToken();
        } catch (Exception ignored) {}
        call.resolve();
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
    public void consumePendingCall(PluginCall call) {
        String raw = MainActivity.pendingCallJson;
        MainActivity.pendingCallJson = "";
        JSObject ret = new JSObject();
        if (raw == null || raw.isEmpty()) {
            ret.put("hasCall", false);
            call.resolve(ret);
            return;
        }
        try {
            JSONObject obj = new JSONObject(raw);
            String callId = obj.optString("callId", "");
            if (callId.isEmpty()) {
                ret.put("hasCall", false);
            } else {
                ret.put("hasCall", true);
                ret.put("callId", callId);
                ret.put("callerId", obj.optString("callerId", ""));
                ret.put("callerName", obj.optString("callerName", "Friend"));
                ret.put("callerHandle", obj.optString("callerHandle", "@friend"));
                ret.put("type", obj.optString("type", "voice"));
                ret.put("autoAccept", obj.optBoolean("autoAccept", false));
            }
        } catch (Exception ignored) {
            ret.put("hasCall", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelCallNotification(PluginCall call) {
        cancelCallNotificationStatic(getContext());
        call.resolve();
    }

    private boolean isDeviceAuthAvailable() {
        try {
            KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
            boolean keyguardSecure = km != null && km.isDeviceSecure();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                BiometricManager bm = getContext().getSystemService(BiometricManager.class);
                if (bm != null) {
                    int allowed = BiometricManager.Authenticators.BIOMETRIC_STRONG
                        | BiometricManager.Authenticators.BIOMETRIC_WEAK
                        | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
                    if (bm.canAuthenticate(allowed) == BiometricManager.BIOMETRIC_SUCCESS) {
                        return true;
                    }
                }
            }
            return keyguardSecure;
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void canUseDeviceAuth(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", isDeviceAuthAvailable());
        call.resolve(ret);
    }

    @PluginMethod
    public void authenticateDevice(PluginCall call) {
        String title = call.getString("title", "Unlock Textify");
        String subtitle = call.getString("subtitle", "Confirm your fingerprint, face, or phone lock");
        getActivity().runOnUiThread(() -> {
            if (!isDeviceAuthAvailable()) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("reason", "not_enrolled");
                call.resolve(ret);
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                try {
                    final boolean[] settled = new boolean[] { false };
                    int allowed = BiometricManager.Authenticators.BIOMETRIC_STRONG
                        | BiometricManager.Authenticators.BIOMETRIC_WEAK
                        | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
                    BiometricPrompt prompt = new BiometricPrompt.Builder(getContext())
                        .setTitle(title)
                        .setSubtitle(subtitle)
                        .setAllowedAuthenticators(allowed)
                        .build();
                    CancellationSignal signal = new CancellationSignal();
                    prompt.authenticate(
                        signal,
                        getContext().getMainExecutor(),
                        new BiometricPrompt.AuthenticationCallback() {
                            @Override
                            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                                if (settled[0]) return;
                                settled[0] = true;
                                JSObject ret = new JSObject();
                                ret.put("ok", true);
                                call.resolve(ret);
                            }

                            @Override
                            public void onAuthenticationError(int errorCode, CharSequence errString) {
                                if (settled[0]) return;
                                settled[0] = true;
                                JSObject ret = new JSObject();
                                ret.put("ok", false);
                                ret.put("reason",
                                    (errorCode == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                                        || errorCode == BiometricPrompt.BIOMETRIC_ERROR_CANCELED)
                                        ? "cancelled"
                                        : "failed");
                                call.resolve(ret);
                            }
                        }
                    );
                    return;
                } catch (Exception ignored) {
                    // Fall through to KeyguardManager below
                }
            }
            try {
                KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
                Intent confirm = km != null ? km.createConfirmDeviceCredentialIntent(title, subtitle) : null;
                if (confirm == null) {
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("reason", "not_enrolled");
                    call.resolve(ret);
                    return;
                }
                startActivityForResult(call, confirm, "handleDeviceAuthResult");
            } catch (Exception ex) {
                JSObject ret = new JSObject();
                ret.put("ok", false);
                ret.put("reason", "failed");
                call.resolve(ret);
            }
        });
    }

    @ActivityCallback
    private void handleDeviceAuthResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        boolean ok = result != null && result.getResultCode() == Activity.RESULT_OK;
        ret.put("ok", ok);
        if (!ok) ret.put("reason", "cancelled");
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
            ScreenShareService.cancelOngoingNotification(getContext());
            Intent svc = new Intent(getContext(), ScreenShareService.class);
            svc.setAction(ScreenShareService.ACTION_STOP);
            getContext().startService(svc);
        } catch (Exception ignored) {}
        call.resolve();
    }

    private void applyCallSpeakerDevice(AudioManager am, boolean speaker) {
        boolean routed = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                List<AudioDeviceInfo> devices = am.getAvailableCommunicationDevices();
                AudioDeviceInfo target = null;
                if (speaker) {
                    for (AudioDeviceInfo d : devices) {
                        if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                            target = d;
                            break;
                        }
                    }
                } else {
                    int[] preferredOrder = new int[] {
                        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                        AudioDeviceInfo.TYPE_BLE_HEADSET,
                        AudioDeviceInfo.TYPE_WIRED_HEADSET,
                        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
                        AudioDeviceInfo.TYPE_USB_HEADSET,
                        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                    };
                    for (int wantType : preferredOrder) {
                        for (AudioDeviceInfo d : devices) {
                            if (d.getType() == wantType) {
                                target = d;
                                break;
                            }
                        }
                        if (target != null) break;
                    }
                }
                if (target != null) {
                    routed = am.setCommunicationDevice(target);
                } else if (!speaker) {
                    am.clearCommunicationDevice();
                    routed = true;
                }
            } catch (Exception ignored) {
                routed = false;
            }
        }
        if (!routed) {
            try {
                am.setSpeakerphoneOn(speaker);
            } catch (Exception ignored) {}
        }
    }

    private void restoreCallAudio() {
        try {
            Context ctx = getContext();
            if (ctx == null) return;
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    try {
                        am.clearCommunicationDevice();
                    } catch (Exception ignored) {}
                }
                try {
                    am.setSpeakerphoneOn(false);
                } catch (Exception ignored) {}
                if (callAudioActive) {
                    try {
                        am.setMode(prevAudioMode == AudioManager.MODE_IN_COMMUNICATION ? AudioManager.MODE_NORMAL : prevAudioMode);
                    } catch (Exception ignored) {}
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            if (callFocusRequest != null) {
                                am.abandonAudioFocusRequest(callFocusRequest);
                                callFocusRequest = null;
                            }
                        } else {
                            am.abandonAudioFocus(callFocusListener);
                        }
                    } catch (Exception ignored) {}
                }
            }
            Activity act = getActivity();
            if (act != null && callAudioActive) {
                act.setVolumeControlStream(AudioManager.USE_DEFAULT_STREAM_TYPE);
            }
        } catch (Exception ignored) {
        } finally {
            callAudioActive = false;
        }
    }

    @PluginMethod
    public void setCallAudioRoute(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        boolean speaker = Boolean.TRUE.equals(call.getBoolean("speaker", true));
        Runnable task = () -> {
            JSObject ret = new JSObject();
            try {
                if (!active) {
                    restoreCallAudio();
                    ret.put("active", false);
                    ret.put("speaker", false);
                    ret.put("applied", true);
                    call.resolve(ret);
                    return;
                }
                AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
                if (am == null) {
                    ret.put("applied", false);
                    call.resolve(ret);
                    return;
                }
                if (!callAudioActive) {
                    prevAudioMode = am.getMode();
                    callAudioActive = true;
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            AudioAttributes attrs = new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build();
                            callFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                                .setAudioAttributes(attrs)
                                .setAcceptsDelayedFocusGain(false)
                                .setOnAudioFocusChangeListener(callFocusListener)
                                .build();
                            am.requestAudioFocus(callFocusRequest);
                        } else {
                            am.requestAudioFocus(
                                callFocusListener,
                                AudioManager.STREAM_VOICE_CALL,
                                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                            );
                        }
                    } catch (Exception ignored) {}
                    Activity act = getActivity();
                    if (act != null) {
                        act.setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);
                    }
                }
                am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                applyCallSpeakerDevice(am, speaker);
                ret.put("active", true);
                ret.put("speaker", speaker);
                ret.put("applied", true);
            } catch (Exception ex) {
                ret.put("applied", false);
            }
            call.resolve(ret);
        };
        Activity act = getActivity();
        if (act != null) {
            act.runOnUiThread(task);
        } else {
            task.run();
        }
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
    public void saveFileToDownloads(PluginCall call) {
        String rawName = call.getString("fileName", "textify_file");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String dataBase64 = call.getString("dataBase64", "");
        String folderKind = call.getString("folder", "downloads");

        if (dataBase64 == null || dataBase64.isEmpty()) {
            call.reject("Empty file data.");
            return;
        }
        // Strip optional data URL prefix if caller passed raw data URI
        int commaIdx = dataBase64.indexOf(',');
        if (commaIdx >= 0 && dataBase64.startsWith("data:")) {
            dataBase64 = dataBase64.substring(commaIdx + 1);
        }
        final String safeName = (rawName == null ? "textify_file" : rawName)
            .replace('/', '_')
            .replace('\\\\', '_')
            .replaceAll("[\\r\\n\\t]", "_")
            .trim();
        final String finalName = safeName.isEmpty() ? ("textify_" + System.currentTimeMillis()) : safeName;
        final String finalMime = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;
        final String cleanB64 = dataBase64;

        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);
                String humanFolder;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContext().getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, finalName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, finalMime);
                    Uri collection;
                    if ("pictures".equals(folderKind) || finalMime.startsWith("image/")) {
                        collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Textify");
                        humanFolder = "Pictures/Textify";
                    } else if ("movies".equals(folderKind) || finalMime.startsWith("video/")) {
                        collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Textify");
                        humanFolder = "Movies/Textify";
                    } else {
                        collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Textify");
                        humanFolder = "Downloads/Textify";
                    }
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri uri = resolver.insert(collection, values);
                    if (uri == null) {
                        call.reject("Could not create destination file.");
                        return;
                    }
                    try (OutputStream os = resolver.openOutputStream(uri)) {
                        if (os == null) {
                            resolver.delete(uri, null, null);
                            call.reject("Could not open file stream.");
                            return;
                        }
                        os.write(bytes);
                        os.flush();
                    } catch (Exception writeErr) {
                        resolver.delete(uri, null, null);
                        throw writeErr;
                    }
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(uri, done, null, null);
                } else {
                    File baseDir = "pictures".equals(folderKind) || finalMime.startsWith("image/")
                        ? Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
                        : "movies".equals(folderKind) || finalMime.startsWith("video/")
                            ? Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES)
                            : Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    File dir = new File(baseDir, "Textify");
                    if (!dir.exists() && !dir.mkdirs()) {
                        dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        if (dir == null) dir = getContext().getFilesDir();
                        humanFolder = dir.getAbsolutePath();
                    } else {
                        humanFolder = dir.getParentFile() != null
                            ? (dir.getParentFile().getName() + "/Textify")
                            : "Downloads/Textify";
                    }
                    File target = new File(dir, finalName);
                    try (FileOutputStream fos = new FileOutputStream(target)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    MediaScannerConnection.scanFile(
                        getContext(),
                        new String[] { target.getAbsolutePath() },
                        new String[] { finalMime },
                        null
                    );
                }

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("location", humanFolder + "/" + finalName);
                call.resolve(ret);
            } catch (Exception ex) {
                call.reject(ex.getMessage() != null ? ex.getMessage() : "Could not save file.");
            }
        }).start();
    }

    private static final Set<String> ALLOWED_UPDATE_HOSTS = new HashSet<>(Arrays.asList(
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com"
    ));

    private File getUpdateApkFile() {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return new File(dir, "Textify-update.apk");
    }

    private long getPackageVersionCode(PackageInfo info) {
        if (info == null) return 0L;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return info.getLongVersionCode();
        }
        return info.versionCode;
    }

    private PackageInfo getArchiveInfoCompat(String apkPath) {
        PackageManager pm = getContext().getPackageManager();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return pm.getPackageArchiveInfo(apkPath, PackageManager.PackageInfoFlags.of(0));
        }
        return pm.getPackageArchiveInfo(apkPath, 0);
    }

    private void cleanupStaleUpdateApk() {
        try {
            File apk = getUpdateApkFile();
            if (!apk.exists()) return;
            PackageInfo installed = getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            PackageInfo archived = getArchiveInfoCompat(apk.getAbsolutePath());
            if (archived == null || getPackageVersionCode(archived) <= getPackageVersionCode(installed)) {
                //noinspection ResultOfMethodCallIgnored
                apk.delete();
            }
        } catch (Exception ignored) {}
    }

    private boolean isAllowedUpdateUrl(String rawUrl) {
        try {
            URL u = new URL(rawUrl);
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost() == null ? "" : u.getHost().toLowerCase(java.util.Locale.US);
            return ALLOWED_UPDATE_HOSTS.contains(host);
        } catch (Exception ex) {
            return false;
        }
    }

    private boolean isApkZipMagic(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] magic = new byte[4];
            if (fis.read(magic) != 4) return false;
            return magic[0] == 0x50 && magic[1] == 0x4B && magic[2] == 0x03 && magic[3] == 0x04;
        } catch (Exception ex) {
            return false;
        }
    }

    private boolean canRequestInstallsCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return getContext().getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    @PluginMethod
    public void getAppVersionInfo(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            PackageInfo info = getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            ret.put("versionName", info.versionName != null ? info.versionName : "0.0.0");
            ret.put("versionCode", getPackageVersionCode(info));
        } catch (Exception ex) {
            ret.put("versionName", "");
            ret.put("versionCode", 0);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void canInstallUpdates(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("allowed", canRequestInstallsCompat());
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        Activity act = getActivity();
        if (act != null) {
            act.runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(intent);
                    } catch (Exception ignored) {}
                }
                call.resolve();
            });
        } else {
            call.resolve();
        }
    }

    @PluginMethod
    public void downloadUpdate(PluginCall call) {
        String rawUrl = call.getString("url", "");
        long expectedSize = call.getDouble("expectedSize", 0.0).longValue();
        if (rawUrl == null || !isAllowedUpdateUrl(rawUrl)) {
            call.reject("Blocked untrusted update URL.");
            return;
        }
        new Thread(() -> {
            File apkFile = getUpdateApkFile();
            File partFile = new File(apkFile.getParentFile(), "Textify-update.apk.part");
            HttpURLConnection conn = null;
            try {
                if (partFile.exists()) //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                if (apkFile.exists()) //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();

                String currentUrl = rawUrl;
                int responseCode = -1;
                for (int hops = 0; hops < 6; hops++) {
                    if (!isAllowedUpdateUrl(currentUrl)) {
                        call.reject("Blocked untrusted redirect host.");
                        return;
                    }
                    conn = (HttpURLConnection) new URL(currentUrl).openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("Accept", "application/octet-stream");
                    responseCode = conn.getResponseCode();
                    if (responseCode == HttpURLConnection.HTTP_MOVED_TEMP
                        || responseCode == HttpURLConnection.HTTP_MOVED_PERM
                        || responseCode == HttpURLConnection.HTTP_SEE_OTHER
                        || responseCode == 307
                        || responseCode == 308) {
                        String next = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (next == null || next.isEmpty()) {
                            call.reject("Invalid redirect during download.");
                            return;
                        }
                        currentUrl = next;
                        continue;
                    }
                    break;
                }
                if (conn == null || responseCode != HttpURLConnection.HTTP_OK) {
                    call.reject("Download failed (HTTP " + responseCode + ").");
                    return;
                }
                long total = conn.getContentLengthLong();
                if (total <= 0) total = expectedSize;
                long received = 0L;
                long lastEmit = 0L;
                byte[] buf = new byte[16 * 1024];
                try (InputStream is = conn.getInputStream();
                     FileOutputStream fos = new FileOutputStream(partFile)) {
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                        received += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit >= 120L) {
                            lastEmit = now;
                            int pct = total > 0 ? (int) Math.min(99L, (received * 100L) / total) : 0;
                            JSObject prog = new JSObject();
                            prog.put("received", received);
                            prog.put("total", total);
                            prog.put("percent", pct);
                            notifyListeners("updateProgress", prog);
                        }
                    }
                    fos.flush();
                }

                if (received < 1_000_000L || !isApkZipMagic(partFile)) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    call.reject("Downloaded file is not a valid APK.");
                    return;
                }

                PackageInfo archived = getArchiveInfoCompat(partFile.getAbsolutePath());
                if (archived == null || !getContext().getPackageName().equals(archived.packageName)) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                    call.reject("Update package does not match Textify.");
                    return;
                }

                if (!partFile.renameTo(apkFile)) {
                    call.reject("Could not finalize update file.");
                    return;
                }

                JSObject doneProg = new JSObject();
                doneProg.put("received", received);
                doneProg.put("total", Math.max(total, received));
                doneProg.put("percent", 100);
                notifyListeners("updateProgress", doneProg);

                JSObject ret = new JSObject();
                ret.put("downloaded", true);
                ret.put("size", received);
                ret.put("canInstall", canRequestInstallsCompat());
                call.resolve(ret);
            } catch (Exception ex) {
                if (partFile.exists()) //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                call.reject(ex.getMessage() != null ? ex.getMessage() : "Could not download update.");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void installDownloadedUpdate(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            File apkFile = getUpdateApkFile();
            if (!apkFile.exists()) {
                ret.put("launched", false);
                ret.put("error", "No downloaded update found. Please download again.");
                call.resolve(ret);
                return;
            }
            if (!canRequestInstallsCompat()) {
                ret.put("launched", false);
                ret.put("needsPermission", true);
                call.resolve(ret);
                return;
            }
            Context ctx = getContext();
            Uri apkUri = UpdateFileProvider.getUriForFile(
                ctx,
                ctx.getPackageName() + ".updater",
                apkFile
            );
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(apkUri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(install);
            ret.put("launched", true);
            call.resolve(ret);
        } catch (Exception ex) {
            ret.put("launched", false);
            ret.put("error", ex.getMessage() != null ? ex.getMessage() : "Could not open installer.");
            call.resolve(ret);
        }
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

# 8. MainActivity: track isForeground + activeChatId for exact FCM notification suppression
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
    static volatile String pendingCallJson = "";
    static volatile String activeChatId = "";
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

        // NOTE: Do NOT add manual IME bottom padding here — adjustResize + interactive-widget=resizes-content
        // already size the WebView flush above the keyboard; adding imeInsets.bottom causes a double-height gray gap.

        TextifyNativePlugin.ensureChannels(this);
        captureLaunchChat(getIntent());
        captureLaunchCall(getIntent());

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
        activeChatId = "";
        super.onPause();
    }

    @Override
    public void onDestroy() {
        isForeground = false;
        activeChatId = "";
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String callJson = captureLaunchCall(intent);
        if (!callJson.isEmpty() && bridge != null && bridge.getWebView() != null) {
            final String expected = callJson;
            runOnUiThread(() ->
                bridge.getWebView().evaluateJavascript(
                    "window.__textifyIncomingCall ? (window.__textifyIncomingCall(" + callJson + "), 'consumed') : 'pending'",
                    value -> {
                        if ("\\"consumed\\"".equals(value) && expected.equals(pendingCallJson)) {
                            pendingCallJson = "";
                        }
                    }
                )
            );
            return;
        }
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

    private String captureLaunchCall(Intent intent) {
        if (intent == null) return "";
        String callId = intent.getStringExtra(TextifyNativePlugin.EXTRA_CALL_ID);
        if (callId == null || callId.isEmpty()) return "";
        try {
            JSONObject obj = new JSONObject()
                .put("callId", callId)
                .put("callerId", safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALLER_ID)))
                .put("callerName", safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALLER_NAME)))
                .put("callerHandle", safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALLER_HANDLE)))
                .put("type", safe(intent.getStringExtra(TextifyNativePlugin.EXTRA_CALL_TYPE)))
                .put("autoAccept", intent.getBooleanExtra(TextifyNativePlugin.EXTRA_AUTO_ACCEPT, false));
            pendingCallJson = obj.toString();
            intent.removeExtra(TextifyNativePlugin.EXTRA_CALL_ID);
            TextifyNativePlugin.cancelCallNotificationStatic(this);
            return pendingCallJson;
        } catch (Exception ignored) {
            return "";
        }
    }

    private static String safe(String s) {
        return s == null ? "" : s;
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
print(f"Configured Android v{pkg_version} (versionCode {computed_version_code}): permanent signingConfig, IME adjustResize insets, IncomingCallActivity, BiometricPrompt/KeyguardManager device lock, FCM HTTP v1, DeliveredReceiptWorker.")
