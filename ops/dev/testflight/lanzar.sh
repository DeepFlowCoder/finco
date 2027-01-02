#!/usr/bin/env bash
# Starts testflight.yml on a version tag and waits for its run, ending red when it does (release.yml and
# testflight-renew.yml both call it, because a run started with the job token notifies nobody).
#   bash ops/dev/testflight/lanzar.sh <tag> [renew]
# Environment: GH_TOKEN and GH_REPO (gh's own).
set -euo pipefail

TAG="${1:-}"
MODE="${2:-release}"
[ -n "$TAG" ] || { echo "usage: bash ops/dev/testflight/lanzar.sh <tag> [renew]" >&2; exit 2; }
[ "$MODE" = release ] || [ "$MODE" = renew ] || { echo "the mode is release or renew" >&2; exit 2; }

# A tag from before the iPhone app carries no such workflow; the next version starts the iPhone builds.
gh api "repos/$GH_REPO/contents/.github/workflows/testflight.yml?ref=$TAG" --silent \
  || { echo "::notice::$TAG predates the TestFlight workflow: its iPhone build is not made"; exit 0; }

START="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
if [ "$MODE" = renew ]; then
  gh workflow run testflight.yml --ref "$TAG" -f renew=true
else
  gh workflow run testflight.yml --ref "$TAG"
fi

TITLE="testflight $TAG $MODE"
ID=""
for _ in $(seq 1 30); do
  ID="$(gh run list --workflow testflight.yml --event workflow_dispatch --json databaseId,displayTitle,createdAt \
    --jq "[.[] | select(.displayTitle == \"$TITLE\" and .createdAt >= \"$START\")] | max_by(.createdAt) | .databaseId // empty")"
  [ -z "$ID" ] || break
  sleep 10
done
[ -n "$ID" ] || { echo "cannot find the TestFlight run that was just started" >&2; exit 1; }
echo "Waiting for TestFlight run $ID"
gh run watch "$ID" --exit-status --interval 30
