# Geode Webport

Geometry Dash 2.2091 with Geode 6, running directly in a web browser. Play the game without installing the desktop version of Geometry Dash or Geode.

## Overview

Geode Webport brings Geode's modding environment to the browser. It is based on the original [Geometry Dash web port](https://github.com/web-ports/geometry-dash), with Geode support and browser-specific adaptations.

The page is provided by `index.html`. It loads the game files from this repository through jsDelivr, with fallback sources, so it can be hosted on a static hosting service.

## Stability and Performance

**This project is highly experimental and can be very unstable.** You may encounter crashes, bugs, unexpected behavior, or features that do not work correctly.

A relatively powerful computer is recommended for a smoother experience. Low-end devices, especially slower Chromebooks, may run the game with severe lag, low frame rates, or long loading times. Actual performance depends on the device, browser, and available resources.

## Play Online

There is currently no public hosted-play URL for Geode Webport. To play, run your own copy locally or deploy it to a static hosting provider.

For local play, serve the repository over HTTP:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/` in a browser. The first load requires an Internet connection to download the game files.

Online features use the public external relay `https://gdserver.chedar.dev/` by default. You do not need to run `relay.py` to use that server. See [Online Features and Relay](#online-features-and-relay) for fallback behavior and optional self-hosting.

## Getting Started

There is currently no public hosted-play URL for this repository. You can run your own copy locally or deploy it to a static hosting provider.

### Running locally

The page should be served over HTTP rather than opened directly as a local file. From the repository directory, run:

```bash
python -m http.server 8000
```

Then open:

```text
http://localhost:8000/
```

The first load needs an Internet connection to download the game files.

## Online Features and Relay

Online features, including online levels and Geode/Globed networking, use a relay because browsers cannot provide the raw network connections required by these services.

**Online play is configured to use the public external relay `https://gdserver.chedar.dev/` by default.** You do not need to install or host anything to try online features. This relay is operated by a third party, so its availability and access policy may change.

The page also keeps `http://127.0.0.1:8120/` as an automatic fallback. New VNET sessions try the configured primary relay first and may use the next relay after a retryable HTTP response (policy-related 403, 408, 425, 429, or any 5xx). Known malformed TLS requests and invalid destinations are not retried. Each TCP/UDP session is pinned to the relay that accepted it: an established session is never moved to another relay because relay-side socket state cannot be transferred. If a network error makes delivery ambiguous, that session stays pinned and the request is surfaced as failed instead of replaying its bytes elsewhere. New sessions retry the primary at most once every 15 seconds while a fallback is active, allowing recovery without reloading. The `/mods/*` HTTP endpoints have separate failover and do not depend on VNET health. The page does not treat `/mods/status` as proof that VNET works. Caller cancellations are not retried.

Using `relay.py` is completely optional. It is only needed if you want to provide your own fallback relay or use a different relay instead of relying on the public server.

`relay.py` requires Python 3.9 or newer and has no third-party Python dependencies.

### Optional: run your own local fallback

From the repository directory, run:

```bash
python relay.py
```

By default, it listens on:

```text
http://127.0.0.1:8120/
```

When the page is opened on the same computer, new online sessions use the public relay first and can fall back to the local relay. Existing TCP/UDP sessions remain on the relay where they started; they are not moved between relays. New sessions periodically retry the public relay, so it can become active again automatically after recovery.

### Optional: host your own relay

If you want to provide a relay for a hosted webport, run:

```bash
python relay.py --host 0.0.0.0 --allow-origin https://your-site.example
```

The hosting service must expose the relay through HTTPS. The relay uses the `PORT` environment variable when it is provided by the hosting platform.

Check the deployed relay at:

```text
https://your-relay.example/healthz
```

### Relay options

| Option | Description |
| --- | --- |
| `--host` | Address to listen on. Defaults to `127.0.0.1`; use `0.0.0.0` on a hosting service. |
| `--port` | Port to listen on. Defaults to `8120`, or the `PORT` environment variable. |
| `--allow-origin` | Website origin allowed to use the relay. Can be specified more than once; defaults to all origins for compatibility. |
| `--players` | Expected concurrent players; adjusts connection limits. Defaults to `4`. |
| `--any-host` | Allows connections to any public HTTPS host instead of the built-in service allowlist. |
| `--verbose` | Logs every request. |

### Using a different relay

Edit `GD_SERVER` near the beginning of `index.html`. It accepts a list of relay addresses, checked in order:

```js
const GD_SERVER = ["https://your-relay.example/", "http://127.0.0.1:8120/"];
```

You can also choose a relay without editing the file by opening the page with the `?server=` parameter:

```text
https://your-site.example/?server=https://your-relay.example/
```

If neither the public relay nor an available fallback responds, online functionality will be unavailable. You can simply try again later or optionally configure your own relay.

## Hosting Your Own Copy

You can host the webport on a static hosting provider, such as GitHub Pages or another service that supports static files.

1. Upload the repository files while preserving the directory structure.
2. Make sure the game files remain accessible through the configured CDN sources.
3. If you use a fork, update the `GD_FILES` list near the beginning of `index.html` so it points to your own repository.
4. Deploy the site and open its URL.
5. Online features use the public external relay by default. Deploy a relay only if you want to provide your own fallback or use a different server.

Keep the `.gitattributes` file in the repository. It prevents Git from rewriting line endings in game files on Windows, which can otherwise cause loading errors such as `RuntimeError: null function`.

## Updating

The hosted copy of a deployment changes only when its owner publishes new repository files. A locally downloaded copy or a fork does not update automatically.

To get the latest version, update your repository clone or download the latest files from this repository, then redeploy or restart your local web server. If you use a fork, keep its game-file URLs and runtime assets in sync with the version of `index.html` you are using.

