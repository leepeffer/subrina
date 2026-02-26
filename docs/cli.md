# Sub-Bot CLI

Sub-Bot includes an internal TypeScript CLI for programmatic workflows.

## Prerequisites

1. Run the app locally or deploy it.
2. Create an API token in **Settings → API Tokens (CLI / Agent Access)**.
3. Set environment variables:

```bash
export SUBBOT_BASE_URL="http://localhost:3000"
export SUBBOT_API_TOKEN="sbt_live_..."
```

## Run

```bash
npm run cli -- auth whoami
```

## Commands

### Teachers

```bash
npm run cli -- teachers list
npm run cli -- teachers list --search "joel"
npm run cli -- teachers list --subject "English" --json
```

`--subject` filters teachers whose cannot-subject list includes the provided value.

### Absences

```bash
npm run cli -- absences list --date 2026-02-21
npm run cli -- absences list --status unassigned

npm run cli -- absences create \
  --teacher-id "<teacher-id>" \
  --date 2026-02-21 \
  --periods 2,3 \
  --subject "English" \
  --class-name "English 6A"

npm run cli -- absences assign \
  --absence-id "<absence-id>" \
  --sub-teacher-id "<sub-id>" \
  --periods 2,3

npm run cli -- absences upsert \
  --teacher-id "<teacher-id>" \
  --date 2026-02-21 \
  --periods 2,3 \
  --subject "English" \
  --class-name "English 6A"
```

### Matching

```bash
npm run cli -- matching run \
  --date 2026-02-21 \
  --periods 2,3 \
  --subject "English" \
  --exclude-teacher-id "<absent-teacher-id>"
```

`matching run --json` now returns grouped output by period:

```json
{
  "date": "2026-02-21",
  "subjectNeeded": "English",
  "excludeTeacherId": "<absent-teacher-id>",
  "periods": [
    {
      "period": 2,
      "candidates": []
    },
    {
      "period": 3,
      "candidates": []
    }
  ]
}
```

### Availability

```bash
npm run cli -- availability list \
  --date 2026-02-21 \
  --periods 6

npm run cli -- availability list \
  --date 2026-02-21 \
  --periods 6 \
  --subject "Math" \
  --exclude-teacher-id "<teacher-id>"
```

### Auth Check

```bash
npm run cli -- auth whoami --json
```

## Notes

- Use `--json` to get machine-friendly output.
- API tokens expire after 90 days.
- Revoke tokens from Settings if a token is exposed.
- For production Telegram General Agent, deploy with compiled CLI (`npm run build:cli`) and provide `TELEGRAM_AGENT_API_TOKEN`.
- For in-app Subrina chat operations, provide `SUBRINA_AGENT_API_TOKEN` (falls back to `TELEGRAM_AGENT_API_TOKEN`).

## Smoke Test

Run the end-to-end smoke test for CLI + token auth:

```bash
SUBBOT_BASE_URL=http://localhost:3000 \
SUBBOT_API_TOKEN=sbt_live_... \
npm run test:smoke:cli-agent
```

Optional (tests token create/revoke lifecycle too):

```bash
SUBBOT_BASE_URL=http://localhost:3000 \
SUBBOT_API_TOKEN=sbt_live_... \
SUBBOT_SESSION_COOKIE=<session-cookie-value> \
npm run test:smoke:cli-agent
```
