from pathlib import Path

# 1. AndroidManifest permissions (Camera, Mic, Audio, Network, Location, Notifications, Vibrate, Mailto queries)
manifest = Path("android/app/src/main/AndroidManifest.xml")
txt = manifest.read_text()

perms_block = """    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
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
    <queries>
        <package android:name="com.google.android.gm" />
        <intent>
            <action android:name="android.intent.action.SENDTO" />
            <data android:scheme="mailto" />
        </intent>
    </queries>
</manifest>"""

if "android.permission.POST_NOTIFICATIONS" not in txt:
    if "android.permission.CAMERA" not in txt:
        manifest.write_text(txt.replace("</manifest>", perms_block))
    else:
        add = """    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <queries>
        <package android:name="com.google.android.gm" />
        <intent>
            <action android:name="android.intent.action.SENDTO" />
            <data android:scheme="mailto" />
        </intent>
    </queries>
</manifest>"""
        manifest.write_text(txt.replace("</manifest>", add))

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

# 4. Official Capacitor Plugin registered BEFORE super.onCreate() — zero load race!
plugin_java = Path("android/app/src/main/java/com/textify/app/TextifyNativePlugin.java")
plugin_java.write_text(
    """package com.textify.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "TextifyNative")
public class TextifyNativePlugin extends Plugin {
    static final int NOTIF_REQUEST_CODE = 2002;
    static final String EXTRA_CHAT_ID = "openChatId";
    private int notifCounter = 100;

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
            // If already prompted/denied or blocked at OS level, open Textify Notification Settings directly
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
            } catch (Exception ignored) {
                // Ignore if OEM blocks settings intent
            }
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
                androidx.core.view.WindowInsetsControllerCompat ctrl =
                    androidx.core.view.WindowCompat.getInsetsController(
                        getActivity().getWindow(),
                        getActivity().getWindow().getDecorView()
                    );
                ctrl.setAppearanceLightStatusBars(!isDark);
                ctrl.setAppearanceLightNavigationBars(!isDark);
            } catch (Exception ignored) {
                // Ignore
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
                // Open Gmail directly if installed for instant single-click compose
                Intent gmail = new Intent(Intent.ACTION_SENDTO, Uri.parse(mailtoUri));
                gmail.setPackage("com.google.android.gm");
                gmail.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(gmail);
                call.resolve();
                return;
            } catch (ActivityNotFoundException ignored) {
                // Fall back to default email app chooser
            }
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

# 5. MainActivity: register TextifyNativePlugin BEFORE super.onCreate(), create channels, handle Back + resume + notif taps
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
        // Register native plugin BEFORE super.onCreate() so it exists before WebView loads index.html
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
                "if (window.__textifyResume) { window.__textifyResume(); }",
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
print("Configured AndroidManifest.xml, ic_stat_textify.xml, TextifyNativePlugin.java, and MainActivity.java (v1.0.4)")
