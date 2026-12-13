# Geode Webport

Geometry Dash 2.2091 with Geode 6, running directly in a web browser. Play the game without installing the desktop version of Geometry Dash or Geode.

## Overview

Geode Webport brings Geode's modding environment to the browser. It is based on the original [Geometry Dash web port](https://github.com/web-ports/geometry-dash), with Geode support and browser-specific adaptations.

The page is provided by `index.html`. It loads the game files from this repository through jsDelivr, with fallback sources, so it can be hosted on a static hosting service.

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

Offline levels can be played without running a relay. Online features, including online level services and Geode/Globed networking, require a relay because browsers cannot provide the raw network connections used by these services.

`relay.py` is the project's relay server. It requires Python 3.9 or newer and has no third-party Python dependencies.

### Running a relay locally

From the repository directory, run:

```bash
python relay.py
```

By default, it listens on:

```text
http://127.0.0.1:8120/
```

This is the address configured in `index.html` by default, so the page and relay work together when they are running on the same computer.

### Hosting a relay

To let a hosted webport use your relay, run:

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
| `--allow-origin` | Website origin allowed to use the relay. Can be specified more than once. |
| `--players` | Expected concurrent players; adjusts connection limits. Defaults to `4`. |
| `--any-host` | Allows connections to any public HTTPS host instead of the built-in service allowlist. |
| `--verbose` | Logs every request. |

### Pointing the page at a relay

Edit `GD_SERVER` near the beginning of `index.html`. It accepts a list of relay addresses:

```js
const GD_SERVER = ["https://your-relay.example/", "http://127.0.0.1:8120/"];
```

The page checks the listed relays and uses the first one that responds. You can also test a relay without editing the file by opening the page with the `?server=` parameter:

```text
https://your-site.example/?server=https://your-relay.example/
```

If no relay responds, the game can still start, but online functionality will be unavailable.

## Hosting Your Own Copy

You can host the webport on a static hosting provider, such as GitHub Pages or another service that supports static files.

1. Upload the repository files while preserving the directory structure.
2. Make sure the game files remain accessible through the configured CDN sources.
3. If you use a fork, update the `GD_FILES` list near the beginning of `index.html` so it points to your own repository.
4. Deploy the site and open its URL.
5. If you want online features, deploy a relay separately and configure `GD_SERVER` with its HTTPS address.

Keep the `.gitattributes` file in the repository. It prevents Git from rewriting line endings in game files on Windows, which can otherwise cause loading errors such as `RuntimeError: null function`.

## Requirements

- A modern desktop or mobile web browser.
- JavaScript enabled.
- WebAssembly support.
- An Internet connection for the initial game-file download and online features.
- A running relay server for online features.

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

The webport can play offline levels without a relay server. However, the first load requires an Internet connection to retrieve the game files from the configured CDN sources.

Keep these limitations in mind:

- **Online levels:** Browsing and accessing online levels requires an Internet connection and a working relay.
- **Song downloads:** Downloading songs requires an Internet connection.
- **Geode services:** The mod index and other network-dependent Geode features require a working connection.
- **Globed:** Online multiplayer networking requires a working relay.
- **Game files:** Clearing browser data or losing access to the configured CDN sources can prevent the game from loading until the files are downloaded again.

## Troubleshooting

**The game shows a blank screen:** Reload the page. If the problem continues, check the browser console for loading errors.

**The game gets stuck during the first load:** Check your Internet connection and make sure the configured CDN sources are reachable.

**Online features do not work:** Make sure `relay.py` is running, or check that your hosted relay is reachable over HTTPS.

**The relay cannot be reached:** Verify the relay URL in `GD_SERVER`, the hosting platform's port configuration, and the allowed website origins.

**Game files fail to load on a fork:** Check the `GD_FILES` URLs in `index.html` and make sure they point to the repository containing the game files.

**The game crashes with `RuntimeError: null function` after handling files on Windows:** Make sure `.gitattributes` is present and that the game files' line endings have not been modified.

If the problem continues, open an issue and include your browser, device, and any relevant console errors.

## Reporting Bugs

Found a bug or compatibility issue? Please report it in the repository's Issues section.

**[Report a Bug](https://github.com/Ale7208/Geode-Webport/issues/new)**

Describe what happened and, if possible, include the steps to reproduce it. Screenshots and browser console errors are useful when reporting a problem.

## Contributing

Contributions are welcome. You can help by submitting a Pull Request with bug fixes, compatibility improvements, documentation updates, or new features.

Please keep changes focused and test them before submitting a contribution. All contributions are appreciated and will be reviewed before being merged.

## Credits

- **RobTop Games:** Creator of Geometry Dash.
- **Geode Team:** Creators of Geode.
- **web-ports:** Original Geometry Dash web port that this project is based on.
- **Ale7208:** Geode Webport repository, integration, and modifications.

Geometry Dash and Geode belong to their respective creators. This is an unofficial community project and is not affiliated with or endorsed by RobTop Games or the Geode Team.
