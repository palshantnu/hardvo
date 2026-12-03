# HARDVO

| Folder | What |
|---|---|
| `backend/` | Node + Express API on the `hardvostore` SQL Server DB (shared by both apps). `.env` holds secrets — never commit. |
| `hardvo_app/` | Customer + Partner app (React Native 0.88), including voice search and visual search. |
| `hardvo_delivery/` | Delivery Partner app (React Native 0.88) — offline client demo, with the live `/api/v1/delivery` integration retained. |
| `docs/` | Database schema / relationships / API mapping, module PDF. |

## Run (development)

```bash
# 1. Backend (HOST=0.0.0.0 so phones on the Wi-Fi can reach it)
cd backend && HOST=0.0.0.0 npm run dev

# 2. One app at a time (both use Metro on port 8081)
cd hardvo_app      && npx react-native start      # then: npx react-native run-ios / run-android
cd hardvo_delivery && npx react-native start      # then: npx react-native run-ios / run-android
```

The customer app points at `DEV_HOST` in `src/api/config.ts` — set it to the Mac's Wi-Fi IP
(`ipconfig getifaddr en0`), or `null` for a simulator/emulator. The delivery app is offline while demo mode is on;
its `src/config.ts` selects the API URL when `DEMO_MODE` is turned off.

The delivery client review build is currently offline: login accepts any valid 10-digit mobile and any 6-digit
code. Demo orders cover available, assigned and completed states; accept an order and advance it through pickup,
delivery and confirmation using OTP `1234` plus a photo. Changes reset when the app restarts. To resume backend
and Firebase OTP integration later, set `DEMO_MODE = false` in `hardvo_delivery/src/config.ts` and add local
Firebase config files. Those Firebase files are intentionally ignored by Git.

`pod install` on this Mac: XAMPP's `head` shadows `/usr/bin/head` and breaks the React Native pod script. Run:

```bash
mkdir -p /tmp/rnbin && ln -sf /usr/bin/head /tmp/rnbin/head
cd ios && PATH="/tmp/rnbin:$PATH" LANG=en_US.UTF-8 bundle exec pod install
```

## Delivery app flow

Login (mobile + OTP) → Available orders → Accept → Pickup warehouse → Mark picked up → Start delivery
(order becomes *Out For Delivery*) → Confirm with customer's 4-digit OTP + photo → Complete (COD marked Paid).

A rider can log in only if their mobile belongs to an active `Employees` row whose DepartmentType,
DepartmentName or Designation contains **"deliver"** (e.g. DepartmentName = `Delivery`).
Only app/website orders are offered to riders; Offline (in-store) CRM orders never are.

## Login OTP (Firebase phone auth)

Firebase project: **hardvosms-cb592**. The app sends/checks the SMS code with Firebase, then posts Firebase's
ID token to the backend (`/auth/login`, `/delivery/auth/login`), which verifies it (`FIREBASE_PROJECT_ID` in
`backend/.env` — no service-account file needed) and issues HARDVO's own session.

| App | Platform | ID | Config file (download from Firebase console → Project settings) |
|---|---|---|---|
| Customer | Android | `com.hardvo_app` | `hardvo_app/android/app/google-services.json` (local only; ignored by Git) |
| Customer | iOS | `com.hardvo.app` | `hardvo_app/ios/hardvo_app/GoogleService-Info.plist` (add to the Xcode target) |
| Delivery | Android | `com.hardvo.delivery` | `hardvo_delivery/android/app/google-services.json` |
| Delivery | iOS | `com.hardvo.delivery` | `hardvo_delivery/ios/HardvoDelivery/GoogleService-Info.plist` (add to the Xcode target) |

- Android: add the SHA-1 **and** SHA-256 of every signing key (debug keystore, release key, Play App Signing)
  to each Android app in Firebase, and enable the Play Integrity API in Google Cloud.
- iOS: upload the APNs auth key (.p8) in Firebase → Cloud Messaging, and add the plist's
  `REVERSED_CLIENT_ID` / encoded app ID as a URL scheme (reCAPTCHA fallback).
- Testing without SMS: Firebase console → Authentication → Sign-in method → Phone → *Phone numbers for testing*.
- Firebase config files are local credentials and are ignored by Git. Delivery OTP calls are disabled while `DEMO_MODE` is true.
- Firebase Android SDK ships Kotlin 2.4 metadata, so `android/build.gradle` passes `-Xskip-metadata-version-check`.
- iOS uses dynamic frameworks (`use_frameworks! :linkage => :dynamic` in the Podfile) — required by Firebase iOS SDK 13.
