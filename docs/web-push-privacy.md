# DailyNote Web Push privacy design

## User consent

- Push registration must never happen on app launch.
- The user must first read the disclosure in Settings and explicitly choose to enable notifications.
- Only after that action may the app request browser notification permission and send a PushSubscription to the Worker.
- Declining permission or not enabling Push must not affect notes, medication records, or other local features.

## Data sent to Cloudflare

Only the minimum technical data required for Web Push:
- A random subscription ID generated for this registration (not an account ID or hardware identifier).
- The PushSubscription object, encrypted by the Worker before it is written to D1.
- For a reminder, an opaque job ID and due timestamp. No note ID, medication ID, note text, medication name, dosage, or reminder description is stored.

The push notification payload must be generic (for example, "DailyNote: Bạn có một lời nhắc.").

## Storage and deletion

- D1 stores only ciphertext for the PushSubscription.
- The encryption key is a Cloudflare Worker Secret and must never be committed to Git.
- Disabling Push must cancel pending jobs and delete the subscription row. The browser subscription must also be unsubscribed.
- If the deletion request cannot reach the Worker, the UI must say deletion is pending and retry; it must not claim deletion succeeded.
- Deletion must be idempotent.
- Do not write subscription values, endpoint URLs, keys, or request bodies to logs.
- Configure retention for operational logs separately; logs must not contain PushSubscription data.

## Important implementation boundary

The SQL migration is only a schema foundation. It does not by itself enable Web Push. A Worker still needs authenticated, rate-limited endpoints, encryption/decryption, standards-compliant Web Push delivery, and a scheduled trigger. Do not enable the Settings button until those pieces and the deletion path are implemented and tested.

## Deployment checklist

1. Create the D1 database and apply `migrations/0001_push_privacy.sql`.
2. Configure the D1 binding in Wrangler.
3. Generate VAPID keys and store the private key as a Worker Secret.
4. Generate a separate encryption key and store it as a Worker Secret.
5. Implement and test subscribe, status, unsubscribe, scheduling, and scheduled delivery.
6. Verify that opt-out deletes the subscription and pending jobs.
7. Test on an iPhone with an installed Home Screen PWA and explicit notification permission.
