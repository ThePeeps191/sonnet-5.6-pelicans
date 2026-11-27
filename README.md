# The Long Glide

**▶ Live demo: <https://thepeeps191.github.io/sonnet-5.6-pelicans/>**

A pelican riding a pelican, built with Three.js r187. A large American white pelican
glides low over the sea. On its back, in a saddle, rides a brown pelican wearing a
flying cap, brass goggles and a silk scarf.

Everything is generated in code at load time. There are **no models, images, HDRIs or
audio files** in the project. The only outside dependency is Three.js and its addons,
loaded from jsDelivr.

## How it was made

Built on 27 November 2026 by **Claude Sonnet 5.5** (`claude-sonnet-5-5`) in Claude Code,
at `xhigh` effort.

### The prompt

> Using Three.js, build a beautiful scene of a pelican riding a pelican.
>
> The one firm rule: everything has to be made in code. Build every model from geometry, write every texture procedurally (canvas, shaders or noise) and generate the environment too. Don't load any external models, images or HDRIs. You can split it across as many files as you like, and pulling in Three.js and its addons from a CDN or npm is fine. As beautiful and amazing as you can. Work entirely within the current folder

That was the only message typed during the build. The session log also records one
interrupt about 22 minutes in. Work resumed a second later with no new instructions.

### Time and tokens

**Time:** 59 minutes of wall-clock time, from sending the prompt to the finished, tested
scene.

| Tokens | Claude Sonnet 5.5 (builder) | Claude Fable 5.2 (reviewer) |
| --- | ---: | ---: |
| Input, not cached | 176 | 762,455 |
| Cache writes | 984,115 | 0 |
| Cache reads | 32,959,330 | 0 |
| Output, including thinking | 404,027 | 14,227 |
| **Total** | **34,347,648** | **776,682** |

**Combined: 35,124,330 tokens.** About 94% of these are cache reads, because each step
re-reads the conversation so far from the cache. Without cache reads, the total is
2,165,000 tokens.

**The reviewer:** Sonnet 5.5 didn't work entirely alone. It consulted Claude Fable 5.2, a
stronger reviewer model, three times: once about the plan and twice near the end. The
reviewer gave written feedback only and edited no files, but it did shape the result. For
example, it flagged blocky water and stair-stepped wing feathers, which were then reworked.

**Output:** 6,439 lines of code, made up of 25 JavaScript modules, `index.html` and a
small server.

<sub>Figures come from Claude Code's session logs, counting each response once. The log
didn't capture the interrupted response's output count, so that comes from Claude Code's
saved cost record. A fourth review request never returned and has no recorded usage. The
table also leaves out Claude Code's small background use of Claude Haiku 5.5 (about 1,300
tokens in that cost record, which stops at the interrupt). Later work (publishing the
project and writing this section) isn't counted.</sub>

## Run it

```bash
npm start          # or: node serve.mjs   (no install needed)
```

Then open the printed URL (usually <http://localhost:5173>). You need a local server
because browsers block ES modules on `file://`. You also need a network connection the
first time, to fetch Three.js from the CDN, and a browser with WebGL 2.

## Controls

| Input | Action |
| --- | --- |
| Drag / scroll | Orbit and zoom |
| `1`–`8` | Hero, Rider, Profile, Wave-top, Chase, Head-on, Wide, Aloft |
| `T` | Automatic camera tour on/off (on at start) |
| `N` | Cycle Golden Hour → Rose Dawn → Azure Noon → Moonlight |
| `W`, or click the rider | The rider waves and squawks |
| `F` | Fish leap |
| `Space` | Pause |
| `H` | Hide the interface |

Open with `?preset=moon` or `?shot=rider` to start on a particular view
(presets: `golden`, `dawn`, `noon`, `moon`). `?ui=0` hides the interface.

## What's in the scene

- **The birds.** One parametric pelican builder is used twice. The body, neck and head
  are a lofted surface on a bone chain, covered in about 5,400 individually placed feather
  cards. The wings are skinned, with separate primaries that bend and splay. The bills
  have a hooked tip, a pleated pouch that jiggles and glows when back-lit, an opening
  lower jaw and blinking eyes.
- **The flight.** The mount alternates wingbeats with long glides. Now and then it drops
  low and drags a wingtip through the water, throwing spray and leaving a foam wake. The
  rider bounces in the saddle, turns to look at you or at passing fish, and waves.
- **The tack.** A woven blanket with swaying tassels, a stitched saddle, stirrups, rope
  reins that follow both birds, a bedroll, a satchel with a fish in it and a swinging
  lantern. The scarf is a cloth simulation.
- **The sky.** Volumetric clouds are ray-marched once per time of day into an HDR cubemap.
  That single bake provides the backdrop, the sea reflections, the distance haze and the
  image-based lighting.
- **The sea and horizon.** Gerstner swell, wind ripples, sun glitter, planar reflections
  and foam, plus sea stacks, a lighthouse, a tall ship, a distant squadron of pelicans,
  leaping fish and, at night, stars, a moon and an aurora.

## Layout

```
index.html            page, import map, interface
serve.mjs             tiny static server
src/main.js           boot, lighting, loop
src/presets.js        the four times of day
src/pelican/          bird builder: body, bill and eyes, wings, legs, plumage
src/rider/            flying cap, goggles, scarf simulation, tack
src/anim/rig.js       flight and rider performance
src/env/              sky, ocean, landscape, wildlife, spray, haze
src/camera/           shots, tour, orbit
src/post/             bloom, sun shafts, tone mapping, grade
src/util/             geometry builders, noise, every painted texture
```

The renderer lowers its resolution automatically if the frame rate drops.
