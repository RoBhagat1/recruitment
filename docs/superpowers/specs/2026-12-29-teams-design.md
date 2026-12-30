# Per-team grading: design

Approved by Rohan, 12/29/2026.

## Why

UMA applicants apply to one or more teams (Strategy, Events, Design). Each team
has its own questions and its own graders, and each team decides who it takes.
The app ranked everyone on one list, so the real decision happened outside it.

## Goals

- One application CSV. The app reads the "Are you applying to …?" Yes/No
  columns to see which teams each applicant applied to.
- The admin picks, per team: the Yes/No column, the questions that team
  scores, and that team's graders. Graders may be on more than one team.
- Each applicant gets 2 graders from each team they applied to.
- Each team scores the shared questions (e.g. Why UMA) plus its own questions
  (Rohan chose option A: shared essays are read once per team).
- Calibration, ranking, top-N cutoff and results are per team.
- Export: one row per applicant per team.

## Non-goals (for now)

- A team-lead confirmation step (#10's second half).
- Different custom questions per team: custom questions apply to every team.

## Anti-goals

- Breaking rounds without teams. Skipping the Teams step must behave exactly
  as before (one implicit team, named "").
- A grader seeing another team's essays as context.

## Decisions

| Decision | By |
|---|---|
| Option A scoring (shared + own questions per team) | Rohan |
| Grader pools per team, overlap allowed | Rohan |
| ~~An overlapping grader can grade the same applicant for two teams~~ Changed while building: an overlapping grader grades a given applicant for **one** team only (a DB rebuild would cascade-delete scores) | Claude; Rohan approved 12/29 ("its fine if every person only grading for 1 team") |
| A conflict of interest covers all teams; swaps stay within the team | Claude, approved |
| Custom questions (e.g. Demonstrated interest) are scored by every team | Claude, approved |
| No-teams rounds keep working as one implicit team | Claude, approved |

## Approaches considered

1. **Teams inside one round (chosen).** Assignments, results and calibration
   gain a team; the round, applications, coffee chats and conflicts stay shared.
2. Three separate rounds, one per team. Rejected: the app holds one round at a
   time; the applications and coffee chats would be uploaded three times; and
   conflicts and chat links wouldn't carry across teams.

## Shape

- `config.teams`: JSON list of `{ name, column, scoreFields }`, or null for
  no teams.
- `grader_teams(grader_id, team)`: who grades for which team.
- `assignments.team` (`''` without teams). Uniqueness stays (application, grader).
- `results(application_id, team, final_score, rank)` replaces
  applications.final_score/rank. `config.team_top_n`: JSON map of team to N.
- What a grader sees: their team's questions to score. Context is the
  unscored, unhidden columns, so other teams' questions never show.
- Grading URLs stay `/grade/<app>`: a grader has at most one assignment per
  applicant, and its team decides the questions.

## Left to the builder

Team detection heuristics, UI layout of the Teams step and the per-team
dashboard and results views, and migration mechanics.
