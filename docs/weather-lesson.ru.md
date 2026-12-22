# Weather guide · v1.7

M4 engineering guide, normative for [SPEC §7.2](../SPEC.md); on conflict SPEC wins. The original filename is retained for existing links. The material below explains the required behavior without application code. The fixed villa, player location, keys, attribution and pre-existing refresh periods are unchanged.

## 1. Read the weather response

Display the player's weather next to the Major's villa in Marbella. For example, snow at −3 °C and sun at +19 °C give a difference of 22 °C. The actual mascot text comes from the Ukrainian seed. Temperatures in a joke need not describe a separate measurement.

A manual request using the public Kyiv example can illustrate the response without using a player's location. Open the [forecast example](https://api.open-meteo.com/v1/forecast?latitude=50.45&longitude=30.52&current=temperature_2m,weather_code&timezone=auto). The URL uses latitude and longitude, current temperature measured two metres above ground, current weather code and local time. The production browser calls only the project's authenticated weather endpoint. No user's browser sends coordinates or an API key to the forecast provider.

Read current.temperature_2m, current.weather_code and current.time. A sample temperature of −3.2 gives −3 for display. Code 71 means snow. The returned time belongs to the location. Keep the time separate from the database timestamp used for caching. Validate response fields before replacing good cached data. Check non-success HTTP status even when the transport itself succeeded. The reference upstream timeout is five seconds.

## 2. Browser location and display

Ask the browser for permission in a secure context. The existing location preference uses standard accuracy, an eight-second acquisition timeout and cached positions up to one hour old. A permission prompt can remain unanswered. The lobby, games and navigation do not wait for it. Use Kyiv (50.45, 30.52) for missing geolocation, denial or errors. Keep the fallback flag separate from the response. Ignore stale callbacks after navigation or account changes.

The frontend refreshes on entry and every 30 minutes while the lobby is active. Show response data only to the current session. Weather errors are local to this widget. Suppress overlapping refreshes.

## 3. Authorized request

The browser sends POST /functions/v1/weather with numeric lat and lon. Send the signed-in user's bearer token. The server checks authentication, approval, current terms and erasure against the current profile. The shared CORS helper allows matching origins and handles OPTIONS. Cross-origin browser policy does not replace authorization. An API key by itself confers no user access.

The server secret comes from the server-side environment described in SPEC §7. The allowed origin list is per deployment. Do not put server credentials in Vite variables or client code. A service client may reach private data, so use only minimal cache and profile reads. Never log tokens, provider URLs containing coordinates, precise positions or response bodies with sensitive data.

Reject malformed bodies, non-numeric or non-finite inputs, absolute latitude over 90 or absolute longitude over 180. For example, 500 is an invalid latitude. Reject before making any upstream call. Use 400 for invalid input, 401 for missing identity, 403 for denied access, 405 for unsupported methods and 502 for unavailable weather without a usable fallback.

## 4. Cache and budget

Round coordinates using nearest tenths, with ties toward positive infinity, then format the cache key to one decimal place. Normalize negative zero. Thus (50.4512, 30.5234) becomes (50.5, 30.5). The villa (36.51, −4.88) becomes (36.5, −4.9). A tenth of a degree of latitude is roughly 11 km. Longitude distances vary with latitude. Use the same rounded coordinates for the key and the provider request. Each entry has cell, payload and fetched_at, without user id. Provision the cache by a migration per SPEC §4.1 and keep it inaccessible to browser roles.

| Condition | Outcome |
|---|---|
| Age under 30 minutes | Serve cached data with cached true |
| Age exactly 30 minutes or more | Attempt a refresh subject to budget and coalescing |
| Same rounded cell already refreshing | Share one upstream operation. Equal player and villa cells require only one fetch |
| Fresh result | Replace the cell and fetched_at after validation. Mark cached false |
| Rate limit, timeout, invalid response or exhausted budget | Use an existing entry with stale true. Do not advance its fetched_at |
| Either required location unavailable without cache | Show the local unavailable state and the weather_error situation. Do not block play |

Reserve one unit per outgoing cell fetch atomically across instances in the trailing hour. Include the villa, refreshes of previously fetched cells and failed attempts. Cache hits and coalesced waiters cost no extra unit. Count attempts independently of cache row count. A single cache row may be refreshed twice in an hour. A count of distinct rows is insufficient. With 299 reservations and two simultaneous different misses, at most one new upstream call is allowed. Never hold a database lock over external I/O. A crashed refresh must allow recovery. The 300-per-hour local budget corresponds to at most 7,200 attempts over 24 hours. It is not a provider guarantee. A provider 429 can still occur.

## 5. Mascot priority and attribution

Choose the first matching row. Use rounded whole temperatures. Set {here} and {there} to the displayed values and {diff} to villa minus local for the difference case. Use only active seed phrases for the Major. Do not insert duplicate weather text into the database.

| Situation | Condition |
|---|---|
| weather_error | No usable response |
| weather_no_geo | Kyiv fallback active |
| weather_snow | Codes 71–77, 85 or 86 |
| weather_rain | Codes 51–67 or 80–82 |
| weather_warmer_home | Local temperature at least the villa temperature |
| weather_cold | Local temperature below zero |
| weather_diff | Remaining cases |

Use clear, cloud, fog, precipitation, snow, shower and thunderstorm icons as appropriate. Code 0 is clear, 1–3 indicate cloud, 45 and 48 fog, 95–99 thunderstorms. Unrecognized codes use a neutral temperature indicator. The visible credit is [Погода: Open-Meteo](https://open-meteo.com/). Consult [forecast fields](https://open-meteo.com/en/docs), [provider terms](https://open-meteo.com/en/terms) and [current quotas](https://open-meteo.com/en/pricing) at setup.

## 6. Verify in isolated QA

- Confirm the first authenticated response includes both locations. Refresh within the TTL and check cached true.
- Verify denial, delayed permission and missing location support. The game remains responsive.
- In a test double simulate a provider failure with and without cached data. Simulate an expired entry and 429. Verify timestamps do not advance on failure.
- Run the two quota races above, then deny authentication and supply invalid coordinates. Rejected callers must consume no upstream budget.
- Confirm no browser request reaches the provider and no exact coordinates appear in persistent cache or application logs.
