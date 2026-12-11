<div align="center">

<img src="https://readme-typing-svg.demolab.com?font=Orbitron&weight=800&size=35&duration=2500&pause=900&color=DC143C&center=true&vCenter=true&width=750&lines=GAGAN+HQ;THE+PRIVATE+BAND+HEADQUARTERS;ONE+BAND.+ONE+PLATFORM." alt="GAGAN HQ animated title" />

### LOCAL-FIRST BAND HEADQUARTERS

<img src="https://img.shields.io/badge/STATUS-IN_DEVELOPMENT-DC143C?style=for-the-badge" /> <img src="https://img.shields.io/badge/STORAGE-LOCAL_ONLY-111111?style=for-the-badge" /> <img src="https://img.shields.io/badge/BACKEND-NONE-8B0000?style=for-the-badge" />

</div>

---

## What is GAGAN HQ?

A private band management app that runs entirely in your browser. No server, no accounts in the cloud, no paid services.

Built with HTML, CSS, vanilla JavaScript and IndexedDB. Hosted as a static site on Netlify.

## How your data works (please read)

- **Every device has its own independent copy.** Data is stored in that browser's IndexedDB.
- **Nothing syncs between members.** If you add a song on your phone, it does not appear on a bandmate's phone.
- **Data survives** page refreshes, browser restarts and going offline.
- **Data is lost** if you clear site data, uninstall the browser or switch devices, unless you made a backup.
- **Back up regularly:** Backup > Download backup. Restore from the same page on any device.

## Security: what it is and is not

Profiles, PINs and the Controller flag are a **local convenience**, not security.

- A PIN keeps casual users out of your profile. It does not protect against anyone who can open this browser's developer tools or storage.
- The Controller flag only decides which screens are shown. It is not verified by any server.
- Backup files contain PIN hashes (salted PBKDF2), never PINs. Treat backup files as private.
- Do not store anything in GAGAN HQ that must stay secret.

## Features in this version

- Local profiles with roles, optional PIN, picture and profile switching
- First profile on a device becomes the Controller; the Controller Hub manages local profiles and roles
- Music library: title, keys, BPM, chords, lyrics, notes, search and key filter
- Activity feed
- JSON backup and restore with validation, confirmation and an automatic safety backup
- The database already contains stores for setlists, events, announcements, tasks and personal notes. Their screens are the next step.

## Deploy

1. Push these files to your GitHub repository.
2. In Netlify, import the repository (or drag the folder in). No build command; publish directory is the repository root.
3. Open the site over HTTPS (Netlify does this). PIN hashing needs a secure context; `localhost` also works.

## Run locally

Serve the folder with any static server, for example `python3 -m http.server`, and open `http://localhost:8000`. Opening `index.html` directly will not work because the app uses JavaScript modules.

## Project layout

```
index.html      page shell
style.css       styles
js/db.js        IndexedDB module (stores, CRUD, validation, backup helpers)
js/app.js       profiles, screens and routing
LICENSE         MIT
```
