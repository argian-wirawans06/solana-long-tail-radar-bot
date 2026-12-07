#!/usr/bin/env bash
# Start the Radar Agent. Suitable as the ExecStart of a systemd user service:
#   [Service]
#   WorkingDirectory=/home/<user>/workspace/long-tail-agent
#   ExecStart=/home/<user>/workspace/long-tail-agent/scripts/run.sh
#   Restart=always
set -euo pipefail
cd "$(dirname "$0")/.."
exec node src/bot.js
