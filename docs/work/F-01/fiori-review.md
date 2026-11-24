# F-01 Fiori review

Work item: F-01 (project skeleton). Branch `feature/20261125_06_project-skeleton`, commit 13b704c.
Scope: `git diff main -- app` contains four new files only:

- `app/workspace/ui5.yaml`
- `app/workspace/ui5lint.config.mjs`
- `app/governance/ui5.yaml`
- `app/admin/ui5.yaml`

No `webapp/`, no `manifest.json`, no view, fragment, controller, annotation or text file exists. By plan decision 1 and spec open question 3 this is intended until F-06 (workspace), F-02/INT-15 (governance) and INT-10 (admin). No screen exists, so FD-01 to FD-18 and the screen rules FE-11 to FE-23 have nothing to judge.

## Lint results

| Command | Result |
|---|---|
| `npm run lint:fiori` | `check-fiori: 0 error(s), 0 warning(s)`, exit 0 |
| `npm run lint:ui5` | `run-ui5lint: no app with a webapp folder found, nothing to check`, exit 0 |
| `npm run lint:i18n` | `check-i18n: 0 error(s), 0 warning(s)`, exit 0 |
| `npm run lint:files` (FILE-10, FILE-11) | `check-files: 0 error(s), 0 warning(s)`, exit 0 |

## Rule table

| Rule | Verdict | Evidence |
|---|---|---|
| UI-03 app ID `<appIdPrefix>.<app folder>` | met | `app/workspace/ui5.yaml:3`, `app/governance/ui5.yaml:3`, `app/admin/ui5.yaml:3` use `vn.fsoft.sap.ai.closeworkspace.<folder>`; prefix matches `tools/lint/standards.config.mjs:11`. Applies to `ui5.yaml` metadata name now, to `sap.app.id` once a manifest exists. |
| FILE-10 app folder one lower-case word, registered | met | Folders `workspace`, `governance`, `admin`; registered at `tools/lint/standards.config.mjs:121-123`; `lint:files` clean. |
| FILE-11 `ui5.yaml` in every app folder | met | `app/*/ui5.yaml:1-4` (`specVersion: '4.0'`, `type: application`). |
| FILE-11 freestyle app has `ui5lint.config.mjs` | met | `app/workspace/ui5lint.config.mjs:1-8`, byte-identical to `tools/lint/templates/ui5lint.config.mjs` (`diff` empty). No rule switched off. |
| FILE-11 freestyle app has `tsconfig.json` | deferred by approved plan decision | Absent by plan decision 1 (`docs/work/F-01/plan.md:103`, spec AC-9 amended); the kit checks FILE-11 for this file only once `webapp/` exists. Must be added in F-06. |
| FE-01 UI5 version pinned in `ui5.yaml` and `minUI5Version` | not applicable yet | `ui5.yaml` has no `framework` section; no manifest. Pin is due when the first `webapp/` is created (F-06, INT-15, INT-10). Not blocking for F-01 because nothing is served or built. |
| FE-02 to FE-10 (libraries, no custom controls/CSS, theme, structure, TypeScript, launchpad, density, CSP) | not applicable | No app source, descriptor or view exists. |
| UI-01, UI-02, UI-04 to UI-08 | not applicable | No controls, handlers, navigation, manifest or controllers. |
| FD-01 to FD-18, 9.2 status vocabulary, 9.3 AI content | not applicable | No screen (spec F-01, out of scope). |
| FE-11 to FE-23 (layout, actions, status, messages, AI, formatting, texts, accessibility, responsiveness, floorplans) | not applicable | No views, fragments, controllers, annotations or i18n files. |
| `docs/fiori-deviations.md`: every row has an approver | met | Table is empty (expected state). |

## Blocking findings

None.

## Non-blocking notes

1. `app/workspace/ui5lint.config.mjs:2` says "Copy this file into each app folder". FILE-11 requires it for the freestyle app only, so its absence in `app/governance` and `app/admin` is correct; the comment is the kit template text and must stay unchanged.
2. FE-01 version pinning and the `tsconfig.json` of FILE-11 are open obligations for the work item that creates the first `webapp/` (F-06 for workspace). Recommend listing both in that item's plan.

## Manual walkthrough list

None for F-01: there is no screen, so no theme (four Horizon variants), size (four widths), keyboard or screen-reader check is possible. These start with the first work item that renders a page.
