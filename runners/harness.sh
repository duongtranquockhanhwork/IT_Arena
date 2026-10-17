#!/bin/sh
# Runs INSIDE a throw-away sandbox container (no network, read-only rootfs, cgroup limits).
# Input (environment variables set by the judge worker):
#   LANG_ID, SRC_FILE   - baked into each runner image
#   CODE_B64            - user source code, base64
#   NTESTS, IN_0..IN_n  - test inputs, base64
#   TL                  - time limit per test, in seconds (e.g. "2.0")
# Output (stdout, one line per event, parsed by the worker):
#   COMPILE_ERROR <b64 compiler output>
#   RESULT <index> <exit code> <elapsed ms> <b64 stdout> <b64 stderr>
#   DONE
set -u
cd /box

printf '%s' "$CODE_B64" | base64 -d > "$SRC_FILE"

case "$LANG_ID" in
  cpp)
    if ! g++ -O2 -std=c++17 -o /box/main "$SRC_FILE" 2> /box/compile.txt; then
      echo "COMPILE_ERROR $(head -c 8000 /box/compile.txt | base64 -w0)"
      exit 0
    fi
    RUN="/box/main"
    ;;
  python)
    RUN="python3 $SRC_FILE"
    ;;
  javascript)
    RUN="node $SRC_FILE"
    ;;
  *)
    echo "COMPILE_ERROR $(printf 'Unsupported language: %s' "$LANG_ID" | base64 -w0)"
    exit 0
    ;;
esac

i=0
while [ "$i" -lt "$NTESTS" ]; do
  eval "input_b64=\${IN_$i}"
  printf '%s' "$input_b64" | base64 -d > /box/in.txt

  start=$(date +%s%N)
  # timeout: 124 when the time limit is hit; the cgroup OOM killer gives 137 (SIGKILL).
  timeout -k 1 "$TL" $RUN < /box/in.txt > /box/out.txt 2> /box/err.txt
  code=$?
  end=$(date +%s%N)
  elapsed=$(( (end - start) / 1000000 ))

  echo "RESULT $i $code $elapsed $(head -c 1048576 /box/out.txt | base64 -w0) $(head -c 4000 /box/err.txt | base64 -w0)"
  rm -f /box/out.txt /box/err.txt
  i=$((i + 1))
done
echo "DONE"
