# Inuratoon 3D

A browser-based 3D territory game I am developing as a personal project. It expands my earlier 2D concept into a simulation where movement, water management, rival behavior, and line of sight affect one another.

**Repository:** https://github.com/KG-NINJA/inuratoon-3d  
**Stack:** TypeScript, Three.js, Vite, and Web Audio.

## What is playable

In a three-minute match, the player controls a dog and marks territory while managing a limited supply of water. Fountains refill it, and rival dogs can overwrite claimed territory. The player wins with at least 40% of the map when time expires.

The key rule is that a rival can freeze the player only if it is **strictly higher-ranked** and has an unobstructed view. A hedge can break line of sight. If two qualifying rivals can see the player, losing one sightline is not enough: control returns once the last one breaks. The match timer and rivals keep running while the player is frozen.

## My role and use of AI

I own the project and defined the gameplay, including the rank and line-of-sight rule. I directed AI-assisted development with Devin in a cloud environment. The AI assistant helped write the implementation and run tests. I set the expected behavior and use it to judge whether a proposed change is correct rather than accepting a plausible explanation or a successful build as sufficient evidence.

## Run locally

Open the bundled [index.html](index.html) in a desktop browser with WebGL support, or run these commands in a Linux shell. The build script uses shell utilities.

```sh
git clone https://github.com/KG-NINJA/inuratoon-3d.git
cd inuratoon-3d
npm ci
npm run dev
```

Move with WASD or the arrow keys. Hold Space to perform the contextual action shown in the game, such as marking or drinking. For a type-checked, self-contained HTML build, run `npm run build`. This refreshes the repository-root and `docs/` HTML files as well as generating the files in `dist/`.

## Code map

| File | Responsibility |
| --- | --- |
| [src/main.ts](src/main.ts) | Browser input, HUD updates, game loop, and scripted input hook for verification |
| [src/game/engine.ts](src/game/engine.ts) | Match timing, player and rival simulation, water management, and win logic |
| [src/game/vision.ts](src/game/vision.ts) | Rank and field-of-view checks, hedge occlusion, and collision helpers |
| [src/game/renderer.ts](src/game/renderer.ts) | Three.js scene and rendering |
| [src/game/audio.ts](src/game/audio.ts) | Procedurally generated game audio |

## Verification so far

Previous AI-assisted browser checks covered water refill and depletion, territory overwrite, freeze and recovery, and the end-of-match result. A seeded scripted run finished above the 40% target. That verifies one scripted route, not that the game is balanced for human players. Physical iPhone touch testing and a full human playthrough to the win threshold remain unverified. These checks are not presented as a published CI suite.

## Next engineering milestone: reproducible matches

1. **Make match replays repeatable.** Route simulation randomness through a seeded source and record inputs by simulation tick. Add fixtures proving that the same seed and inputs produce the same final territory and result, and that replay logic is independent of render frame rate.
2. **Turn the vision rule into regression tests.** Cover equal- and lower-ranked rivals, hedge occlusion, two overlapping qualifying sightlines, and recovery when the final sightline breaks. Assert that the timer still advances while movement is blocked.
3. **Validate browser and device input.** Test focus loss and canceled touches for stuck controls, then run a manual playthrough on an iPhone and document the device and browser.

## How I would compare AI-generated changes

I would give both proposals the same starting commit, requirements, and replay fixtures. For example, a freeze implementation that clears the flag when *any* rival looks away fails the overlap test even if it looks correct in a one-rival demo. I would reject it on correctness, then compare passing proposals on maintainability, regression risk, and measured cost in the simulation loop. I would record the chosen patch, the checks run, and why I preferred it.
