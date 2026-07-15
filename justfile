set shell := ["bash", "-cu"]

default:
    @just --list

dev:
    #!/usr/bin/env bash
    set -euo pipefail

    if [[ -f .env.local ]]; then
      set -a
      source .env.local
      set +a
    else
      echo "Missing .env.local. Copy .env.example and configure OpenAI." >&2
    fi

    npm run dev &
    app_pid=$!
    trap 'kill "$app_pid" 2>/dev/null || true' EXIT INT TERM

    for _ in {1..60}; do
      if curl --fail --silent --output /dev/null http://localhost:3201; then
        open http://localhost:3201
        echo "AI chat SDK is running at http://localhost:3201"
        echo "Press Ctrl-C to stop."
        wait "$app_pid"
        exit 0
      fi
      sleep 1
    done

    echo "Timed out waiting for http://localhost:3201" >&2
    exit 1
