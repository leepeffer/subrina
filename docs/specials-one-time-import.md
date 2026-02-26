# One-Time Specials JSON Import (Staging then Production)

This runbook imports specials teachers from two JSON files through the existing `/api/teachers/import-json` endpoint, with explicit normalization before import.

## Source files

- `/Users/leepeffer/Downloads/cleaned-output/specials-csv/teacher-weekly-availability-specials.json`
- `/Users/leepeffer/Downloads/cleaned-output/specials-csv/teacher-weekly-availability.json`

## What the script enforces

- Adds/overwrites `schedule_profile_id` from bell window:
  - `08:00-15:20` -> `elementary`
  - `08:13-15:25` -> `secondary`
- Adds/overwrites `teacher_type: "specials_teacher"`
- Validates teacher counts (defaults: 7 + 2)
- Validates no duplicate `teacher_id` across both files
- Uses `mode=upsert` by default
- In execute mode:
  - Backups `/api/teachers` first
  - Imports both normalized payloads
  - Verifies all 9 external IDs exist
  - Verifies profile split and non-empty schedules
  - Writes artifacts and verification report to a timestamped output folder

## Dry run (normalization + preflight only)

```bash
npm run import:specials:one-time -- --env staging
```

## Staging execution

```bash
npm run import:specials:one-time -- \
  --env staging \
  --base-url "$SUBBOT_STAGING_BASE_URL" \
  --token "$SUBBOT_STAGING_API_TOKEN" \
  --execute
```

## Production execution

Run after staging verification succeeds.

```bash
npm run import:specials:one-time -- \
  --env production \
  --base-url "$SUBBOT_PROD_BASE_URL" \
  --token "$SUBBOT_PROD_API_TOKEN" \
  --execute
```

## Artifact location

By default, artifacts are written under:

- `/tmp/sub-bot-specials-import/<timestamp>-<env>/`

The folder contains:

- `normalized-specials.json`
- `normalized-secondary.json`
- `preflight.json`
- `teachers-backup-<env>.json` (execute mode only)
- `import-result-1.json` (execute mode only)
- `import-result-2.json` (execute mode only)
- `teachers-after-<env>.json` (execute mode only)
- `verification.json` (execute mode only)

## Rollback pointer

If verification fails, restore teachers using `teachers-backup-<env>.json` through your existing admin restore path before re-running.
