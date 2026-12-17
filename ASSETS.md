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
| `maps/bennu/` | [NASA's Scientific Visualization Studio](https://svs.gsfc.nasa.gov/5069/). Data provided by NASA/University of Arizona/CSA/York University/MDA. OLA v20 relief and two OCAMS mosaics adapted for an informational simulation. Retain credit and see the [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/). No endorsement is implied. Individual third-party rights remain with their owners. |
| `maps/orbits.bin` | Interastra contributors’ compiled table of selected coefficients and quantized corrections from NASA/JPL ephemerides. [NAIF rules](https://naif.jpl.nasa.gov/naif/rules.html). Original kernels and toolkit are excluded. |
| `maps/orbit/*.jpg` | Continents use NASA Blue Marble, cyclone uses the first MODIS-derived storm density channel, and weather uses Solar System Scope clouds under CC BY 4.0. City lights use the [2016 Black Marble composite](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/) from NASA Earth Observatory and the Black Marble team, Suomi NPP VIIRS. Tile C1 was cropped to 0–32° E, 31–55° N and resampled. [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) apply. |
| `views/*.jpg`, `views/sunrise.mp4` | Simulator and homepage renders, including a silent sunrise loop rendered with the homepage Earth shader. [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) for the original contributions. Retain the underlying sky, map, world and source credits. |
| `worlds/*.interastra` | Fifteen worlds. Original data and three authored maps are CC0 1.0. Each manifest contains its own credits. TRAPPIST-1 includes adapted measurements from [Agol et al. (2021)](https://doi.org/10.3847/PSJ/abd022), CC BY 4.0. |
| `portraits/`, `comparisons/`, `flights/` | New renders of the listed world packages with the public simulator. The comparison frames vary one setting. Silent previews use the Meridian cockpit and exterior views. [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) with the HYG and world credits above. |
| `downloads/` | Creator 1.0.0 skill, standalone tools, source, evaluations, examples and checksums. See each archive's notices and the full examples NOTICE.md for individual attribution and exceptions. |

The simulator uses Three.js, Astronomy Engine and Zod under their MIT notices. The audio mix uses Web Audio synthesis. Speech is optional and uses supported local device services. No recorded dialogue, sampled sound library, external voice model, third-party spacecraft, private project history or private flight recording is included.

### Bennu survey and ephemeris

The full flight mesh keeps all 3,366,134 triangles of the OSIRIS-REx Laser Altimeter v20 Poisson reconstruction. Coordinates use centimetre increments in the original body frame, converted to game axes without recentering or stretching. The lighter flight mesh and chart use meshoptimizer. Automatic mode selects the lighter mesh for touch and when the frame budget drops. The real axes span roughly 567 × 545 × 499 m. The 244.65 m volume-equivalent radius is the datum for the altimeter. The collision envelope encloses even the tallest boulder and allows for the hull. Orbital assistance uses central gravity, without perturbations from local mass variations.

The OCAMS albedo map supplies equatorial reflectance. A blended panchromatic map fills polar coverage gaps and retains some illumination from the observation. The global 8K atlas is supplemented by up to four nearby patches from a 24,576 × 12,288 mosaic. The shader uses the instantaneous direction to the Sun and a depth map of the relief. Smaller features than the survey can resolve are photographic detail.

`src/universe/bennuVectors.json` contains geometric, Sun-centred [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) vectors every two TDB days from 1 January 2020 through 31 December 2040, rotated from ECLIPJ2000. A four-sample Hermite interpolant supplies position and velocity. The nearest endpoint ellipse supplies estimates outside the table. The [OSIRIS-REx v17 kernel](https://naif.jpl.nasa.gov/pub/naif/pds/pds4/orex/orex_spice/spice_kernels/pck/bennu_v17.tpc) supplies the rotation and reference radii, [SBDB](https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=101955) supplies GM and [Table 1 of the reconnaissance paper](https://ntrs.nasa.gov/citations/20210025301) supplies the two pass coordinates. [NAIF rules](https://naif.jpl.nasa.gov/naif/rules.html) apply. The game distributes the derived data only.

The game ships with the derived assets. To regenerate them, run the following from this directory with Node 24, curl, Python 3, NumPy and Pillow. [The download manifest](tools/bennu/sources.json) lists the requests. Raw measurements stay in `../artifacts/bennu/source/` and existing files are reused. Keep that directory for repeatable results since JPL may revise the solution.

```sh
npm ci
node tools/bennu/fetch.mjs
node tools/bennu/build.mjs
python3 tools/bennu/atlas.py
node --test tests/bennu.test.mjs
```

### Saturn Run

The race uses the existing Solar System Scope Saturn map (CC BY 4.0) and the Voyager 2 opacity data credited above. The stars, ring debris, light, trails, audio and title artwork are original. The ice motion is a simulation. The game uses no photographs of individual ring fragments.

The runtime assets in `src/run/` are reproducible with Node.js 24. Run `node tools/run/meridian.mjs` to simplify the original Meridian hull and bake ambient occlusion into `meridian.bin.gz`. This offline step uses the meshoptimizer simplifier distributed with Three.js. Run `node tools/run/frost.mjs` to rebuild the procedural normal, roughness and fracture map in `frost.png`.
