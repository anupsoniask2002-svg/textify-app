# True WhatsApp-Style Push Setup (Free — FCM HTTP v1 + Cloudflare Worker)

Textify **v1.0.8** already receives messages, sends double-tick delivered receipts, and rings incoming calls even when minimized or swiped from Recents using its built-in native Android service (`TextifyKeepAliveService` + `BootReceiver` — **zero setup required**).

If you later want **zero persistent notification bar icon** and instant OS-level wakeups even through Doze mode (exactly how WhatsApp works, still **100% free** on Firebase Spark plan):

1. **Firebase Console (`textify-9ba00`)**:
   - **Project Settings → Your apps → Add Android app** with package name `com.textify.app`.
   - Download `google-services.json`.
   - **Project Settings → Service Accounts → Generate new private key**.
2. **Cloudflare Workers (Free tier — 100,000 requests/day, no card)**:
   - Deploy `cloudflare-worker/fcm-relay.js`.
   - Add secrets: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`.
   - Copy the deployed Worker URL (`https://<your-worker>.workers.dev`).
3. **Enable FCM in Textify APK (requires permission to add `firebase-messaging` Gradle dep)**:
   - Place `google-services.json` in `android/app/` (or as a GitHub Secret in Actions).
   - Wire `TextifyMessagingService extends FirebaseMessagingService` to handle `onMessageReceived()` using `TextifyNativePlugin.showNativeNotification(...)`.
   - Note: Even with FCM, Android OS blocks wakeups if a user manually taps **Force Stop** in Android Settings until they reopen the app.
