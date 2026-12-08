# Security Policy

## Supported versions

Only the current default branch is actively maintained. Older commits and snapshots are provided for development history and are not security-supported releases.

## Reporting a vulnerability

Please do not publish suspected vulnerabilities, credentials, access tokens, private URLs, or exploit details in public issues or discussions.

Use GitHub's private vulnerability reporting feature for this repository (the **Report a vulnerability** option in the Security tab). Include:
- the affected component and commit, if known;
- a concise description and impact assessment;
- reproducible steps or a minimal proof of concept;
- any suggested mitigation.

If private vulnerability reporting is unavailable, contact the repository owner privately through GitHub before disclosing details publicly.

## Credential handling

- Never commit secrets or production environment files.
- Store runtime credentials in encrypted deployment-provider environment variables.
- Use the minimum required permission and scope for CI credentials.
- Rotate or revoke any credential that may have been exposed; deleting the file or commit is not sufficient.
- Do not place secrets in CI logs, test snapshots, fixtures, artifacts, URLs, or issue comments.
- Treat CI artifacts and deployment logs as potentially public whenever repository or project access is public.

## Engineering safety

Civil is under active research and development and is not qualified for safety-critical use. A security report does not imply engineering validation or fitness for a particular purpose.
