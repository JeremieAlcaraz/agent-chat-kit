set shell := ["bash", "-cu"]

pc_port := "13201"

default: dev

# Run the complete development stack in the Process Compose TUI.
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

    exec process-compose up --ordered-shutdown -p {{pc_port}} -f process-compose.yml

# Validate the Process Compose configuration without starting the stack.
pc-check:
    process-compose -p {{pc_port}} -f process-compose.yml --dry-run

# Run the non-TUI supervisor directly (useful for automation).
dev-headless:
    pnpm dev

# Pack the SDK and validate it from a temporary external consumer.
consumer-check:
    pnpm packages:consumer

# Keep the generated consumer directory so it can be inspected manually.
consumer-show:
    node scripts/check-packages.mjs --keep
