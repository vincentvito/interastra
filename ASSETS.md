# Public beta asset inventory

Only the files listed by category below are distributed. The [full credits and license texts](public/credits.txt) ship with the game. Individual asset terms continue to apply alongside the MIT source license.

| Files under `public/` | Source and scope |
| --- | --- |
| `insignia.svg` | Original Interastra artwork. The ship and flight deck are modelled in code. |
| `maps/2k_*.jpg`, `maps/clouds.jpg` | [Solar System Scope](https://www.solarsystemscope.com/textures/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Includes resized clouds. |
| `maps/mdis-small.jpg` | Reduced Mercury colour composite. [USGS Astrogeology and NASA MESSENGER MDIS](https://astrogeology.usgs.gov/search/map/mercury_messenger_mdis_global_color_mosaic_665m), [USGS terms](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits) and Solar System Scope detail. Adaptation under CC BY 4.0. |
| `maps/blue/overview.jpg`, `maps/storm.gz` | NASA Earth Observatory [Blue Marble](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/) and two MODIS observations of Hurricane Isabel converted into synthetic weather fields. |
| `maps/moon.jpg`, `maps/voyager.png` | NASA GSFC [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720/) colour map and [Voyager 2 PPS](https://pds-rings.seti.org/voyager/pps/profiles.html) ring data resampled to an opacity texture. See the [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/). |
| `maps/lunar-heights.gz` | [NASA GSFC / LOLA 16 ppd lunar elevation grid](https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/ldem_16_uint.tif) under the [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/). Run `node tools/lunar-heights.mjs path/to/ldem_16_uint.tif` for the compact 8 ppd half-float grid. |
| `maps/hyg41.bin`, `maps/hyg-names.json` | Filtered, packed [HYG v4.1](https://github.com/astronexus/HYG-Database) star data by David Nash / Astronexus. Both adaptations retain [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). |
| `maps/orbits.bin` | Interastra contributors’ compiled table of selected coefficients and quantized corrections from NASA/JPL ephemerides. [NAIF rules](https://naif.jpl.nasa.gov/naif/rules.html). Original kernels and toolkit are excluded. |
| `maps/orbit/*.jpg` | Reduced textures for the homepage. Continents use NASA Blue Marble, cyclone uses the first of the two MODIS-derived storm density channels, and weather is a grayscale reduction of the Solar System Scope cloud map under CC BY 4.0. See the credits above. |
| `views/*.jpg` | Rendered from the beta, using the original Meridian and the ship-relative and seated cameras. CC BY-SA 4.0 for the original contributions. Retain the underlying sky, map, world and source credits. |
| `worlds/*.interastra` | Fifteen worlds. Original data and three authored maps are CC0 1.0. Each manifest contains its own credits. TRAPPIST-1 includes adapted measurements from [Agol et al. (2021)](https://doi.org/10.3847/PSJ/abd022), CC BY 4.0. |
| `portraits/`, `comparisons/`, `flights/` | New renders of the listed world packages with the public simulator. The comparison frames vary one setting. Silent previews use the Meridian cockpit and exterior views. [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) with the HYG and world credits above. |
| `downloads/` | Creator 1.0.0 skill, standalone tools, source, evaluations, examples and checksums. See each archive's notices and the full examples NOTICE.md for individual attribution and exceptions. |

The simulator uses Three.js, Astronomy Engine and Zod under their MIT notices. The audio mix uses Web Audio synthesis. Speech is optional and uses supported local device services. No recorded dialogue, sampled sound library, external voice model, third-party spacecraft, private project history or private flight recording is included.

### Saturn Run

The race uses the existing Solar System Scope Saturn map (CC BY 4.0) and the Voyager 2 opacity data credited above. The stars, ring debris, light, trails, audio and title artwork are original. The ice motion is a simulation. The game uses no photographs of individual ring fragments.

The runtime assets in `src/run/` are reproducible with Node.js 24. Run `node tools/run/meridian.mjs` to simplify the original Meridian hull and bake ambient occlusion into `meridian.bin.gz`. This offline step uses the meshoptimizer simplifier distributed with Three.js. Run `node tools/run/frost.mjs` to rebuild the procedural normal, roughness and fracture map in `frost.png`.
