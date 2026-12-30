Investigate the Git push permission issue. Do not modify the project.

MANDATORY WORKING DIRECTORY:
/workspaces/Civil-Main

TARGET REPOSITORY:
https://github.com/kalaghkocholo/-Civil-Engineering-Solver.git

First, verify:

1. pwd and git rev-parse --show-toplevel
2. Git remote URLs using git remote -v
3. Current branch (must be main)
4. Working tree status using git status
5. Local and remote commit positions.

Then investigate authentication:
6. Run gh auth status if GitHub CLI is installed.
7. Identify which GitHub account is currently authenticated.
8. Determine which identity and authentication method Git uses for HTTPS pushes.
9. Investigate why the previous push failed with:
403 Permission denied to jsakhaei61

The repository owner has confirmed that jsakhaei61 is listed as a collaborator with both Read and Write permissions. Do not assume that missing collaborator permission is the cause.

STRICT SAFETY RULES:

* Work ONLY in /workspaces/Civil-Main.
* Do NOT access or modify /workspaces/-Civil-Engineering-Solver.
* Do NOT modify, delete, or overwrite any project files.
* Do NOT create commits or push anything.
* Do NOT pull, reset, rebase, or force-push.
* Do NOT create any branches. Only main is allowed.
* Do NOT expose, print, or store passwords, tokens, credentials, or other secrets.
* Do NOT change Git or GitHub authentication settings yet.

Save a concise diagnostic report in the existing javad/ directory, using a new descriptive filename.

Finally, show:

* The authenticated GitHub username.
* Whether that identity has effective write access to the target repository.
* The exact likely cause of the 403 error.
* The safest next step to fix it without losing any local commits or changes.

This is an investigation only. Stop after producing the report and wait for further instructions.