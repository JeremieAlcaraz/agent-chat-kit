set shell := ["bash", "-cu"]

default: dev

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

    (
      for _ in {1..60}; do
        if curl --fail --silent --output /dev/null http://localhost:3201; then
          if [[ "${CHAT_DEV_SKIP_OPEN:-0}" != "1" ]]; then
            open http://localhost:3201
          fi
          echo "AI chat SDK is running at http://localhost:3201"
          echo "Press Ctrl-C to stop."
          exit 0
        fi
        sleep 1
      done

      echo "Timed out waiting for http://localhost:3201" >&2
      exit 1
    ) &
    opener_pid=$!

    cleanup() {
      kill "$opener_pid" 2>/dev/null || true
    }
    trap cleanup EXIT
    trap 'cleanup; exit 130' INT
    trap 'cleanup; exit 143' TERM

    pnpm dev
