# Audio layer

Self-contained theme sounds: synthesized (no files, nothing copyrighted), per-theme packs, and a separate
switch and volume for each moment (XP, rewards, lecture complete, milestones, clicks).

- Public API: [index.ts](index.ts). Settings UI: [sound-settings.tsx](sound-settings.tsx). Import nothing else from outside.
- Design, file map, cue table and recipes: [docs/13-lld-audio.md](../../docs/13-lld-audio.md).
- Tests: `node --test tests/unit/audio.test.js`.
