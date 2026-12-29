from pathlib import Path

# 1. AndroidManifest permissions (Camera, Mic, Audio, Network, Location, Notifications, Vibrate)
manifest = Path("android/app/src/main/AndroidManifest.xml")
txt = manifest.read_text()
extra_perms = """    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.microphone" android:required="false" />
    <uses-feature android:name="android.hardware.location.gps" android:required="false" />
</manifest>"""
if "android.permission.POST_NOTIFICATIONS" not in txt:
    if "android.permission.CAMERA" not in txt:
        manifest.write_text(txt.replace("</manifest>", extra_perms))
    else:
        add = """    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />
</manifest>"""
        manifest.write_text(txt.replace("</manifest>", add))

# 2. Disable aggressive R8 shrinking so Capacitor WebView bridge stays intact
gradle = Path("android/app/build.gradle")
gradle.write_text(gradle.read_text().replace("minifyEnabled true", "minifyEnabled false"))

# 3. Runtime Camera + Mic + Notifications permissions, native heads-up notifications, & Back button handling
main_java = Path("android/app/src/main/java/com/textify/app/MainActivity.java")
main_java.write_text(
    """package com.textify.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int PERM_REQUEST_CODE = 2001;
    private static final int NOTIF_REQUEST_CODE = 2002;
    private static final String CHANNEL_MESSAGES = "textify_messages";
    private static final String CHANNEL_CALLS = "textify_calls";
    private static final String EXTRA_CHAT_ID = "openChatId";

    private OnBackPressedCallback backCallback;
    private volatile String pendingChatId = "";
    private int notifCounter = 100;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        createNotificationChannels();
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
            }
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), PERM_REQUEST_CODE);
        }

        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().addJavascriptInterface(new TextifyNativeBridge(), "TextifyNative");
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
        String chatId = intent.getStringExtra(EXTRA_CHAT_ID);
        if (chatId != null && !chatId.isEmpty()) {
            pendingChatId = chatId;
            return chatId;
        }
        return "";
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;

        Uri msgSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        AudioAttributes msgAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        NotificationChannel msgChannel = new NotificationChannel(
            CHANNEL_MESSAGES,
            "Messages",
            NotificationManager.IMPORTANCE_HIGH
        );
        msgChannel.setDescription("New Textify chat messages");
        msgChannel.enableVibration(true);
        msgChannel.setSound(msgSound, msgAttrs);
        nm.createNotificationChannel(msgChannel);

        Uri callSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        AudioAttributes callAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        NotificationChannel callChannel = new NotificationChannel(
            CHANNEL_CALLS,
            "Incoming calls",
            NotificationManager.IMPORTANCE_HIGH
        );
        callChannel.setDescription("Incoming Textify voice and video calls");
        callChannel.enableVibration(true);
        callChannel.setSound(callSound, callAttrs);
        nm.createNotificationChannel(callChannel);
    }

    private class TextifyNativeBridge {
        @JavascriptInterface
        public boolean isNotificationsEnabled() {
            boolean enabled = NotificationManagerCompat.from(MainActivity.this).areNotificationsEnabled();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                enabled = enabled && ContextCompat.checkSelfPermission(
                    MainActivity.this,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED;
            }
            return enabled;
        }

        @JavascriptInterface
        public void requestNotifications() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                        && ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.POST_NOTIFICATIONS
                        ) != PackageManager.PERMISSION_GRANTED) {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[] { Manifest.permission.POST_NOTIFICATIONS },
                        NOTIF_REQUEST_CODE
                    );
                }
            });
        }

        @JavascriptInterface
        public String consumePendingChatId() {
            String value = pendingChatId;
            pendingChatId = "";
            return value == null ? "" : value;
        }

        @JavascriptInterface
        public void showNotification(String title, String body, String chatId, boolean isCall) {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                            && ContextCompat.checkSelfPermission(
                                MainActivity.this,
                                Manifest.permission.POST_NOTIFICATIONS
                            ) != PackageManager.PERMISSION_GRANTED) {
                        return;
                    }
                    Intent launch = new Intent(MainActivity.this, MainActivity.class);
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
                    PendingIntent pi = PendingIntent.getActivity(MainActivity.this, id, launch, flags);

                    NotificationCompat.Builder builder = new NotificationCompat.Builder(
                        MainActivity.this,
                        isCall ? CHANNEL_CALLS : CHANNEL_MESSAGES
                    )
                        .setSmallIcon(getApplicationInfo().icon)
                        .setContentTitle(title != null && !title.isEmpty() ? title : "Textify")
                        .setContentText(body != null ? body : "New message")
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setCategory(isCall
                            ? NotificationCompat.CATEGORY_CALL
                            : NotificationCompat.CATEGORY_MESSAGE)
                        .setAutoCancel(true)
                        .setDefaults(NotificationCompat.DEFAULT_ALL)
                        .setContentIntent(pi);

                    NotificationManagerCompat.from(MainActivity.this).notify(id, builder.build());
                } catch (SecurityException ignored) {
                    // Permission denied at runtime
                }
            });
        }
    }
}
"""
)
print("Configured AndroidManifest.xml, build.gradle, and MainActivity.java (v1.0.3)")
