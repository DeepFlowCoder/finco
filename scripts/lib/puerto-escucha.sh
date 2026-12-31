# The one reading of «who listens on this port» for every shell program that asks it (app, form, door and board scripts and
# their keep-alive wrappers). Observing a port is separate from owning what listens there: whoever signals or unpublishes
# must still prove ownership on its own.
#
# lsof(8) exits 1 both when nobody listens and when the search failed (it then prints a diagnostic), so the answer is valid
# only when the exit is 0, or 1 with no output at all, and every line is a process number. Anything else is «not checked».
# The exit status is captured with `|| rc=$?` so a sourcing script under `set -e` (including bash's POSIX mode, which is how
# macOS runs `sh script`) does not leave on lsof's ordinary exit 1.

# puerto_quien PORT: prints the listeners' process numbers, nothing when checked free, or «?» when it could not be checked.
puerto_quien() {
  local o rc=0
  o="$(lsof -nP -tiTCP:"$1" -sTCP:LISTEN 2>&1)" || rc=$?
  if { [ "$rc" = 0 ] || { [ "$rc" = 1 ] && [ -z "$o" ]; }; } && ! printf '%s\n' "$o" | grep -qv '^[0-9]*$'; then
    printf '%s' "$o"
  else
    printf '?'
  fi
}

# puerto_escuchan PORT: like puerto_quien, but a failed check is a non-zero status and prints nothing.
puerto_escuchan() {
  local o
  o="$(puerto_quien "$1")"
  [ "$o" != "?" ] || return 1
  printf '%s' "$o"
}
