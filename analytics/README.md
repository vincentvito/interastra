# Interastra Analytics

Only the official HTTPS origin enables optional measurement. Local development, exported worlds and the separate desktop edition run without it. Visitors can disable analytics at [/privacy/](https://interastra.online/privacy/). The opt-out is one browser preference, independent of saves. Global Privacy Control, Do Not Track or unavailable local storage disable both measurement scripts on page load.

## What the reports mean

- [Cloudflare Web Analytics](https://dash.cloudflare.com/?to=/:account/web-analytics) reports visits, referrers and page performance. Its manual script runs only on public pages without query strings. The site token is public and grants no access to reports. Automatic beacon injection stays off. Keep the existing HTML cache directives and the two explicit CSP origins.
- The gameplay report uses first-party events. Page views include repeat loads. Source names are broad categories. The root now opens in orbit. The old homepage Play event remains readable, but its rate is no longer a headline. Download metrics count clicks. They do not confirm a completed transfer.
- A launch is a page that drew a frame after boarding or resuming. A cockpit entry is the first rendered seated view on that page. A completed flight is an observed autopilot transition to the selected orbit. The report also counts launches that reached at least one destination. An arrival that took place while the game was closed is excluded. Other systems have one collective destination label. The main flight and isolated previews are distinct launch types.
- Time to first frame uses the page performance clock. Average playtime divides reported visible milliseconds by launches. Frame rate divides drawn frames by visible seconds. Each visible interval flushes every minute, on hide or interruption. A closed browser, network failure or blocker may drop measurements. Launches crossing a reporting boundary can affect averages.
- The dashboard uses UTC calendar days. Counts can be sampled, delayed or affected by bots. No individual funnel, unique-person count or cross-session history is inferred. The Worker accepts only bounded, predefined categories. The gameplay dataset excludes IP addresses, raw user agents, exact URLs, form contents, save data and player IDs. Cloudflare processes IP addresses for network service and short-lived rate limiting. [Analytics Engine retention](https://developers.cloudflare.com/analytics/analytics-engine/limits/) is three months.

## Startup and flight progress

The private dashboard filters every section by device. Today is partial and Yesterday uses a complete UTC calendar day. New statistics appear as upgraded clients report. Earlier rows retain their meaning. A blank historical breakdown does not imply zero activity.

- On the main flight page, `step` records each milestone once. A fresh launch means boarding without a restored save. Reloads can produce more launches. A restored flight does not identify a returning person. A resumed trip can reach a destination without opening the map again. These are aggregate counts, not ordered paths or retention measurements.
- `firstTarget` records the first explicit selection or engagement. Simply opening the map with the default suggestion does not count. `cancel` counts a takeover, replan or reset while a trip is active. `wormhole` counts ready openings and committed crossings separately.
- `exit` is a best-effort pagehide report for a main page left during loading or before a visible launch. Hidden tabs and pages stored for back/forward restoration are excluded. An explicit startup failure suppresses that exit. Browsers can discard a page without sending an event.
- Phase times use elapsed milliseconds since page start. Compact and archive record the verified initial data path. Recovered downloads count separately. Build marks the start of flight deck construction. Scenery marks a frame after a new Earth launch has its surface, night, clouds, Sun, star catalogue and storm textures ready. A failed dependency reports an error instead. The first frame remains comparable with the old metric. The Worker stores a fixed timing band in the unused source field of ready events.
- Game starts include retries. Results include crashes. Replays are excluded. Donation menu/cockpit opens and $5, $10 or custom clicks are separate. Verify paid sessions separately in Stripe. No checkout data enters the game.
- Untagged WebDriver browsers skip analytics automatically. Tagged checks skip the external beacon. The Worker also puts common automated agents into the separate check stream. Browser detection is incomplete and does not reclassify old data.

Release the analytics Worker with its existing bindings before the site so new event types are accepted. The template can display earlier reports. Run `node tools/phase1-check.mjs trip ../trip` and `node tools/phase1-check.mjs edges ../edges` after building. The checks intercept the entire official origin in Playwright, use both local Workers, and block external navigation. Add `webkit` after the output directory to switch engines.

## Earthrise and Experiences

Each main game page can report one cockpit suggestion, one preview from the suggestion or list, one Earthrise engagement, one arrival on that pass and one opening of the Moon games dialog in that orbit. A pilot can choose the pass manually or resume an existing trip, so these counts are independent. The Experiences list records opens and selections, including repeats. No save identifiers, live positions or player-entered names are sent.

## Operations

Run the ordinary frontend build and tests in the repository root. Deploy only the static output with the contents of public/_headers. See [manual Web Analytics setup](https://developers.cloudflare.com/web-analytics/get-started/) for changing the site token. Keep the dashboard, keys and server code outside the asset manifest.

The event collector is an independent ES module Worker named interastra-analytics with entry point worker.mjs, compatibility date 2026-12-14 and route interastra.online/_metrics/*. Use the Cloudflare API with these bindings.

| Binding | Type | Value |
|---|---|---|
| EVENTS | analytics_engine | dataset interastra_events |
| REPORTS | analytics | [Analytics SQL binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/analytics-sql/) |
| RATE | ratelimit | namespace 945027, simple limit 100 per 60 seconds (can be raised to 600 per 60 seconds on `interastra-analytics` during high-traffic or shared-IP CGNAT spikes) |
| VERIFY | json | Public P-256 JWK printed by keys.mjs |

Use an existing restricted directory outside any checkout or web server. The following command creates a key on the first run and reuses it on subsequent runs. Only the public verification key goes to the Worker.

```sh
node analytics/keys.mjs /path/to/private-directory --render
```

Open the generated HTML directly from disk. It signs a short-lived report request locally. Anyone with that file can read the report. Keep both the HTML and PEM private. To revoke access, use a new empty directory, replace VERIFY and redeploy the Worker. No Cloudflare API credential is needed in the browser. The dashboard supports manual refresh and marks reports that reach the 50,000-group query limit.

Use a browser user agent ending in a space followed by InterastraQA/1 for automated checks, including page unload. The collector stores those events separately from the live report. Suppress or stub the third-party beacon in tests unless validating the provider. The dashboard starts after initial commissioning at 08:15:20 UTC on 14 December 2026. When moving to a fresh installation, update the origin, route, web token and commissioning date together.
