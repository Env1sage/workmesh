# Working on WorkMesh

## How a change goes live

```
feature/leave-calendar ─┐
feature/invoice-pdf ────┼──► develop ──► main ──► live server
fix/calendar-count ─────┘   (combined)  (approved)
```

| Branch | What it is | Goes to | Checked by |
| --- | --- | --- | --- |
| `feature/…`, `fix/…` | One change, by one person, for a few days | `develop` | Tests |
| `develop` | Every finished change, combined | `main` | Tests, plus the whole app built and started as on the server |
| `main` | What is live, or about to be | The server | All of it again, then marked live |
| `hotfix/…` | An urgent repair, started from `main` | `main`, then `develop` | Same as `develop` |

Nobody pushes straight to `develop` or `main`. Anything pushed straight to `main` is refused by the release and does not go live.

## Set up once

You need Node 24, pnpm 10 and Docker.

```bash
git clone https://github.com/Env1sage/workmesh.git
cd workmesh
pnpm install
pnpm setup:env
pnpm infra:up
pnpm build
pnpm db:deploy
pnpm db:seed
```

Then run `pnpm --filter @workmesh/api start` and `pnpm --filter @workmesh/web dev` in two terminals, and open http://localhost:3200. Emails arrive at http://localhost:8035.

## Make a change

1. Start from the newest `develop`:

   ```bash
   git switch develop
   git pull
   git switch -c feature/leave-calendar
   ```
2. Commit small steps. Start each message with a verb: `Add leave calendar`.
3. Run what GitHub will run: `pnpm build`, `pnpm typecheck`, `pnpm test` and `pnpm test:integration`.
4. Push, and open a pull request. It goes to `develop` by default.

   ```bash
   git push -u origin feature/leave-calendar
   ```
5. When the checks are green and someone has read it, choose **Squash and merge**, then delete the branch.

If `develop` moved on and there is a conflict, run `git fetch` and `git merge origin/develop` on your branch, fix it, and push again.

## Release

1. Open a pull request from `develop` to `main`. Its title says what is new.
2. Try the combined version on your computer from `develop`.
3. When every check is green, choose **Create a merge commit**. Do not squash, and do not delete `develop`.
4. The Release run checks it once more and marks it live. A connected server makes a backup and updates itself within 5 minutes. If the new version does not start, it goes back to the one before.

## Urgent repair

1. `git fetch`, then `git switch -c hotfix/short-name origin/main`.
2. Open a pull request to `main` and merge it with a merge commit.
3. Open a second pull request from `main` to `develop`, so the repair is not lost.

## Undo a release

On GitHub, open the merged pull request, choose **Revert**, name the branch `hotfix/…`, and merge it to `main`. The database is not turned back, which is why the next rule matters.

## Database changes

Make each one work with both the old and the new version. Add columns first, and remove old ones in a later release. Create a migration with `pnpm --filter @workmesh/api exec prisma migrate dev --name what_changes`, and never edit one that is already on `develop`.
