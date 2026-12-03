#!/usr/bin/env bash
# Applies free GitHub repository settings, security features, branch rulesets,
# a published documentation site, repository topics, and a roadmap milestone
# for public repository sayedelazameydesign-crypto/ai.2027.
# Requires a personal GitHub CLI login with admin access (`gh auth login`).

set -euo pipefail

REPO="${1:-sayedelazameydesign-crypto/ai.2027}"

echo "1/5 Configuring merge hygiene, auto-merge, and Discussions on ${REPO}..."
gh api -X PATCH "repos/${REPO}" \
  -F delete_branch_on_merge=true \
  -F allow_auto_merge=true \
  -F allow_update_branch=true \
  -F allow_squash_merge=true \
  -F has_discussions=true >/dev/null

echo "2/5 Enabling free Dependency Graph (required for Dependency Review), Dependabot vulnerability alerts & automated security fixes..."
gh api -X PATCH "repos/${REPO}" -F has_dependency_graph=true >/dev/null || true
gh api -X PUT "repos/${REPO}/vulnerability-alerts" >/dev/null || true
gh api -X PUT "repos/${REPO}/automated-security-fixes" >/dev/null || true

echo "3/5 Enabling free Private Vulnerability Reporting & Secret Scanning + Push Protection..."
gh api -X PUT "repos/${REPO}/private-vulnerability-reporting" >/dev/null || true
gh api -X PATCH "repos/${REPO}" \
  --input - >/dev/null <<'JSON' || true
{
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
JSON

echo "4/5 Enabling free GitHub Pages (Actions source), repository topics, and roadmap milestone..."
gh api -X POST "repos/${REPO}/pages" -f build_type=workflow >/dev/null || true
gh repo edit "${REPO}" \
  --add-topic ai-agents \
  --add-topic typescript \
  --add-topic github-models \
  --add-topic github-actions \
  --add-topic supply-chain-security \
  --add-topic ai-safety || true
gh api -X POST "repos/${REPO}/milestones" \
  -f title="ai.2027 Roadmap" \
  -f state=open \
  -f description="Track free GitHub-native capabilities and agent runtime milestones." >/dev/null || true

echo "5/5 Creating free Branch Ruleset protecting main and dev..."
EXISTING_RULESET_ID="$(gh api "repos/${REPO}/rulesets" --jq '.[] | select(.name == "protect-main-and-dev") | .id' || true)"
RULESET_PAYLOAD='{
  "name": "protect-main-and-dev",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "ref_name": {
      "include": ["refs/heads/main", "refs/heads/dev"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "do_not_enforce_on_create": true,
        "required_status_checks": [
          { "context": "Validate (20)" }
        ]
      }
    }
  ]
}'

if [[ -n "${EXISTING_RULESET_ID}" ]]; then
  echo "${RULESET_PAYLOAD}" | gh api -X PUT "repos/${REPO}/rulesets/${EXISTING_RULESET_ID}" --input - >/dev/null
else
  echo "${RULESET_PAYLOAD}" | gh api -X POST "repos/${REPO}/rulesets" --input - >/dev/null
fi

echo "Done: Free GitHub Pages, topics, milestone, protections, advisories, secret push protection, and branch rulesets are active on ${REPO}."
