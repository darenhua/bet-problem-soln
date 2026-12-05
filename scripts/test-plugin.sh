#!/bin/sh
# Validates the mod, typechecks it against the installed Claude Code types, and runs its tests.
# claude plugin test refuses to run inside the repo, so run it from a temp dir against the absolute plugin path.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
P="$ROOT/plugin"
TMP=$(mktemp -d "${TMPDIR:-/tmp}/org-plugin.XXXXXX")
trap 'rm -rf "$TMP"' EXIT

# Types: the engine writes plugin/.claude-plugin/types/ once it has loaded the mod; before that, use the
# types file the plugin-authoring skill writes (newest), or CLAUDE_CODE_TYPES=<path to claude-code.d.ts>.
if [ -d "$P/.claude-plugin/types" ]; then
  "$ROOT/node_modules/.bin/tsc" -p "$P/tsconfig.json"
  echo "plugin typecheck: ok (.claude-plugin/types)"
else
  TYPES=${CLAUDE_CODE_TYPES:-$(ls -t /tmp/claude-*/bundled-skills/*/*/plugin-authoring/types/claude-code.d.ts 2>/dev/null | head -1)}
  if [ -n "$TYPES" ] && [ -f "$TYPES" ]; then
    cat > "$TMP/tsconfig.json" <<EOF
{ "compilerOptions": { "target": "es2023", "lib": ["es2023"], "types": [], "module": "esnext",
    "moduleResolution": "bundler", "strict": true, "noUncheckedIndexedAccess": true, "noEmit": true,
    "skipLibCheck": true, "jsx": "react", "jsxFactory": "h", "jsxFragmentFactory": "Fragment" },
  "files": ["$TYPES"], "include": ["$P/hooks/**/*", "$P/tests/**/*"] }
EOF
    "$ROOT/node_modules/.bin/tsc" -p "$TMP/tsconfig.json"
    echo "plugin typecheck: ok ($TYPES)"
  else
    echo "plugin typecheck: SKIPPED (no Claude Code types found; load the plugin-authoring skill or set CLAUDE_CODE_TYPES)"
  fi
fi

cd "$TMP"
claude plugin validate "$P"
claude plugin test "$P"
