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

# Run the disposable relational smoke in the existing Astro consumer (no browser opening).
smoke-relations:
    #!/usr/bin/env bash
    set -euo pipefail
    pnpm packages:build
    if [[ -f .env.local ]]; then
      set -a
      source .env.local
      set +a
    fi
    exec pnpm --filter @jeremie/astro-chat-example dev --host 127.0.0.1

# Model-free tests, types, and build for the existing Astro consumer + relational smoke.
smoke-relations-test:
    pnpm packages:build
    pnpm --filter @jeremie/astro-chat-example test
    pnpm --filter @jeremie/astro-chat-example check
    pnpm --filter @jeremie/astro-chat-example build

# Génère les fichiers de secrets depuis 1Password (jamais versionnés)
env:
    #!/usr/bin/env bash
    set -euo pipefail
    # Service account 1Password "agents" (Trousseau) : sans app ni Touch ID ; sinon repli sur l'app
    if t="$(/usr/bin/security find-generic-password -s op-service-account -a agents -w 2>/dev/null)"; then export OP_SERVICE_ACCOUNT_TOKEN="$t"; fi
    gen() { op inject --account my.1password.eu --force -i "$1" -o "$2" >/dev/null && chmod 600 "$2" && echo "✅ $2"; }
    gen .env.local.tpl .env.local
