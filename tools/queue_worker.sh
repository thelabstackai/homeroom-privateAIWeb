#!/bin/sh
# Sequential job runner for the local model. Each line of .orchestrator/queue.txt is the argument list for
# tools/qwen_task.py. Processed lines move to .orchestrator/queue.done. Exits when the queue is empty.
# Usage: echo '<task.md> --context a.swift b.swift' >> .orchestrator/queue.txt; tools/queue_worker.sh &
cd "$(dirname "$0")/.." || exit 1
Q=.orchestrator/queue.txt
LOCK=.orchestrator/queue.lock
mkdir "$LOCK" 2>/dev/null || { echo "worker already running"; exit 0; }
trap 'rmdir "$LOCK"' EXIT
# Wait for any manually started qwen_task run to finish first (Ollama serves one request at a time).
while pgrep -f "tools/qwen_task.py" >/dev/null; do sleep 5; done
while [ -s "$Q" ]; do
  job=$(head -n 1 "$Q")
  tail -n +2 "$Q" > "$Q.tmp" && mv "$Q.tmp" "$Q"
  echo "=== $(date +%H:%M:%S) START $job"
  # shellcheck disable=SC2086
  python3 tools/qwen_task.py $job 2>&1 | grep '\[qwen_task\]'
  echo "$job" >> .orchestrator/queue.done
  echo "=== $(date +%H:%M:%S) END"
done
