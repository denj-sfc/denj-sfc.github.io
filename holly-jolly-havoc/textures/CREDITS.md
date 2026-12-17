# Texture credits

The surface textures in this folder (snow, cobble, brick, stone, planks, bark, roof, crate,
walnut, rock, checker, straw) are AI-generated. The colour maps were made with Google's Gemini
image model ("Nano Banana") for this game. The normal and roughness maps were derived from
them with `tools/texmaps.py`, which also evens out baked-in lighting and makes them tile. Where
it was asked to, it scaled the colour and normal strength to match the Poly Haven scans these
replaced, so the game's tints and lighting still look right.

Each texture has a colour map (`name.jpg`), an OpenGL normal map (`name_n.jpg`) and a
roughness map (`name_r.jpg`).

## Regenerating

The original generated images are not kept in the repo. To replace one, save the new image
outside `textures/` and run, from `holly-jolly-havoc/`:

```
python3 tools/texmaps.py path/to/image.png NAME [flags]
```

These flags were used for the current set:

| File | Flags |
|---|---|
| snow | `--match-colour --hp 220 --soften 1.5` |
| crate | `--match-colour --no-tile --keep-repeats` (a single crate face, not a tiling surface) |
| checker (bakery floor) | `--no-tile --keep-repeats --hp 8` (an exact 4×4 grid; keeps colour borders from reading as steps) |
| roof | none (more snow than the old roof, so colour matching would grey it) |
| planks | `--match-colour --keep-repeats` |
| brick | `--match-colour --invert-height` (pale mortar, so dark means raised) |
| straw (hay bales), rock (boulders), walnut (gun stocks), bark, stone, cobble | `--match-colour` |

`--match-colour` and the normal and roughness matching compare against the file being
replaced, so once a texture has been swapped they match its current version.

## Everything else

All other textures in the game are generated in code (`js/textures.js`). Most of them (metal,
gun steel, brass, enamel, grip polymer, wool, felt, fur, candy, ice, pine, gingerbread, marble,
bale ends, sacking, buttercream) have their own normal and roughness maps as well.
