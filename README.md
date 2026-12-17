# Traceboard

Traceboard opens a public GitHub project or a selected local folder as an interactive dependency map. Imported code is treated as text. This build does not install or execute dependencies from imported projects.

![Traceboard mapping its own frontend, server and tests](docs/traceboard.png)

**Current status** — The local explorer, patch preview, trace comparison and handoff replay work without AWS. Hosted deployment and live Bedrock integration are awaiting account access.

## Local setup

Use Node 22 and npm. Run from the project root.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd start
```

Open http://127.0.0.1:4140. The starting board reads Traceboard's own src, server, tests and selected project files. The 12-character digest represents the selected file contents. GitHub imports also show the archive commit when provided.

## Try a real investigation

1. Open a public URL such as https://github.com/pallets/click/pull/3929. Use the base and head controls to inspect each revision. The suggested files use lexical matches against the ticket title.
2. Expand a folder or use Explorer to find a file, symbol or line. Click a diagram edge to open its import. For a grouped edge this opens one representative source location. Dashed edges indicate heuristic matching. Static dependencies cannot prove runtime behavior.
3. Select Nearby files to see direct connections. Pan, zoom or use the pencil. SVG export contains diagram labels, paths and ink. Treat it as project information.
4. Edit copy creates a local proposal. Review and export a unified diff or discard it. No upstream repository changes are made.
5. Select a line, open Handoff and add a note. Play jumps through saved locations. Export and reimport JSON against the same snapshot. Local notes persist in browser storage. Hosted mode keeps chapters in memory pending explicit export. Ink is per view and is not included in the handoff JSON.

## Scope

- Public GitHub repository, tree, commit, issue and pull request links. The anonymous GitHub rate limit applies. PR refs are resolved on each import.
- Up to 25 MB compressed, 8 MB of selected text, 1,500 selected files and 180,000 bytes per file. Hidden paths, common build outputs and some sensitive filenames are skipped. This filter cannot identify all secrets. Inspect your selected folder before importing.
- JavaScript and TypeScript use a syntax tree. Python, C/C++ includes and some other languages use patterns. Unsupported relationships remain absent. No runtime confirmation is implied.
- Large maps show up to 32 top-level groups, 24 files per folder view, 65 edges per view and 8 files per focused view. Explorer remains available for omitted files. Re-indexing rebuilds the whole selected snapshot.
- Bedrock is off by default. Local opt-in requires authorized AWS SDK credentials on the server and TRACEBOARD_BEDROCK=1 at startup. The MCP sign-in is separate. Voice sends microphone audio and selected source, sketch analysis sends a rendering of ink and labels, and text sends reviewed excerpts and a question. Model calls incur charges. Live inference has not been verified.
- The approved isolated runner, autonomous Strands tool orchestration and shared hosted replay are unfinished. Trace imports are external evidence only.

## Trace JSON v1

Use the selected content digest for revision. Set the other manifest fields to the real producer settings. The following is a format example only.

```json
{
  "version": 1, "type": "trace", "revision": "<digest>",
  "origin": "external harness", "runId": "run-1", "scenario": "query",
  "patchHash": "none", "harnessHash": "h1", "imageDigest": "i1",
  "fixtureDigest": "f1", "adapter": "external-v1", "limits": "10s", "seed": "42",
  "events": [{"eventId":"e1","worker":"main","sequence":1,"kind":"write","request":"A","symbol":"render","id":"src/main.js","line":5,"summary":"Result displayed"}]
}
```

Import one or two trace files in Handoff. Compare only compatible runs. Missing anchors and sequence gaps remain visible. No external result is awarded a verified pass.

See [deployment notes](infra/README.md) for the private stack and outstanding checks.
