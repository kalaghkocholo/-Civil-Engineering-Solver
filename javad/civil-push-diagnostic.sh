#!/usr/bin/env bash
# Read-only diagnostic for pushing Civil-Main to the user's GitHub repository.
# This script does NOT commit, push, pull, fetch, reset, or modify project files.

set +e

TARGET="kalaghkocholo/-Civil-Engineering-Solver"
REPORT="javad/push-diagnostic-$(date +%Y-%m-%d-%H%M%S).txt"

mkdir -p javad

{
  echo "===== CIVIL PUSH DIAGNOSTIC ====="
  date -Is 2>/dev/null || date
  echo

  echo "===== WORKSPACE ====="
  pwd
  echo

  echo "===== CURRENT BRANCH ====="
  git branch --show-current 2>&1
  echo

  echo "===== WORKING TREE STATUS ====="
  git status --short --branch 2>&1
  echo

  echo "===== REMOTES (credentials hidden) ====="
  git remote | while IFS= read -r remote_name; do
    echo "Remote: $remote_name"
    git remote get-url --all "$remote_name" 2>/dev/null |
      sed -E 's#(https?://)[^/@]+:[^/@]+@#\1[credentials-hidden]@#; s#(https?://)[^/@]+@#\1[credentials-hidden]@#'
    echo "Push URL(s):"
    git remote get-url --push --all "$remote_name" 2>/dev/null |
      sed -E 's#(https?://)[^/@]+:[^/@]+@#\1[credentials-hidden]@#; s#(https?://)[^/@]+@#\1[credentials-hidden]@#'
    echo
  done
  echo

  echo "===== AUTHENTICATED GITHUB ACCOUNT ====="
  if command -v gh >/dev/null 2>&1; then
    gh api user --jq '.login' 2>&1
  else
    echo "GitHub CLI (gh) is not installed."
  fi
  echo

  echo "===== TARGET REPOSITORY PERMISSIONS ====="
  if command -v gh >/dev/null 2>&1; then
    gh api "repos/$TARGET" --jq '.permissions' 2>&1
  else
    echo "Cannot check permissions: gh is not installed."
  fi
  echo

  echo "===== TEST EACH REMOTE READ ACCESS (no changes) ====="
  git remote | while IFS= read -r remote_name; do
    echo "Remote: $remote_name"
    git remote get-url --push --all "$remote_name" 2>/dev/null |
    while IFS= read -r remote_url; do
      if [ -z "$remote_url" ]; then continue; fi
      if GIT_TERMINAL_PROMPT=0 git ls-remote "$remote_url" HEAD >/dev/null 2>&1; then
        echo "  ls-remote: OK (repository reachable)"
      else
        echo "  ls-remote: FAILED (authentication, permission, URL, or network issue)"
      fi
    done
  done
  echo

  echo "===== END ====="
  echo "This report contains no GitHub token or password."
} > "$REPORT" 2>&1

echo "Ú¯Ø²Ø§Ø±Ø´ Ø³Ø§Ø®ØªÙ Ø´Ø¯:"
echo "$REPORT"
echo
echo "Ø¨Ø±Ø§Û ÙÙØ§ÛØ´ Ú¯Ø²Ø§Ø±Ø´:"
echo "cat \"$REPORT\""
