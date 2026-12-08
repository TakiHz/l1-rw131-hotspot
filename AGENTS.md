# AGENTS.md — l1-rw131-hotspot Constitution

> Precedence: AGENTS.md + canonical SPEC > `.slices/DESIGN_TASTE.md` > Global Governor defaults.

## 1. Product Mission & Stack
- **Mission:** Link One L1-RW131 (BCM5356 2MB Flash / 16MB RAM) Custom Hotspot Firmware + Render.com Cloud (talix080@gmail.com) + Mercado Pago Pix + Forensics .bin Inspector
- **Architecture / Stack:** Node.js 24 TypeScript (type-stripping), SQLite/PostgreSQL, BearSSL ANSI C Embedded Agent, HTML5/CSS3 Modern Web

## 2. Non-Negotiable Engineering & Design Rules
- Zero brick risk: inspect OEM .bin before flashing
- Server-only Pix webhook verification
- Unslop + Apple Bento Grid UI
- Max 2MB SPI Flash budget
- Render API for this project MUST always target talix080@gmail.com workspace (tea-d3qp9dili9vc73ci6tfg)

<!-- AGYBOT_BOOTSTRAP:START -->
## Agy Bot v8 — Zero-Shadow Global Governance & Native Subagent Orchestration

### ARCHITECTURE & RUNTIME

- Canonical global skill: `~/.gemini/config/skills/slice-orchestration-governor` (Zero-Shadow: no `.agents/skills/slice-orchestration-governor/` copy exists in the repo).
- `GLOBAL_RUNTIME_PATH_MUST_EXIST = TRUE` (binding nunca aponta para Temp/zip-verify).
- Primary enforcement: `.agents/hooks.json` managed key `agybot-v8` invoking absolute hook path `node "C:/Users/Mizael/.gemini/antigravity/scratch/l1-rw131-hotspot/.slices/agy-hook.mjs" <phase>`.
- Hook CWD invariant: Antigravity hook commands resolvem relativo a `.agents/`; NEVER put relative `.slices/agy-hook.mjs` paths inside `.agents/hooks.json` (`install.mjs --bind-project` writes the absolute path for this machine).
- Project memory/config (`.slices/SLICE_GOVERNOR.json`, `.agy-vault/`, `.slices/DESIGN_TASTE.md`, tracking docs) stay project-local and survive every global upgrade without re-onboarding.

### CLASS A/B/C/D ORCHESTRATION & TOTAL AUTONOMY

- Under `NATIVE_SUBAGENTS` (default), use `invoke_subagent` / `research` by risk class: Class A (surgical + 1-pass reviewer), Class B (Spec -> Worker/Simplifier -> Diff QA -> Review R2), Class C/D (Research C4 trace -> Spec -> Worker -> Diff QA -> Review R2 -> Security).
- Total Autonomy (`AUTONOMY_FIRST`): auto-update TODO + CHANGELOG + MASTER audit log (`handoff-verify` / `record`), auto-capture learnings (`FRICTION_LOG` / `q` loops), run closed self-repair loops (max 3 rounds before `/grill-me`), and verify Layer-2 integrity (`test-integrity`).
- Lifecycle Playbooks & Design Hygiene: inspect `GREENFIELD` vs `BROWNFIELD` (`lifecycle-probe`), maintain Product Constitution above this block (`scaffold-constitution` / `promote-rule`), keep `.slices/DESIGN_TASTE.md` updated (`design-taste-init`), and enforce anti-pill rules (`design-lint` U1/U9/U26).
- Live Browser Testing (`chrome_devtools` MCP): uses Chrome external remote debugging (`chrome://inspect/#remote-debugging`) or Playwright headless fallback; if live Chrome debugging is inactive during a UI check, guide the human in 1 `/grill-me` step and persist via `agybot browser-config`.
- If `AGY_HOOK_INTAKE_RECEIPT` is already injected for this human turn, do not re-run `intake`. If blocked by `BLOQUEADO_POR_INTAKE`, execute only the hinted `intake --directive` command (never inspect hook source code).

### FALLBACK ONLY IF HOOKS ARE ABSENT

```powershell
node "C:/Users/Mizael/.gemini/antigravity/scratch/l1-rw131-hotspot/.slices/agybot.mjs" intake --text "<COMPLETE_CURRENT_USER_REQUEST>"
```

### SAFETY & HANDOFF INVARIANTS

- Never read `.env*` files, never pass `git commit --no-verify`, never run `git checkout/restore/reset/stash` on uncommitted files, never run `prisma format/db pull` in READ_ONLY batches.
- Reports require per-file test counts (`# tests / # pass / # fail / exit`) and physical changed-file parity.
<!-- AGYBOT_BOOTSTRAP:END -->