Older copies may stop working as the game files, runtime, or Geode integration change. If you encounter loading problems after an update, make sure all files come from the same repository revision and clear outdated cached site data before trying again.

## Requirements

- A modern desktop or mobile web browser.
- JavaScript enabled.
- WebAssembly support.
- An Internet connection for the initial game-file download and online features.
- No relay setup is required to use the default public online server. Running `relay.py` locally is optional.

## URL Parameters

You can add parameters to the page URL to customize the game or select alternate asset and relay locations. The first parameter starts with `?`; additional parameters are joined with `&`.

### Player options

| Parameter | Description |
| --- | --- |
| `?res=WIDTHxHEIGHT` | Sets the internal game resolution. Width must be between 320 and 15360 pixels, and height between 180 and 8640 pixels. Example: `?res=1280x720`. If omitted or invalid, the page chooses a resolution based on the device. |

### Hosting and advanced options

| Parameter | Description |
| --- | --- |
| `?server=URL` | Overrides the relay list. Multiple relay URLs can be separated by commas. Example: `?server=https://relay.example/`. |
| `?files=URL` | Overrides the game-file source list. Multiple base URLs can be separated by commas. Each URL is normalized to end in a slash. |
| `?base=URL` | Overrides the base URL used to load the game data. |
| `?args=...` | Supplies launch arguments to the game. Screen-width and screen-height arguments are adjusted to match the selected resolution. |
| `?logsink` | Enables developer logging that periodically sends diagnostic output to the page's `/log` endpoint. This is intended for a compatible development server, not ordinary hosted play. |

Example with a custom relay and resolution:

```text
http://localhost:8000/?server=https://relay.example/&res=1280x720
```

Only use relay and file URLs from sources you trust. A custom `server` or `files` value replaces the corresponding built-in list; it does not add an extra fallback to that list.

## Developer Tests

Run the VNET failover regression tests with Node.js 20 or newer:

```bash
node --test tests/server-failover.test.mjs
```

The tests cover relay failover, all 5xx classes, retryable versus malformed-request 403 responses, session affinity, ambiguous network failures, primary recovery cooldown, `/mods/*` fallback, request cancellation, Request body preservation, and concurrent requests.

## Mobile Support

Geode Webport includes touch-device adaptations for phones and tablets:

- **Touch input:** tapping the game canvas acts like a mouse click, including support for multi-touch presses.
- **Typing:** the top menu provides a Type button that opens the device's system keyboard for text fields.
- **Full screen:** the menu includes a Full screen option. On touch devices, the first touch release in landscape can also request full screen automatically. Browser support and user settings may affect this.
- **Portrait guidance:** a message asks you to turn the device sideways when using a touch device in portrait orientation.
- **Optional platformer controls:** the menu can show left and right buttons, mapped to the A and D keys.
- **Lower-resource defaults:** touch devices automatically use the lower-end rendering and memory settings.

A keyboard and mouse or a physical controller may still be more suitable for some gameplay. Performance and compatibility depend on the device and browser.

## Browser Compatibility

The webport is intended for modern browsers on desktop and mobile devices.

| Browser | Compatibility |
| --- | --- |
| Google Chrome | Expected to work |
| Microsoft Edge | Expected to work |
| Mozilla Firefox | Compatibility may vary |
| Brave | Expected to work |
| Other Chromium-based browsers | Compatibility may vary |

The game can also be used on phones and tablets. Performance and controls may vary depending on the device and browser.

## Game Information

| Feature | Details |
| --- | --- |
| Game | Geometry Dash |
| Geometry Dash version | 2.2091 |
| Mod loader | Geode 6 |
| Platform | Web browser |
| Main entry point | `index.html` |
| Relay | `relay.py` |

## Offline Mode and Limitations

**The current Geode Webport build does not support offline launch of the game shell or game assets.** The page needs an Internet connection to load the runtime and game files. The offline interface is present in the page, but offline saving and restoration are currently disabled.

Some game data, including downloaded levels and songs, may remain stored in the browser. That does not mean the game itself can start without its required web files.

Keep these limitations in mind:

- **Starting the game:** requires an Internet connection to fetch the page's required runtime and game assets.
- **Online features:** online levels, mod services, and network play require an Internet connection and an available relay.
- **Downloaded content:** levels and songs already stored by the game may remain in the browser, but availability depends on the game's own storage.
- **Browser data:** clearing site data or changing browsers can remove or make locally stored game data unavailable.

## Troubleshooting

**The game shows a blank screen:** Reload the page. If the problem continues, check the browser console for loading errors.

**The game gets stuck during the first load:** Check your Internet connection and make sure the configured CDN sources are reachable.

**Online features do not work:** The public relay may be temporarily unavailable. Try again later. If you want a local fallback, run `python relay.py` on the same computer as the browser.

**Your own relay cannot be reached:** Verify the relay URL in `GD_SERVER`, the hosting platform's port configuration, and the allowed website origins.

**Game files fail to load on a fork:** Check the `GD_FILES` URLs in `index.html` and make sure they point to the repository containing the game files.

**The game crashes with `RuntimeError: null function` after handling files on Windows:** Make sure `.gitattributes` is present and that the game files' line endings have not been modified.

## Credits

- **RobTop Games:** Creator of Geometry Dash.
- **HJfod:** Creator of Geode.
- **Bread:** For porting Geode to the web.
- **Ale7208:** Bug fixes and enhancements for Geode Webport.

Geometry Dash and Geode belong to their respective creators. This is an unofficial community project and is not affiliated with or endorsed by RobTop Games or the Geode Team.
