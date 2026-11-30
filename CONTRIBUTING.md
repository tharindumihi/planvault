# Contributing to PlanVault

Thanks for your interest in helping improve PlanVault. This page covers how to run the project locally, report a bug, suggest a feature and contribute code.

## Run it locally

You need [Bun](https://bun.sh) 1.3 or newer. From a fresh clone:

```sh
git clone https://github.com/tharindumihi/planvault.git
cd planvault
bun install
bun run start
```

Then open http://localhost:4173. On first run the app creates a local `planvault.db` database and seeds it with dummy sample projects. Fuller setup notes, including the `PORT` and `PLANVAULT_DB_PATH` options, are in the [README](README.md).

## Report a bug

Open a GitHub Issue and include:

- Your operating system (for example Windows 11, macOS 15 or Ubuntu 24.04)
- Your Bun version (run `bun --version`)
- The steps that lead to the problem, in order
- What you expected to happen, and what actually happened
- The full error text, if there is one

## Suggest a feature

Open a GitHub Issue describing the problem you are trying to solve and how you would like PlanVault to help. Small, focused suggestions are easier to act on than large redesigns.

## Contribute code

1. Fork the repository and create a branch for your change.
2. Make the change, keeping it focused on one thing.
3. Before opening a pull request, run `bun run typecheck` and `bun run build` and make sure both pass.
4. Open the pull request with a short explanation of what changed and why.

## Data rule

Never commit a database file (`planvault.db` or any `*.db` file) or real project data. The repository ships with dummy sample data only, and contributions must keep it that way. If you need test data, invent it.
