# Skill: Data And Tools Context

Core data entities:
- `teachers`: teacher profile, schedule, subjects, constraints
- `absences`: teacher absence records by date/period
- `semester/config`: school calendar bounds, weekdays, period timetable
- `app_settings/*`: agent/chat/runtime flags and defaults

Operational CLI tools (JSON only):
- `teachers list`
- `absences upsert`
- `absences assign`
- `availability list`
- `matching run`

Tooling policy:
- Choose the smallest number of tool calls needed.
- Use read tools first when information is missing.
- Present concise summaries of what you found and what action is proposed.
