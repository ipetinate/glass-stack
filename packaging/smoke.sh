#!/usr/bin/env bash
set -euo pipefail

base=http://127.0.0.1:8070
for attempt in $(seq 1 30); do
  if curl -fsS "$base/api/ready" >/dev/null; then break; fi
  sleep 1
done
curl -fsS "$base/api/ready"
curl -fsS "$base/api/v1/setup/status" | grep -Eq '"required":true'
curl -fsS "$base/terminal" | grep -q 'id="root"'
curl -fsSI "$base/" | grep -qi "frame-ancestors 'none'"
