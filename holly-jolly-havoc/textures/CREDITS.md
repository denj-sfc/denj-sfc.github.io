# Texture credits

The photo-scanned surface textures in this folder come from [Poly Haven](https://polyhaven.com)
and are released under **CC0** (public domain). They were resized and recompressed; `roof` and
`crate` were composited, `checker` was recoloured and `straw` was colour-graded for the game.

| File | Source | Author(s) |
|---|---|---|
| snow | [snow_02](https://polyhaven.com/a/snow_02) | Rob Tuytel |
| cobble | [cobblestone_floor_08](https://polyhaven.com/a/cobblestone_floor_08) | Rob Tuytel |
| brick | [red_brick_03](https://polyhaven.com/a/red_brick_03) | Rob Tuytel |
| stone | [rustic_stone_wall_02](https://polyhaven.com/a/rustic_stone_wall_02) | Amal Kumar |
| planks | [planks_brown_10](https://polyhaven.com/a/planks_brown_10) | Rob Tuytel |
| bark | [pine_bark](https://polyhaven.com/a/pine_bark) | Dimitrios Savva |
| roof | [clay_roof_tiles](https://polyhaven.com/a/clay_roof_tiles), with snow added | Amal Kumar |
| crate | built from [weathered_planks](https://polyhaven.com/a/weathered_planks) | Dario Barresi, Dimitrios Savva |
| walnut (gun stocks) | [dark_wood](https://polyhaven.com/a/dark_wood) | Dimitrios Savva, Dario Barresi, Rico Cilliers |
| rock (boulders) | [rock_boulder_dry](https://polyhaven.com/a/rock_boulder_dry) | Dimitrios Savva, Rico Cilliers |
| checker (bakery floor) | [floor_tiles_06](https://polyhaven.com/a/floor_tiles_06), recoloured red and cream | Rob Tuytel |
| straw (hay bales) | [thatch_roof_angled](https://polyhaven.com/a/thatch_roof_angled), graded golden | Rob Tuytel, Dimitrios Savva |

Each texture has a colour map (`name.jpg`), an OpenGL normal map (`name_n.jpg`) and a
roughness map (`name_r.jpg`). All other textures in the game are generated in code
(`js/textures.js`), most of them (metal, gun steel, brass, enamel, grip polymer, wool,
felt, fur, candy, ice, pine, gingerbread, marble, bale ends, sacking, buttercream) with their own normal and
roughness maps as well.
