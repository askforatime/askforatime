# Contributing

## Commits and versions

Ask for a time follows [Semantic Versioning](https://semver.org), and the version is worked out
from [Conventional Commits](https://www.conventionalcommits.org). Nobody edits the version by
hand.

Pull requests are squash-merged, so the **pull request title** becomes the one commit on `main`.
CI checks that the title is a Conventional Commit:

| Title                                                          | Release                                       |
| -------------------------------------------------------------- | --------------------------------------------- |
| `fix: keep a hold after the object restarts`                   | patch: 0.1.0 → 0.1.1                          |
| `feat: book from Slack`                                        | minor: 0.1.0 → 0.2.0                          |
| `feat!: rename the REST prefix` or a `BREAKING CHANGE:` footer | minor while 0.x; major from 1.0.0             |
| `refactor:`, `perf:`, `docs:`                                  | listed in the changelog, no release by itself |
| `ci:`, `build:`, `test:`, `style:`, `chore:`                   | no release, left out of the changelog         |

A scope is optional: `refactor(engine): name the booking states`.

## Releases

On every push to `main`, the Release workflow keeps one release pull request up to date. It
bumps `package.json`, `src/version.js` and both phone apps, and adds the new entries to
`CHANGELOG.md`. Merging it tags `vX.Y.Z` and publishes a GitHub release. Once they are set up, it
also sends both apps to internal testers (see [docs/app-releases.md](docs/app-releases.md)).
Releasing does not deploy anything; deploys stay a separate, deliberate step (see
`docs/cutover.md` for book.ivannovak.com).

## Checks

`npm run lint`, `npm test`, `npm run test:consent` and `npm run check` run in CI on every pull
request. `npm run format` fixes formatting.
