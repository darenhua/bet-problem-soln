#!/bin/sh
# claude plugin test refuses to run inside the repo, so run it from a temp dir against the absolute plugin path.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "${TMPDIR:-/tmp}"
claude plugin validate "$ROOT/plugin"
claude plugin test "$ROOT/plugin"
