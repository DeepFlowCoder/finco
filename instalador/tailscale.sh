#!/bin/sh
# finco.app's PATH holds only the package and the system (preparar.sh), and Tailscale is neither: the phone door,
# its service and «Aparatos» need the person's own Tailscale command. This runs it from where Tailscale installs it
# on macOS, in the order a Terminal finds it: Homebrew, the launcher the app's «Install CLI» writes, then the app,
# whose own binary is the command. It looks on every call, so a Tailscale installed after finco opened is found.
# FC_TAILSCALE_CANDIDATES replaces the list (colon-separated) so a test runs a stand-in, never the person's Tailscale.
# 127 is the shell's «command not found»: «Aparatos» reads it as Tailscale missing, not as Tailscale disconnected.
IFS=:
set -f
for t in ${FC_TAILSCALE_CANDIDATES:-/opt/homebrew/bin/tailscale:/usr/local/bin/tailscale:/Applications/Tailscale.app/Contents/MacOS/Tailscale}; do
  [ -f "$t" ] && [ -x "$t" ] && exec "$t" "$@"
done
echo "finco: no encuentro el programa de Tailscale en esta Mac" >&2
exit 127
