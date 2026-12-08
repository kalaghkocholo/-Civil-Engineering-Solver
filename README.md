# Civil

Civil is a browser-based engineering analysis application under active research and development.

The repository contains application source code, automated tests, and build tooling. The project is evolving; available functionality and its limitations are documented in the application and test suite.

## Development

Requirements: Node.js 22.12.x and npm 10.x.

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

## Scope of this repository

This repository is the software implementation and automated verification surface. Internal research notes, unpublished validation datasets, detailed development plans, and non-public design records are not intended as public documentation.
