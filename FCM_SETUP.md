# Textify v1.1.0 — True WhatsApp-Style FCM HTTP v1 Push Setup (100% Free)

Textify **v1.1.0** removes the old polling `TextifyKeepAliveService` foreground service and replaces it with **Firebase Cloud Messaging (FCM HTTP v1) high-priority data messages** + a **free-tier Cloudflare Worker relay** (100,000 req/day, no credit card, stays on Firebase Spark plan).

## One-Time Setup Steps

### 1. Register Android App in Firebase (`textify-9ba00`)
1. Open Firebase Console → **Project settings → General → Your apps → Add app → Android**.
2. Package name: `com.textify.app` (Nickname: `Textify Android`).
3. Download **`google-services.json`**.
4. Add it to GitHub repo **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `GOOGLE_SERVICES_JSON`
   - Value: full contents of `google-services.json` (or base64-encoded — CI accepts raw JSON).
5. Confirm **Project settings → Cloud Messaging → Firebase Cloud Messaging API (V1)** shows **Enabled** (already enabled on `textify-9ba00`).

### 2. Publish Updated Firestore Security Rules
Copy [firestore.rules](./firestore.rules) into Firebase Console → **Firestore Database → Rules → Publish**.
This adds the owner-only private subcollection:
- `users/{userId}/devices/{deviceId}` (stores FCM tokens privately so other signed-in users cannot read them).

### 3. Deploy the Free Cloudflare Worker Relay
1. In Firebase Console → **Project settings → Service accounts → Generate new private key** (keep this JSON private; never commit it to git).
2. In Cloudflare (free plan, no card), deploy [cloudflare-worker/fcm-relay.js](./cloudflare-worker/fcm-relay.js) with [cloudflare-worker/wrangler.toml](./cloudflare-worker/wrangler.toml):
   ```bash
   cd cloudflare-worker
   npx wrangler secret put FIREBASE_PROJECT_ID     # textify-9ba00
   npx wrangler secret put FIREBASE_CLIENT_EMAIL   # client_email from service account JSON
   npx wrangler secret put FIREBASE_PRIVATE_KEY    # private_key from service account JSON
   npx wrangler deploy
   ```
3. Verify the deployed Worker health endpoint:
   ```bash
   curl https://textify-fcm-relay.<your-subdomain>.workers.dev/health
   ```
   Expected: `{"ok":true,"service":"textify-fcm-relay","version":"1.1.0","project":"textify-9ba00","configured":true}`.
4. Add the Worker URL to GitHub repo **Settings → Secrets and variables → Actions → Variables**:
   - Name: `VITE_FCM_RELAY_URL`
   - Value: `https://textify-fcm-relay.<your-subdomain>.workers.dev` (no trailing slash).

### 4. Rebuild & Install `Textify v1.1.0`
Re-run the **Build Textify APK & AAB** GitHub Action (`workflow_dispatch` or push). CI will now fail loudly if `GOOGLE_SERVICES_JSON` is missing so an APK without FCM is never shipped silently.

## Android Force-Stop Limitation (Applies to WhatsApp Too)
- **Supported (wakes cleanly with zero persistent notification):** foreground, minimized/background, **swiped away from Recents**, and **screen locked / Doze mode**.
- **Not supported by Android OS (even for WhatsApp):** if a user manually taps **Settings → Apps → Textify → Force Stop**, Android puts the app into the stopped state and blocks all FCM pushes until the user reopens Textify manually.
- Some OEMs (Oppo/Realme ColorOS, Xiaomi MIUI, Vivo) may require enabling **Notifications** and **Auto-start** for full call wakeup reliability.

## Two-Device Verification Matrix
| Case | Recipient State | Expected Result |
| --- | --- | --- |
| 1 | Foreground (same chat open) | Bubble appears live, no OS notification, `read` orange double tick |
| 2 | Foreground (Home / other chat) | In-app banner + chime, `delivered` grey double tick (no duplicate) |
| 3 | Background / minimized | 1 OS notification, tapping opens exact conversation, `delivered` double tick |
| 4 | Swiped away from Recents | 1 OS notification, zero persistent bar icon, tapping cold-starts straight into chat, `delivered` double tick |
| 5 | Screen locked / Doze (wait 10+ min) | High-priority FCM wakes device & shows 1 notification; calls show full-screen alert |
| 6 | Offline sender sends, closes app, reconnects | Atomic Firestore batch syncs message + preview + unread; `pushRelay` queue fires push on reconnect |
| 7 | Offline recipient reconnects | `DeliveredReceiptWorker` marks `delivered` once online; no duplicate alert |
| 8 | Manual Force Stop in Android Settings | No alert until user reopens app (OS limitation); queued messages sync immediately on reopen |
