# Free CI setup from iPhone (CircleCI)

**Status:** Configuration committed; external account connection and first hosted run are still pending.  
**Repository:** `kalaghkocholo/-Civil-Engineering-Solver`  
**Branch:** `main`

## Why this route

The project owner currently has iOS only. iOS is not a supported host OS for a GitHub Actions self-hosted runner, so an iPhone/iPad cannot reliably run the Linux/Emscripten build locally. The repository therefore includes a CircleCI pipeline as a separate hosted-CI route. The repository remains private.

CircleCI's published Free plan currently advertises no credit card requirement and 30,000 monthly credits for personal builds. Its pricing page states up to 6,000 minutes on the small Docker resource class; the configured `medium` x86 Docker class uses 10 credits/minute, so the nominal allowance is approximately 3,000 medium-class minutes before any other credit usage. Credits are monthly and personal builds stop when the balance reaches zero. Do not enable a paid plan, paid credit top-up, or automatic refill.

Sources:
- https://circleci.com/pricing/
- https://circleci.com/docs/guides/plans-pricing/credits/
- https://circleci.com/docs/guides/integration/set-up-vcs-connections/

## What the pipeline does

The configuration is `.circleci/config.yml` and runs on pushes to `main`. It uses one Linux Docker job and:

1. Installs pinned CMake and Ninja versions.
2. Checks out the Emscripten SDK at the exact commit already used by the GitHub Actions workflow and activates version 7.0.1.
3. Builds the native SuiteSparse reference and AMD WebAssembly module.
4. Installs the pinned npm version and runs `npm ci`.
5. Runs TypeScript type-checking, the full ordinary Vitest suite, and the production build.
6. Runs the opt-in AMD/WASM and Q4 sparse-direct integration tests.
7. Stores build logs, JSON evidence and generated WASM files as CircleCI artifacts.

This is a CI configuration, not yet proof of a successful run. No CircleCI run can begin until the repository is connected to CircleCI by the account owner.

## One-time setup from iPhone/iPad

1. Open https://circleci.com/signup/ in Safari.
2. Choose **Sign up with GitHub** and authorize CircleCI.
3. Select the GitHub App connection. Grant access only to `kalaghkocholo/-Civil-Engineering-Solver`, not all repositories, if CircleCI offers that choice.
4. In CircleCI, open **Projects**, locate `-Civil-Engineering-Solver`, and choose **Set Up Project**.
5. Select the existing configuration at `.circleci/config.yml`. Do not replace it with a sample configuration.
6. Keep the plan on **Free**. Do not enter a payment method, upgrade, buy credits, or enable automatic refills.
7. Return to the project's CircleCI Pipelines page. If no first pipeline appears automatically, use the project's **Trigger Pipeline** action for branch `main`.

## How to read the result

- A green pipeline means the listed software checks completed on CircleCI's Linux environment.
- A red pipeline with a failed command is a real build/test issue and its step log should be inspected.
- A pipeline that is not created or is blocked by account authorization/plan restrictions is an infrastructure/setup issue, not a numerical solver failure.
- Preserve the exact commit SHA, pipeline URL, logs and JSON artifacts for engineering evidence.

## Security and scope

- Keep the GitHub repository private.
- Install CircleCI's GitHub App with access limited to this repository.
- Do not expose repository secrets in logs or artifacts.
- Do not run untrusted fork code on a self-hosted runner.
- CircleCI Free credits are limited; the pipeline is deliberately serial. If the monthly allowance is exhausted, wait for the next monthly refill rather than enabling paid usage.
- A green CI run is software verification evidence only. It is not physical validation, code compliance, safety certification or design qualification.
