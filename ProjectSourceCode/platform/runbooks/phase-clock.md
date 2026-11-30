# Phase clock (stuck phases)

A phase resolves when its BullMQ job on the `phase-clock` queue fires. How the clock works:
`MilestoneSubmissions/DESIGN_DOC.md` §10. This runbook covers a phase that should have resolved and hasn't.

## Symptoms

- A game shows its deadline as passed and the phase doesn't change.
- Every human with a decision is ready, the 30 s grace window is over, and nothing happens.

Not a stuck phase: AI seats never mark ready, so a game with AI seats always waits for its deadline.

## What recovers on its own

Reconcile arms every phase still open 5 minutes past its deadline. It runs daily, when the worker starts, and when the
worker's Redis connection comes back. A phase that lost its job is picked up by the first run once it is 5 minutes
overdue: within 24 hours of that, sooner after a restart or reconnect. A resolve job that fails because the database or
Redis is unreachable retries until it succeeds, every 5 minutes at most, so an outage ends with the phase resolved. A
job that fails for any other reason (a bug, bad data) stops after 5 attempts.

## Fix

**At least 5 minutes past its deadline:** restart the worker. Startup runs reconcile, and the phase resolves within
seconds. Reconcile skips phases less than 5 minutes overdue, so a restart sooner than that does nothing: if the deadline
passed less than 5 minutes ago, hold off on the restart until it is 5 minutes past. Needs Azure access:

```sh
az containerapp revision list -n ca-worker -g rg-diplomacy-<env> --query "[?properties.active].name" -o tsv
az containerapp revision restart -n ca-worker -g rg-diplomacy-<env> --revision <name>
```

In-flight jobs are safe across the restart: shutdown waits for running jobs, and an interrupted resolution rolls back
and runs again.

**Deadline still ahead** (everyone ready, nothing happens): the grace job was lost, and reconcile won't see the phase
until 5 minutes after its deadline. To resolve it now, move the deadline into the past from the Neon SQL editor, then
restart the worker as above. Players lose whatever time was left, so only do this when everyone with a decision is
ready.

```sql
UPDATE phases SET deadline_at = now() - interval '6 minutes'
WHERE id = '<phase id>' AND resolved_at IS NULL;
```

## Diagnose

Worker and backend logs (`az containerapp logs show -n ca-worker -g rg-diplomacy-<env> --tail 200`, or `ca-backend`):

| Message                                                         | Meaning                                                         |
| --------------------------------------------------------------- | --------------------------------------------------------------- |
| `phase clock update failed` (backend)                           | Queueing failed after commit; reconcile arms it once overdue    |
| `arming the phase clock failed; reconcile arms it once overdue` | Same, from the worker after resolving a phase                   |
| `phase clock reconciled`                                        | A reconcile run found overdue phases: counts of found and armed |
| `overdue phase had no pending resolve job; armed it`            | Reconcile queued a missing job for that phase                   |
| `reconciling phase failed`                                      | Reconcile couldn't queue one phase; the error says why          |
| `job attempt failed; retrying` (warn)                           | One failed attempt; normal during an outage, read `err`         |
| `job failed and will not be retried` (error)                    | A bug or bad data stopped the job after 5 attempts              |

Overdue phases, from the Neon SQL editor:

```sql
SELECT p.id, p.game_id, p.deadline_at, p.scheduler_gen
FROM phases p JOIN games g ON g.id = p.game_id
WHERE p.resolved_at IS NULL AND g.status = 'active' AND p.deadline_at < now() - interval '5 minutes';
```

If reconcile has run and the phase still doesn't resolve, its job is failing; the logged `err` is the cause.

- **Still retrying** (`job attempt failed; retrying`): a service is unreachable. Once it is back, the next retry
  resolves the phase without further action.
- **Stopped** (`job failed and will not be retried`): the error is in the code or the data. Fix it and deploy. The
  deploy restarts the worker, and that reconcile re-arms the phase if it is already 5 minutes past its deadline;
  otherwise the next daily run does.
