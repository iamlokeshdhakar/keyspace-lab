#!/bin/sh
# Start Keyspace Lab on macOS or Linux. In a terminal, in this folder, type: sh start-mac-linux.sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is missing. Please install it from https://nodejs.org (the version marked LTS), then try again."
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "Installing. This happens only once and needs the internet..."
  npm install --no-audit --no-fund || { echo "The installation did not work. The messages above say why."; exit 1; }
fi
echo "Starting. Your browser opens by itself. If it doesn't, open the address that you see below."
echo "To stop the site, press Ctrl and C."
npm run open
