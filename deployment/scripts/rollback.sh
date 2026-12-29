#!/usr/bin/env bash
# Moved to the repository root. Kept so older update.sh runs and saved commands still work.
exec "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)/rollback.sh" "$@"