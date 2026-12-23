# Civil

Civil is a browser-based engineering analysis application under active research and development.

The repository contains application source code, automated tests, and build tooling. The project is evolving; available functionality and its limitations are documented in the application and test suite.

## Development

Requirements: Node.js 26.15.1 or later within 26.x, with npm 11.21.3. The `.nvmrc` file pins the tested runtime.

```bash
npm ci
npm run typecheck
npm test
npm run build
```

## Important notice

Civil is a research and development project. It has not been qualified for safety-critical or code-compliance decisions. Results must be independently reviewed by a qualified engineer and must not be used as the sole basis for design, construction, or public-safety decisions.

## Security

Do not commit credentials, API tokens, private keys, environment files, customer data, or confidential project files. Use the hosting provider's encrypted secret store for runtime credentials. See [SECURITY.md](SECURITY.md) for reporting security issues.

## Repository visibility

This repository currently contains internal development records, research notes, benchmark evidence, and CI artifacts. Keep it private until a separate release review has removed or relocated those materials and the complete Git history and retained artifacts have been reviewed. Removing a file from the latest commit does not remove it from earlier commits.
