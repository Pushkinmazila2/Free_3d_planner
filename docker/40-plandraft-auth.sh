#!/bin/sh
set -eu

# 1. Configure HTTP Basic Auth from AUTH_USER / AUTH_PASSWORD
AUTH_FILE="/etc/nginx/.htpasswd"
AUTH_INC="/etc/nginx/conf.d/auth.inc"

if [ -n "${AUTH_USER:-}" ] && [ -n "${AUTH_PASSWORD:-}" ]; then
  htpasswd -bc "$AUTH_FILE" "$AUTH_USER" "$AUTH_PASSWORD" >/dev/null 2>&1
  cat > "$AUTH_INC" <<'EOF'
auth_basic "PlanDraft CAD";
auth_basic_user_file /etc/nginx/.htpasswd;
EOF
  echo "[PlanDraft] HTTP Basic Auth enabled for user: ${AUTH_USER}"
else
  echo "# HTTP Basic Auth disabled (AUTH_USER / AUTH_PASSWORD not set)" > "$AUTH_INC"
  echo "[PlanDraft] HTTP Basic Auth disabled"
fi

# 2. Inject runtime GitHub / versioning ENV into /usr/share/nginx/html/env-config.js
escape_js() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

GH_OWNER=$(escape_js "${GITHUB_OWNER:-}")
GH_REPO=$(escape_js "${GITHUB_REPO:-}")
GH_BRANCH=$(escape_js "${GITHUB_BRANCH:-main}")
GH_FOLDER=$(escape_js "${GITHUB_FOLDER:-projects}")
GH_TOKEN=$(escape_js "${GITHUB_TOKEN:-}")
GH_AUTOSAVE="${GITHUB_AUTOSAVE:-true}"
GH_INTERVAL="${GITHUB_AUTOSAVE_INTERVAL:-120}"
GH_SHARED_RAW="${GITHUB_SHARED_REPOS:-[]}"
case "$GH_SHARED_RAW" in
  \[*\]) ;;
  *) GH_SHARED_RAW="[]" ;;
esac

case "$GH_AUTOSAVE" in
  false|0|no|off) GH_AUTOSAVE_BOOL="false" ;;
  *) GH_AUTOSAVE_BOOL="true" ;;
esac

cat > /usr/share/nginx/html/env-config.js <<EOF
window.__PLANDRAFT_ENV__ = {
  GITHUB_OWNER: "${GH_OWNER}",
  GITHUB_REPO: "${GH_REPO}",
  GITHUB_BRANCH: "${GH_BRANCH}",
  GITHUB_FOLDER: "${GH_FOLDER}",
  GITHUB_TOKEN: "${GH_TOKEN}",
  GITHUB_AUTOSAVE: ${GH_AUTOSAVE_BOOL},
  GITHUB_AUTOSAVE_INTERVAL: ${GH_INTERVAL},
  GITHUB_SHARED_REPOS: ${GH_SHARED_RAW}
};
EOF
