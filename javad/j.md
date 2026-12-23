Civil — Read-Only Recovery Audit

Inspect the current Codespaces workspace. Do not modify, create, delete, stage, commit, push, reset, checkout, or clean any existing project files.

1. Show repository path, branch, HEAD commit and full Git status, including untracked files.
2. Locate:
    * src/engineering/model.ts
    * src/engineering/capabilities.ts
    * src/engineering/classification.ts
    * src/engineering/engineering.test.ts
3. Locate all reports for Phases 1, 2A, 2B, 2C, 3A, 3B and 3C, especially under javad/.
4. Check whether relevant files are ignored by Git.
5. Classify each file as tracked, untracked, or ignored.
6. Do not print full file contents.

Save the findings in a new Markdown report:

javad/recovery-audit-report.md

If javad/ does not exist, report that fact and do not create the directory or file.

The report must include:

* Date and time of audit
* Repository path, branch and HEAD
* Full Git 