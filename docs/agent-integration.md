# Agent Integration Guide

This guide describes how to connect an automation agent to Sub-Bot.

## Authentication Model

Use app-issued bearer tokens (not Firebase ID tokens) for non-browser agents.

- Token creation: Settings → API Tokens
- Header: `Authorization: Bearer <token>`
- Scope (phase 1): `full_access`
- Expiry: 90 days

## Core API Endpoints for Agents

### Health / Identity

```bash
curl -H "Authorization: Bearer $SUBBOT_API_TOKEN" \
  "$SUBBOT_BASE_URL/api/auth/me"
```

### Teachers

```bash
curl -H "Authorization: Bearer $SUBBOT_API_TOKEN" \
  "$SUBBOT_BASE_URL/api/teachers"
```

Optional query params:
- `search`: matches teacher name/email.
- `subject` or `cannotSubject`: matches teacher cannot-subject restrictions.

### Absences

```bash
curl -H "Authorization: Bearer $SUBBOT_API_TOKEN" \
  "$SUBBOT_BASE_URL/api/absences?date=2026-02-21"
```

Create absence:

```bash
curl -X POST -H "Authorization: Bearer $SUBBOT_API_TOKEN" \
  -H "Content-Type: application/json" \
  "$SUBBOT_BASE_URL/api/absences" \
  -d '{
    "teacherId": "TEACHER_ID",
    "date": "2026-02-21",
    "periods": [2,3],
    "subjectNeeded": "English",
    "className": "English 6A",
    "notes": ""
  }'
```

Upsert absence (merge periods on existing teacher+date):

```bash
curl -X POST -H "Authorization: Bearer $SUBBOT_API_TOKEN" \
  -H "Content-Type: application/json" \
  "$SUBBOT_BASE_URL/api/absences/upsert" \
  -d '{
    "teacherId": "TEACHER_ID",
    "date": "2026-02-21",
    "periods": [2,3],
    "subjectNeeded": "English",
    "className": "English 6A",
    "notes": ""
  }'
```

### Availability

```bash
curl -X POST -H "Authorization: Bearer $SUBBOT_API_TOKEN" \
  -H "Content-Type: application/json" \
  "$SUBBOT_BASE_URL/api/availability" \
  -d '{
    "date": "2026-02-21",
    "periods": [6],
    "subjectNeeded": "Math"
  }'
```

### Matching

```bash
curl -X POST -H "Authorization: Bearer $SUBBOT_API_TOKEN" \
  -H "Content-Type: application/json" \
  "$SUBBOT_BASE_URL/api/matching" \
  -d '{
    "date": "2026-02-21",
    "periods": [2,3],
    "subjectNeeded": "English",
    "excludeTeacherId": "ABSENT_TEACHER_ID"
  }'
```

### Assign substitute

```bash
curl -X POST -H "Authorization: Bearer $SUBBOT_API_TOKEN" \
  -H "Content-Type: application/json" \
  "$SUBBOT_BASE_URL/api/absences/ABSENCE_ID/assign" \
  -d '{
    "subTeacherId": "SUB_ID",
    "periods": [2,3],
    "notificationMethod": []
  }'
```

## Operational Recommendations

1. Create one token per agent/service for traceability.
2. Rotate before 90-day expiry.
3. Revoke immediately if a token is exposed.
4. Store tokens in secret managers, not source control.
5. Prefer CLI `--json` output for deterministic parsing.
6. Telegram General Agent runs operational actions through a strict CLI wrapper (allowlisted commands only).
7. In production, build CLI assets (`npm run build:cli`) before deploy.
8. Telegram General Agent reads `TELEGRAM_AGENT_API_TOKEN`.
9. In-app Subrina chat reads `SUBRINA_AGENT_API_TOKEN` first, then falls back to `TELEGRAM_AGENT_API_TOKEN`.
