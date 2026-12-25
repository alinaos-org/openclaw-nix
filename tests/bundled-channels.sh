# Every chat channel a host bundles loads from the gateway's own tree. A channel that
# does not only prints a warning and is missing, so an evaluation, a health check or a
# config validation passes: upstream's npm tree linked dist-runtime to dist, OpenClaw
# preferred that path, and its channel loader refused Slack and WhatsApp for the link.
# usage: bundled-channels.sh <gateway package>
set -euo pipefail
gateway=$1
export HOME=$PWD/home OPENCLAW_NIX_MODE=1 OPENCLAW_STATE_DIR=$PWD/state OPENCLAW_CONFIG_PATH=$PWD/openclaw.json
mkdir -p "$HOME" "$OPENCLAW_STATE_DIR"
cat > openclaw.json <<'JSON'
{
  "gateway": {"mode": "local", "port": 18999, "bind": "loopback", "auth": {"mode": "token", "token": "check"}},
  "channels": {
    "discord": {"enabled": true, "token": "check"},
    "slack": {"enabled": true, "mode": "socket", "botToken": "xoxb-check", "appToken": "xapp-check"},
    "whatsapp": {"enabled": true, "dmPolicy": "allowlist", "allowFrom": ["+15555550100"]}
  },
  "plugins": {"entries": {"discord": {"enabled": true}, "slack": {"enabled": true}, "whatsapp": {"enabled": true}}}
}
JSON
"$gateway/bin/openclaw" channels list > out 2>&1 || { cat out; exit 1; }
cat out
if grep -F "failed to load bundled channel" out; then exit 1; fi
for channel in Discord Slack WhatsApp; do
  grep -qi "^ *[^a-z]*$channel" out || { echo "$channel is not listed" >&2; exit 1; }
done
