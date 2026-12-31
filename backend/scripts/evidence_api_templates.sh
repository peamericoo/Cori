#!/usr/bin/env bash
# Keep the entry point, avoid credentials and response bodies in process arguments.
set -euo pipefail
exec python3 "$(dirname "$0")/templates_probe.py"
