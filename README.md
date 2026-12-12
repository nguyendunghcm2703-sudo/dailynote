# DailyNote

**Remember less. Live more.**

DailyNote is a lightweight, mobile-first personal memory app. Its core interaction is Quick Capture: write first, optionally add a reminder, save.

## Product principles
- Quick entry without choosing a category first.
- Offline-first notes stored locally in IndexedDB.
- Clear separation between ordinary reminders and medication tracking.
- No password vault, project-management system, or decorative dashboard.
- Medication confirmation must record the user's action, never infer ingestion.

## Current implementation
Phase 1 foundation:
- React + TypeScript + Vite.
- Responsive four-tab shell: Today, Medication, Notes, History.
- Quick note capture with optional date/time reminder.
- Local IndexedDB persistence.
- Edit, pin, complete, delete, and search notes.
- Persistent activity timeline for create, edit, pin, completion, reopen, and delete actions.
- Local calendar-date grouping for reminders.
- Simple medication list: adding a name is enough; reminder date/time and dosage are optional.
- Active medications appear in the Today checklist every day until paused or removed.
- Checking a medication records the confirmation timestamp automatically; actual taken time can be entered separately and is optional.
- Unchecking removes that day's confirmation; pausing a medication preserves its past confirmation history.
- PWA manifest and basic service-worker shell caching.

Medication checkboxes are a personal record, not medical advice. The confirmation timestamp records when the user checked the box; the optional taken time records the time the user says they actually took it. DailyNote does not decide whether a dose should be taken, skipped, repeated, or made up. Follow the instructions from the prescribing clinician or pharmacist. This version does not send notifications while the app is closed; do not rely on it for time-critical alerts. Cloud sync, backup/export, push notifications, and calendar export are not yet implemented.

## Development
```bash
npm install
npm run dev
npm run build
npm run preview
```

## Deployment
Build output is in `dist/`. Configure the hosting platform to run `npm run build` and publish `dist`.

## Data
Notes are stored in this browser's IndexedDB. Clearing site data removes local notes. Cloud sync and backup/export are planned, not yet available.

### Medication schedule
- A medication can have up to two user-entered daily times, or no set time.
- Each daily time is confirmed independently; users can undo a confirmation and edit or clear the optional actual-taken time.
- Medication details and its daily times can be edited or deleted. Removing a daily time does not erase prior confirmation history.
- DailyNote records user-entered information only; it does not verify ingestion or decide medication timing.
