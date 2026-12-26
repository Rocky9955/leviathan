# Leviathan

*Forty thousand people live on her back. She has never landed.*

**[Fly around her in your browser](https://rocky9955.github.io/leviathan/)**

![A colossal whale swimming over a sunset cloud sea with a glowing city on its back](docs/hero.jpg)

An interactive three.js scene of a sky-whale carrying a tiny city through the clouds. Everything is generated in code: no 3D models, no textures, no audio files.

| | |
|---|---|
| ![The city up close, with a train crossing its viaduct](docs/city.jpg) | ![Fireworks over the city under an aurora](docs/night.jpg) |

A 32-second video with sound is in [`video/leviathan.mp4`](video/leviathan.mp4).

## Run it

There is no build step. The page loads three.js from a CDN, so you need a connection and any static file server:

```bash
npx serve .
```

Then open the address it prints.

## Controls

| Action | What it does |
|---|---|
| Drag, scroll | Orbit and zoom. The camera goes back to its own shots after 7 seconds |
| Click the scene, or Space | She sings, and the city answers with fireworks |
| Slider | Dusk to night: stars, aurora, more lit windows |
| H | Hide or show the interface, for recording |

## How it works

The whale bends as she swims, and everything standing on her has to bend with her. `src/shared.js` defines one swim deformation, written twice: in GLSL for the vertex shaders and in JavaScript for objects placed on the CPU. The body, city, viaduct and waterfalls all use it.

| File | Contents |
|---|---|
| `src/shared.js` | Palette, shared uniforms, body profile, swim deformation, noise |
| `src/main.js` | Renderer, bloom and grading, camera shots, input |
| `src/whale.js` | Lofted body, fins, flukes and bioluminescence |
| `src/city.js` | Instanced buildings, lit windows, lighthouse |
| `src/sky.js` | Sky, ringed planet, aurora, cloud sea |
| `src/life.js` | Airships, birds, the calf, song rings |
| `src/audio.js` | Ambient music and whale song, synthesised with Web Audio |
| `src/train.js`, `waterfalls.js`, `jellies.js`, `pod.js`, `fireworks.js` | Optional extras: one that fails to load is skipped |

Resolution drops automatically on devices that can't keep up.

## Credits

Made with [three.js](https://threejs.org) and Claude Opus 5.6, with subagents writing the modules in parallel.
