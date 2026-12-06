#!/usr/bin/env python3
"""Delegate a coding task to the local Ollama model (default qwen3.6:35b).

Claude acts as architect / reviewer / tester; this script is the "hands".

Every request is built from:
  1. .orchestrator/ROLE.md         - who the coder is + output format
  2. .orchestrator/CONVENTIONS.md  - architecture contract (stable)
  3. .orchestrator/LESSONS.md      - persistent memory of past mistakes (grows over time)
  4. the task file                 - what to build now
  5. --context files               - existing code the task must integrate with

The reply must contain files in this exact envelope:
    <<<FILE relative/path.tsx>>>
    ...content...
    <<<END>>>
which are written under the repo root. Raw replies are kept in .orchestrator/runs/.

Usage:
  tools/qwen_task.py .orchestrator/tasks/T01-security.md --context Packages/.../LLMProvider.swift
  tools/qwen_task.py TASK --dry-run        # print the prompt size only
  tools/qwen_task.py TASK --fix ERRORS.txt # follow-up: give compiler errors / review notes
"""
import argparse, json, os, re, sys, time, urllib.request, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
ORCH = ROOT / ".orchestrator"
FILE_RE = re.compile(r"<<<FILE\s+([^>\s]+)\s*>>>\n(.*?)\n?<<<END>>>", re.S)


def read(p):
    return pathlib.Path(p).read_text(encoding="utf-8")


def build_digest(dirs):
    import subprocess
    out = []
    for d in dirs:
        r = subprocess.run([sys.executable, "-I", str(ROOT / "tools" / "api_digest.py"), str(ROOT / d)],
                           capture_output=True, text=True, check=True)
        out.append(r.stdout)
    return "\n".join(out)


def build_messages(task_path, context, fix_path, digest_dirs=()):
    system = "\n\n".join(
        read(ORCH / name) for name in ("ROLE.md", "CONVENTIONS.md", "LESSONS.md") if (ORCH / name).exists()
    )
    parts = [f"# TASK\n\n{read(task_path)}"]
    if digest_dirs:
        parts.append("# PUBLIC API OF THE CORE PACKAGES (signatures only; use exactly these names)\n```ts\n"
                     + build_digest(digest_dirs) + "\n```")
    for c in context:
        cp = ROOT / c if not os.path.isabs(c) else pathlib.Path(c)
        rel = cp.relative_to(ROOT) if cp.is_relative_to(ROOT) else cp.name
        parts.append(f"# EXISTING FILE (read-only context): {rel}\n```\n{read(cp)}\n```")
    if fix_path:
        parts.append(
            "# FIX REQUEST\nYour previous output for this task has the problems below (compiler errors and/or "
            "reviewer notes). Re-emit EVERY affected file in full using the <<<FILE>>> envelope. Do not emit unchanged files.\n\n"
            + read(fix_path)
        )
    # Recency matters: repeat every lesson as a short checklist at the END of the request (the model tends to
    # forget system-prompt lessons after a long thinking phase).
    lessons_path = ORCH / "LESSONS.md"
    if lessons_path.exists():
        bullets = [l.strip() for l in read(lessons_path).splitlines() if re.match(r"^- L\d+", l.strip())]
        parts.append("# PRE-FLIGHT CHECKLIST — before emitting, verify your code violates NONE of these past mistakes:\n"
                     + "\n".join(b.split(". ", 1)[0] + ". " + b.split(". ", 1)[-1][:160] for b in bullets))
    return [{"role": "system", "content": system}, {"role": "user", "content": "\n\n".join(parts)}]


def call_ollama(model, messages, think, num_ctx, log):
    body = json.dumps({
        "model": model, "messages": messages, "stream": True, "think": think,
        "options": {"temperature": 0.2, "top_p": 0.9, "num_ctx": num_ctx, "num_predict": 60000},
    }).encode()
    req = urllib.request.Request("http://localhost:11434/api/chat", data=body,
                                 headers={"Content-Type": "application/json"})
    content, thinking, stats = [], [], {}
    with urllib.request.urlopen(req, timeout=3600) as resp:
        for line in resp:
            if not line.strip():
                continue
            d = json.loads(line)
            m = d.get("message", {})
            if m.get("thinking"):
                thinking.append(m["thinking"])
            if m.get("content"):
                content.append(m["content"])
                log.write(m["content"]); log.flush()
            if d.get("done"):
                stats = {k: d.get(k) for k in ("prompt_eval_count", "eval_count", "eval_duration", "total_duration")}
    return "".join(content), "".join(thinking), stats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("task")
    ap.add_argument("--context", nargs="*", default=[])
    ap.add_argument("--fix")
    ap.add_argument("--digest", nargs="*", default=[], help="source dirs to summarise as a public-API digest")
    ap.add_argument("--model", default=os.environ.get("QWEN_MODEL", "qwen3.6:35b"))
    ap.add_argument("--no-think", action="store_true")
    ap.add_argument("--num-ctx", type=int, default=98304)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    msgs = build_messages(a.task, a.context, a.fix, a.digest)
    size = sum(len(m["content"]) for m in msgs)
    print(f"[qwen_task] prompt ~{size // 4} tokens, model={a.model}, think={not a.no_think}", flush=True)
    if a.dry_run:
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    name = pathlib.Path(a.task).stem + ("-fix" if a.fix else "")
    (ORCH / "runs").mkdir(parents=True, exist_ok=True)
    raw_path = ORCH / "runs" / f"{stamp}-{name}.md"
    t0 = time.time()
    with open(raw_path, "w", encoding="utf-8") as log:
        content, thinking, stats = call_ollama(a.model, msgs, not a.no_think, a.num_ctx, log)
    if thinking:
        (ORCH / "runs" / f"{stamp}-{name}.thinking.md").write_text(thinking, encoding="utf-8")

    files = FILE_RE.findall(content)
    if not files:
        print(f"[qwen_task] ERROR: no <<<FILE>>> blocks found. Raw reply: {raw_path}")
        sys.exit(2)
    for rel, body in files:
        rel = rel.strip()
        if rel.startswith("/") or ".." in pathlib.PurePosixPath(rel).parts or rel.startswith("reference/"):
            print(f"[qwen_task] REFUSED unsafe path {rel}")
            continue
        out = ROOT / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        body = re.sub(r"^```[a-zA-Z]*\n", "", body)          # strip stray code fences
        body = re.sub(r"\n```\s*$", "", body)
        out.write_text(body.rstrip() + "\n", encoding="utf-8")
        print(f"[qwen_task] wrote {rel} ({body.count(chr(10)) + 1} lines)")
    secs = time.time() - t0
    ev = stats.get("eval_count") or 0
    print(f"[qwen_task] done in {secs:.0f}s, prompt={stats.get('prompt_eval_count')} out={ev} tokens, raw={raw_path.name}")


if __name__ == "__main__":
    main()
