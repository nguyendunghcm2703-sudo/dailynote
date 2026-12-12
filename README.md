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
- PWA manifest and basic service-worker shell caching.

Medication tracking, cloud sync, push notifications, and calendar export are not yet implemented. Do not rely on this initial build for medication safety or time-critical alerts.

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