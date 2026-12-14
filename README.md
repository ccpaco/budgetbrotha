# BudgetBrotha

A private budgeting app that runs in your browser and installs on your phone like a regular app. There's no account and no server: your bank accounts, transactions, bills and categories stay on your device. It works offline once installed. You can backup your data as a json file to your device, and then load it later. 

- New to the app? Read [quickstart.md](quickstart.md).
- Changing the code or forking it? Read [architecture.md](architecture.md).

## What you need

- [Node.js](https://nodejs.org) 18 or newer (this includes `npm`)
- [Git](https://git-scm.com)
- To put it on an Android phone: a USB cable and Android's [platform tools](https://developer.android.com/tools/releases/platform-tools) (`adb`)

## 1. Fork and download the code

1. On GitHub, open this repository and click **Fork** to make your own copy.
2. Clone your fork and move into it, replacing `<your-username>` with your GitHub username:

   ```
   git clone https://github.com/<your-username>/BudgetBrothaPWA.git
   cd BudgetBrothaPWA
   ```

3. Install the dependencies. This also copies the database library into `vendor/`.

   ```
   npm install
   ```

> **Windows PowerShell:** if `npm` fails with "running scripts is disabled on this system", type `npm.cmd` in its place, for example `npm.cmd install`.

## 2. Run it on your computer

```
npm run dev
```

This compiles the app and starts a local server. Open **http://localhost:3000** in your browser. Leave the command running while you use or work on the app, and press **Ctrl+C** to stop it. After changing a file, reload the page to see the change.

## 3. Put it on an Android phone (USB)

The phone reaches the server on your computer through the USB cable, so the app runs at `http://localhost:3000` on the phone too. Browsers treat `localhost` as secure, so offline mode and installing both work.

1. **Turn on USB debugging.** On the phone, open **Settings → About phone** and tap **Build number** seven times to unlock Developer options. Then open **Settings → System → Developer options** and turn on **USB debugging**. The exact menu names vary by phone maker.
2. **Connect the phone** to your computer with a USB cable. When the phone asks **Allow USB debugging?**, tap **Allow**.
3. **Check the connection.** On the computer, run:

   ```
   adb devices
   ```

   Your phone should be listed as `device`. If it says `unauthorized`, unlock the phone and accept the prompt.
4. **Forward the port.** With `npm run dev` still running, run:

   ```
   adb reverse tcp:3000 tcp:3000
   ```

   This forwards port 3000 on the phone to port 3000 on your computer. It lasts until you unplug the phone or restart `adb`, so run it again after reconnecting.
5. **Open the app** in Chrome on the phone at **http://localhost:3000**.
6. **Install it.** Follow [Chrome on Android](#chrome) below.

Once installed, the app opens and works with no cable: it loads from its offline copy and your data is stored on the phone. To get a newer version later, reconnect the phone, start `npm run dev`, run the `adb reverse` command again, and open the app. It picks up the new files on its own.

To debug the phone's page from your computer, open `chrome://inspect` in Chrome on the computer.

## 4. Put it on an iPhone

iPhones can't use `adb reverse`, so the phone needs to reach the app over **HTTPS**. Opening `http://<your-computer's-IP>:3000` over Wi-Fi doesn't work: the page loads, but Safari won't run the offline service worker or the secure features the app uses to create records.

Your data is tied to the web address the app was installed from. Choose an address that will stay the same, or your data won't carry over.

**Option A: host it on HTTPS (best for everyday use).** The built app is a folder of static files that any HTTPS static host can serve:

1. Run `npm run build`.
2. Upload these to your host: the five `.html` files, `styles.css`, `sw.js`, `manifest.webmanifest`, and the `icons/`, `js/` and `vendor/` folders. Leave out `src/`, `tests/`, `scripts/` and `node_modules/`.
3. Hosts that accept a folder upload, such as Netlify Drop or Cloudflare Pages, work as they are. For GitHub Pages, note that `js/` and `vendor/` are git-ignored, so publish the built files from a separate branch.
4. Open your HTTPS address in Safari on the iPhone and install it (see [Safari on iPhone](#safari) below).

**Option B: an HTTPS tunnel to your computer (good for trying it out).** A tunnel gives your local server a temporary public HTTPS address. For example, with [Cloudflare's `cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) installed and `npm run dev` running:

```
cloudflared tunnel --url http://localhost:3000
```

It prints an `https://….trycloudflare.com` address to open in Safari on the iPhone. This quick-tunnel address changes every time you start it, and data saved under one address isn't visible under the next. Anyone with the address can load the app's files, but not your data, which stays on your phone.

## 5. Install it as an app

Installing gives the app its own icon, opens it full screen without the browser bars, and lets it start offline.

<a id="chrome"></a>
### Chrome (and Edge)

- **Android:** tap the **⋮** menu, then **Add to Home screen** and **Install**. Some versions show **Install app** directly, or offer an install banner.
- **Windows, macOS, Linux, ChromeOS:** click the install icon at the right end of the address bar, or open **⋮ → Cast, save, and share → Install page as app**. In Edge, use **⋯ → Apps → Install this site as an app**.

<a id="safari"></a>
### Safari

- **iPhone and iPad:** tap the **Share** button, then **Add to Home Screen**, then **Add**. Since iOS 16.4, Chrome, Edge and Firefox on iPhone can do the same from their share menus.
- **Mac (macOS Sonoma or later):** open **File → Add to Dock**.

<a id="firefox"></a>
### Firefox

- **Android:** tap the **⋮** menu, then **Add to Home screen** (shown as **Install** on some versions).
- **Desktop:** Firefox doesn't install web apps the way Chrome and Safari do. Use the app in a regular tab, pinned if you like, or install it from Chrome, Edge or Safari instead.

## Keep a backup

Everything is stored in the browser on that one device. Clearing the browser's site data or uninstalling the app deletes it. On **Home**, use **Backup & restore → Download backup** now and then and keep the file somewhere safe. The same card restores a backup onto this or another device. The backup file isn't encrypted, so store it privately.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Installs dependencies and copies `vendor/dexie.mjs`. |
| `npm run dev` | Compiles in watch mode and serves the app on http://localhost:3000. |
| `npm run build` | Compiles `src/` into `js/` once. |
| `npm test` | Compiles, then runs the test suites. |
| `npm run icons` | Regenerates the app icons in `icons/`. |
