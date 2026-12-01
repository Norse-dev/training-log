# Training Log

A Windows app for logging training: workouts, heart rate, effort, time at each level (L1 to L5), rest days, routes on a globe, and charts by day, week, month and year.

## Download

Download the newest installer from the **[releases folder](https://github.com/Norse-dev/training-log/tree/main/releases)** (the highest version number, `Training Log X.Y.msi`), then open it. `latest.json` says which one is newest.

- Installs for your Windows user only (no admin needed), with a Start menu entry and an optional desktop shortcut.
- Your workouts are kept in `Documents\Training Log`. Updating or uninstalling the app never touches them.
- Using OneDrive? If a `Training Log` folder is already in your OneDrive (in Documents or at the top), the app uses it, so every computer shares one log.
- The app checks this page when it opens and offers new versions. You can turn that off in Settings.

Windows may show "Windows protected your PC" because the installer isn't code-signed. Click **More info** and then **Run anyway**.

Town and city names come from [GeoNames](https://www.geonames.org/) (CC BY 4.0). The street map on the Globe uses [OpenFreeMap](https://openfreemap.org/) tiles: © [OpenMapTiles](https://www.openmaptiles.org/), data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

## iPhone version (web app)
The `docs` folder is Training Log for iPhone: a web app served by GitHub Pages at https://norse-dev.github.io/training-log/. Open it in Safari, sign in with the Microsoft account that holds your Training Log in OneDrive, then tap Share > Add to Home Screen.
It has no server or storage of its own. It reads and writes the same `training-log.json`, `days-off.json` and `settings.json` in your OneDrive (`Documents/Training Log` or `Training Log`) through Microsoft Graph, merging changes by workout id like the PC app, and only overwrites a file if it is still the version it read. Try it with sample data at https://norse-dev.github.io/training-log/?demo.
