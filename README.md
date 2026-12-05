# Beastiary

**Live demo:** https://nikolai-paquin.github.io/Beastiary/ (needs a browser with WebGPU: Chrome, Edge, or Safari 26).

A WebGPU studio for the animals of a game world. A creature's shape comes from a model file (a GLB made in Tripo); Beastiary stands it the right way up, sizes it, gives it a spine and a swim, and lets it keep its painted texture or wear a Natural Textures material.

```bash
npm install
npm run dev      # http://localhost:5251
```

Add a beast: put `model.glb` and a `recipe.json` of kind `model` in `beasts/model/<id>/`, and list the file in `PROVENANCE.json`. See `CLAUDE.md` for the layout and the rules.

## Publishing the live demo

`npm run publish:demo` builds the studio as a static site into `docs/`; commit that and push `main`, and GitHub Pages serves it. It is built on this machine, not by a GitHub workflow, because the studio reads Natural Textures' WebGPU source from its own folder beside this one. In the repository's Settings, Pages, the source is "Deploy from a branch", branch `main`, folder `/docs`.

In the live demo the Save button is off (it writes recipe files through the dev server); everything else works, and Export GLB downloads to the visitor's machine.
