# VaultPlay 🎮

VaultPlay is a sleek, cross-platform video game tracker built for **Windows**, **Android**, and **Web**. Track what you're playing, line up what's next, discover upcoming releases, and keep your entire library synced in real time—with zero API setup.

<table>
  <tr>
    <td align="center" valign="top" width="77%">
      <b>Windows</b><br /><br />
      <img src="https://github.com/user-attachments/assets/b74f0a70-fec9-456a-8335-4d30dea42861" alt="VaultPlay Windows" width="100%" />
    </td>
    <td align="center" valign="top" width="23%">
      <b>Android</b><br /><br />
      <img src="https://github.com/user-attachments/assets/caf39b8e-7d71-43c9-97f8-6fbc48c48c53" alt="VaultPlay Android" width="100%" />
    </td>
  </tr>
</table>

## ✨ Why You'll Love It

- **☁️ Seamless Cloud Sync:** Sign in with Google or Email & Password to keep your library instantly synced across Windows, Android, and Web via Firebase Firestore.
- **⚡ Zero-Setup IGDB Discovery:** Search games, explore trending and upcoming releases, pull crisp box art, and preview trailers out of the box—powered by an authenticated Cloud Function proxy. No Twitch keys, `.env` files, or local servers required.
- **🎨 Make It Yours:** Switch effortlessly between **Hybrid**, **Covers**, and **Lanes** layouts, and rate your games your way with **Reactions**, **5-Star**, or **10-Point** scores—without ever losing existing ratings.
- **🗂️ Effortless Organization:** Drag and drop titles across **Now Playing**, **In Queue**, **Upcoming**, and **Complete**, toggle category visibility, and keep full peace of mind with built-in JSON import/export.
- **🖥️ Desktop-First Polish:** Fine-tune your view with adjustable UI zoom (`Ctrl` + `+`/`-`/`0`) and a toggleable preview panel.

## 🚀 Getting Started

Grab the latest build from the **[Releases](https://github.com/Victorious416/VaultPlay/releases)** page:

- **Windows:** Download and run `VaultPlay.exe` — no installer needed.
- **Android:** Download and install the `.apk`.

Open the app, sign in with Google or Email & Password, and start building your vault.

### Upgrading from v1.0.1

1. Open `v1.0.1` and go to **Settings → Export JSON** to save a quick backup.
2. Replace `VaultPlay.exe` with the new build and sign in.
3. Confirm your library migrated (or restore via **Settings → Import JSON**).
4. Delete any old `.env` file sitting next to `VaultPlay.exe`.

## 🛠️ Development

```bash
npm install
npm run dev
npm run build:portable
npm test
npm run typecheck
