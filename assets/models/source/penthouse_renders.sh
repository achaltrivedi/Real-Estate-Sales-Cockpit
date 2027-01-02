#!/usr/bin/env bash
# Render the penthouse tour: depth maps, golden hour at 8K, night and day at 4K, then the smaller sizes.
#
#   bash assets/models/source/penthouse_renders.sh [golden|night|day ...]     # from the repo root, laptop PLUGGED IN
#
# Resumable: stops already rendered from the current scene are kept (delete a stop's largest .webp to redo it).
# To stop it, kill the whole tree: taskkill //F //T //PID <winpid printed at start>
set -u
cd "$(dirname "$0")/../../.."
B="/c/Program Files/Blender Foundation/Blender 4.2/blender.exe"
PY=${PYTHON:-python}  # needs cv2
LOGS="assets/models/env/logs"
mkdir -p "$LOGS"
SELF=$(cat /proc/$$/winpid 2>/dev/null || echo $$)
echo "penthouse_renders started $(date '+%F %T') (winpid $SELF)"
if [ "$(powershell -NoProfile -Command '(Get-CimInstance Win32_Battery).BatteryStatus' | tr -d '\r\n ')" = "1" ]; then
  echo "On battery: the GPU runs at a fraction of its speed. Plug the laptop in and run this again."
  exit 2
fi

powershell -NoProfile -Command "Add-Type -Namespace W -Name P -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; [W.P]::SetThreadExecutionState([uint32]2147483649) | Out-Null; while (Get-Process -Id $SELF -ErrorAction SilentlyContinue) { Start-Sleep 30 }" &
AWAKE=$!
trap 'kill $AWAKE 2>/dev/null' EXIT

run() { # log-name, args...
  local name=$1; shift
  "$B" -b --factory-startup -P assets/models/source/penthouse.py -- --out apps/web/public/tours "$@" > "$LOGS/penthouse-$name.log" 2>&1
  grep -a "^STOP\|^HAVE\|Traceback\|EXCEPTION\|Error:" "$LOGS/penthouse-$name.log"
}
STOPS=$("$PY" -c "import json; print(' '.join(s['id'] for s in json.load(open('assets/models/source/tours.json'))['residences']['penthouse']['stops']))" | tr -d '\r')

echo "=== depth $(date +%T)"
run depth --depth
"$PY" assets/images/tour_links.py | tail -1
for tod in ${@:-golden night day}; do
  width=4096; [ "$tod" = golden ] && width=8192  # the lighting everyone opens on gets the detail
  echo "=== $tod $width $(date +%T)"
  for stop in $STOPS; do
    # One launch per stop: the GPU has too little memory to keep the scene and the denoiser for a whole batch.
    for try in 1 2 3; do
      out=$(run "$tod" --tod "$tod" --stops "$stop" --width "$width" --samples "${SAMPLES:-32}" --skip-done)
      echo "$(date +%T) $tod $out"
      case "$out" in *STOP*|*HAVE*) break ;; esac
    done
  done
  "$PY" assets/images/tour_sizes.py | tail -1
done
"$PY" assets/images/tour_audit.py | grep -i "penthouse"
echo "=== done $(date +%T)"
