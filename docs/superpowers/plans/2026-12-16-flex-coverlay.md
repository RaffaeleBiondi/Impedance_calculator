# Flex coverlay, conductor loss, visual UI, PCBWay 4L study — plan

Branch: `feat/flex-coverlay` (pushes allowed; merge to `main` only with the owner's OK — `main` deploys to Vercel).
Spec: the owner's decisions in the session of 2026-12-16 (no separate spec file):
- Coverlay (PI/PET film + adhesive) outside the outer copper; adhesive/gum flag "embeds" (nominal thickness, signal copper sinks in).
- Conductor loss: DC resistance + skin effect.
- Visual UI refactor (reference: https://impedancecalculator.com/it/calculators/stripline/), using the `ui-ux-pro-max` skill.
- Hatched GND: NOT modelled; give rigorous bounds (plane solid = Z min, plane voided under the trace = Z max).
- Signals: RF and LO differential 100 Ω, other signals SE 50 Ω, 0.6–3 GHz.

Already done (commits 6a5f3fe, 704305b, e3d6aad): coverlay + embeds model, reducer `addCoverlay`, minimal editor controls,
V17a/V17b validation, draft `src/solver/conductor.ts` (not wired).

## Global Constraints
- Repo conventions: TypeScript strict, React 18, Vite, vitest. `npm test` must stay green; `VALIDATION=1 npx vitest run validation` must stay green.
- Existing validation rows V0–V17 must not change their numbers or status.
- No third-party network requests from the page (fonts self-hosted, no CDNs, no analytics). Everything runs in the browser.
- EE numbers must be verifiable: every new reference value cites its source; approximate references record their deviation instead of hiding it.
- Copper resistivity 1.7241e-8 Ω·m (annealed copper, IACS 100 % at 20 °C). μ0 = 1.25663706212e-6 H/m.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Task 1: Wire conductor loss into the engine and validate it (V18)

Files: `src/solver/conductor.ts` (draft exists — review, fix, keep the public names), `src/solver/engine.ts`,
`src/solver/synthesis.ts`, `tests/solver/conductor.test.ts` (new),
`tests/helpers/validation.ts`, `tests/solver/references.validation.test.ts`, `scripts/fd-reference/cases.py`.
Do NOT change any other UI file (a parallel task is rewriting the UI).

1. `AnalyzeRequest` gets `conductor?: boolean`. When `conductor === true` and `freqGHz > 0`, `analyze()` adds
   `cond?: ConductorLoss` to both result kinds: SE uses mode `'se'` and z = Z0; a pair uses mode `'odd'` and z = Zodd.
   `lossDbPerM` stays the dielectric loss (unchanged). Conductor-loss failures must not fail the analysis (omit `cond`, add nothing).
2. Synthesis must not pay for it: `zOf` in `synthesis.ts` evaluates with `conductor: false`; `finish()` keeps the caller's flag.
3. (Moved to Task 4: the calculator request sets `conductor: true`; Sweep and WidthTable keep it off.)
4. Method (keep): R_ac = ω·ΔL, ΔL = change of L = 1/(c²·C_air) when every metal wall recedes by δ/2 (Wheeler's incremental
   inductance rule); R = √(Rdc² + Rac²); when δ ≥ T/2 use Rdc only (method 'dc'). α = R/(2Z) Np/m → dB.
   Check `recede()` carefully: trace faces, pair inner edges (S + 2d), coplanar GND edges (G + 2d), both reference planes,
   bare outer traces (cover side is air), covered/inner traces (cover[0] grows), empty slab lists.
5. Unit tests: skin depth of copper at 1 GHz = 2.0898 µm (±0.001 µm); `rdcPerM(0.1, 0.1, 0.035)` = 4.926 Ω/m (±0.001);
   R_ac ∝ √f (ratio R_ac(4 GHz)/R_ac(1 GHz) within 2 ± 0.02 on a 35 µm stripline); diff odd mode returns per-trace values;
   method 'dc' when δ ≥ T/2; engine returns `cond` only when requested; synthesis results unchanged with the flag on.
6. Validation (add to CHECKS, the validation test file and the status table):
   - **V18a** stripline conductor loss vs Pozar's closed form (Microwave Engineering, stripline section; derived from Wheeler's
     incremental inductance rule; no accuracy stated → status 'deviation-recorded' unless within ±5 %, then 'pass').
     Formula (Np/m, lengths in m, Rs = √(π f μ0 ρ)):
     α_c = 2.7e-3·Rs·εr·Z0/(30π(b−t))·A for √εr·Z0 < 120, A = 1 + 2W/(b−t) + (1/π)·((b+t)/(b−t))·ln((2b−t)/t);
     α_c = 0.16·Rs/(Z0·b)·B for √εr·Z0 > 120, B = 1 + b/(0.5W + 0.7t)·(0.5 + 0.414·t/W + (1/(2π))·ln(4πW/t)).
     The controller wrote this from memory: if you can confirm it from a reachable source, cite it; if not, say so in the row note.
     Cases: homogeneous εr 4, b = 0.4 mm total plane spacing, T = 0.035, W = 0.1 / 0.2 / 0.4, f = 1 GHz.
   - **V18b** the recession path against an independent FD (pass/fail gate, ≤ 1 % on ΔL): extend `cases.py` with a thick-strip
     stripline case (rectangular Dirichlet conductor) that prints C_air for a geometry and for the same geometry with all walls
     receded by Δ; use Δ = 0.005 mm (resolvable on grids d = 0.0025 / 0.00125 mm), stripline b = 0.2, T = 0.03, W = 0.1, plus one
     bare microstrip case (H 0.1, T 0.03, W 0.2). A Python venv with numpy/scipy exists at
     `/private/tmp/claude-501/s/447434939207/scratchpad/fdvenv/bin/python`. Pin the FD numbers in `FD` like the existing entries
     (raw values, fit, box) and compare the solver's ΔL (from `recede` + Richardson air capacitance) to them.
7. Regenerate `docs/validation.md` and `src/validation.json` with `npx tsx scripts/validation-report.ts` (it refuses to write on failure).

## Task 2: Visual UI refactor (parallel, own worktree)

Goal: the page should feel like a visual calculator rather than a form: illustrated topology picker, big cross-section, inputs next
to the drawing, results as clear cards and a chart, less text, tidy layout. Reference for the feel:
https://impedancecalculator.com/it/calculators/stripline/. Use the `ui-ux-pro-max` skill (and `frontend-design` if useful).
Constraints: keep every existing feature and the state/solver interfaces; keep tests green (update UI tests only where markup
changes, keeping what they assert); keep light/dark themes, keyboard access, the 390 px and 1280 px layouts; no third-party
requests. Include the flex additions: "+ Top coverlay / + Bottom coverlay", the per-dielectric "Embeds Cu" flag, and a drawing
that shows coverlay layers. Do not touch `src/solver/**`, `src/model/**`, `src/io/**`, `src/state/**` (except purely additive
UI-state if unavoidable). Do not render conductor loss yet (Task 4 wires it after the merge).

## Task 3: PCBWay 4L FPC study (after Task 1)

Script outside the app, using the repo's engine on this branch: all 12 PCBWay 4-layer FPC stackups
(https://www.pcbway.com/pcb_prototype/Stack_up_for_FPC.html), layer roles L1 GND plane, L2 signal (RF), L3 GND plane, L4 signal.
Configurations: (a) L2 between L1 and L3; (b) L4 covered microstrip over L3; (c) L2 over L1 with L3 and L4 voided under the trace
(upper bound for a hatched L3; (a) is the lower bound). Targets: SE 50 Ω (find W) and diff 100 Ω (find W with gap 0.1 mm).
Each with embeds on (pressed) and off (nominal). Report W (mm, mil), flag W or gap < 60 µm (0.060 mm, the project's minimum; PCBWay lists 2 mil = 50.8 µm on its flex capabilities page and 3 mil = 76.2 µm as the smallest option on its FPC order form),
Rdc (Ω/m and over 370 mm), conductor loss at 0.6 and 3 GHz, dielectric loss with an assumed tanδ 0.01, total over 370 mm.
Stackup JSONs go in `examples/stackups/` (importable with "Import JSON").

Verification (part of the task, results in the report):
1. Independent FD spot checks (scripts/fd-reference, venv above): at least one case each for (a), (b), (c), with T as in the stackup
   (thick rectangular strip) or T 0 in both solver and FD if a thick strip is not resolvable; acceptance ≤ 0.5 %.
2. Closed-form sanity column: IPC-2141A / Wadell asymmetric stripline for (a), microstrip/embedded microstrip for (b), (c);
   deviation recorded, flag any case beyond 10 % for investigation.
3. Mesh convergence per result: |rich(q=1) vs rich(q=2)| reported; flag > 0.3 %.
4. Automated consistency assertions (script fails if violated): W(c) > W(a) for the same target; pressed W < nominal W
   for (a); W grows with dielectric thickness across stackups sharing a structure; Rdc equals ρ/(W·T) by hand.
5. Sensitivity for the recommended case: ΔZ for Dk ± 0.2 on every dielectric and for every dielectric thickness ± 10 %.

## Task 4: Show conductor loss in the new UI (after Tasks 1 and 2 are merged on the branch)
`buildRequest` in `Calculator.tsx` sets `conductor: true` (Sweep and WidthTable keep it off).
Results: conductor loss dB/m, R(f) and Rdc Ω/m, total loss (dielectric + conductor), and over length L1 when set; method/notes.
