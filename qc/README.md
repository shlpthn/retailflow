# QC — Sprints 3–6

Test cases written against the RetailFlow BA spec, executable by a manual tester and automated end-to-end through the API.

| Sprint | Backlog item | BA user stories |
|---|---|---|
| S3 | US-06.4 · US-06.6 | US-06.4 (payment & sale completion) · US-07.1 (sales history filters + store scope) |
| S4 | RF-08 | US-08.1 … US-08.8 (HO-coordinated stock transfer, incl. stock integrity) |
| S5 | RF-09 · RF-10 | US-09.1 … 09.3 (promotions) · US-10.1 … 10.5 (reporting & audit) |
| S6 | RF-07 QC · US-11.4 · US-11.1 | US-07.2 (transaction details, price/promotion snapshot, store scope, print again, read-only sale — ACs per BRS as-built) · re-test of resolved defects · US-11.1 end-to-end regression (full catalog + cross-module scenarios) |

## Deliverables

| Path | Content |
|---|---|
| `RetailFlow_QC_TestCases.xlsx` | Sheet 1 *User Stories & AC*; then one sheet per user story: Testcase ID · Testcase Name · Test Type · Acceptance Criteria ID · Description · Step # · Step Description · Expected Result (step 0 = prerequisite) |
| `TestRun/TestRun_<date>.xlsx` | One file per day, one sheet per run: Testcase ID · Step # · Test Step Description · Expected Result · Actual Result · Note (bug) |
| `TestRun/Bug_Summary.xlsx` | All bugs with severity, PBI / US / AC, test case + step, first found, last seen, re-tested, status (Open · Fixed — verify · Closed · Reopened); one extra sheet per re-test run (git-ignored) |

## Run

```bash
npm ci                                   # once, at repo root
node qc/run.js                           # all automated cases, quick check → qc/results/latest.json
node qc/run.js --pbi RF-09 --id TC-09.3-04
node qc/run.js --date 2026-12-05 --run 1 --title "Sprint 6 regression"   # record a run → qc/runs/
node qc/run.js --retest --date 2026-12-05 --run 2 --title "Re-test resolved defects"   # only cases linked to "Fixed — verify" bugs
pip install openpyxl && python3 qc/build_excel.py                        # rebuild all workbooks
```

## Layout

| Path | What |
|---|---|
| `catalog/rf-06.js` … `rf-11.js` | PBI → user story → AC → test cases; each case holds its manual steps and its automation (`auto`). `rf-07-2.js` = US-07.2, `rf-11.js` = US-11.1 end-to-end scenarios |
| `catalog/common.js` | Prerequisite wording and shared business helpers |
| `lib/harness.js` | Server per case on a fresh seeded DB, per-role API clients, step tracking (`ctx.at(n)`), stock reconciliation |
| `run.js` | Executes cases; records Actual Result per step (passed steps "As expected", failing step with the observation, later steps "Not executed", steps only checkable on screen "manual UI check pending" via `ctx.manual()`) |
| `runs/<date>_run<n>.json` | Recorded runs (source of the TestRun files) |
| `bug-register.json` | Bugs mapped to `TC-ID#step` (git-ignored, source of Bug_Summary and the Note column). `removed` holds bugs taken off the summary; they still appear in the Note column of the runs that exposed them |

## Release scope (2026-12-03)

The release on `main` (d67ffc0) is deployed and its code is frozen. User stories and acceptance criteria follow the final BRS as-built of 2026-12-03 (`RetailFlow_BRS_as-built.md`); ACs marked `[API only]` have no screen in this release.
- Bugs that will not be fixed, and BUG-063 / BUG-064 (not bugs under the BRS: one store per user, D-04; printing again is not marked or audited, BR-09), are in `removed` in `bug-register.json`. They are off the bug summary but still annotate old test runs.
- Sign-up is out of scope: BUG-003 and TC-11.1-07 were removed.
- Test cases that no longer match the BRS carry `retired` with the reason: they stay in the old test runs but are no longer listed or executed.
- Run 5 of 2026-12-03 is the release regression: every automated case passes; the UI cases are checked by hand.

API paths used by the cases are constants at the top of `catalog/common.js` (`RF08`, `PROMO`, `REPORT`; `RF07` only serves the retired reprint cases).
