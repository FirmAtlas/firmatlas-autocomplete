#!/bin/sh
# Runs scripts/browser-check.mjs in the Playwright Docker image against a
# running demo server (npm run demo). Playwright and axe are installed in a
# Docker volume, not in this repo. Build first: the IIFE check uses dist/.
set -eu
cd "$(dirname "$0")/.."
PLAYWRIGHT_VERSION="${PLAYWRIGHT_VERSION:-1.65.0}"
AXE_VERSION="${AXE_VERSION:-4.14.0}"
exec docker run --rm --init --ipc=host \
  --add-host host.docker.internal:host-gateway \
  -v "$PWD":/repo:ro \
  -v firmatlas-autocomplete-playwright:/deps \
  -e BASE -e ENDPOINT -e KEY -e NAME_Q -e NUM_Q -e NUM_VAT -e ONLY -e JSON \
  "mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble" \
  sh -c "cd /deps && { [ -f node_modules/.pw-${PLAYWRIGHT_VERSION}-axe-${AXE_VERSION} ] || { npm init -y >/dev/null && npm i --no-audit --no-fund --silent playwright@${PLAYWRIGHT_VERSION} @axe-core/playwright@${AXE_VERSION} && touch node_modules/.pw-${PLAYWRIGHT_VERSION}-axe-${AXE_VERSION}; }; } && cp /repo/scripts/browser-check.mjs /deps/ && node /deps/browser-check.mjs"
