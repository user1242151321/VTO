# VTO Watcher Website

First full static website for VTO Watcher.

## Preview locally

1. Pull the latest `main` branch in GitHub Desktop.
2. Open the `website` folder.
3. Double-click `index.html`.

The page will open in your browser.

## Release data

`app.js` reads the current release from:

`https://raw.githubusercontent.com/user1242151321/test/main/updates/latest.json`

That means the site can automatically show the current version, release message, and GitHub ZIP download link.

## Files

- `index.html` — public landing page
- `styles.css` — responsive site design
- `app.js` — navigation, animation, and live GitHub release data
- `admin.html` — owner gateway to the existing license admin dashboard

## Hosting later

The site is plain HTML/CSS/JS, so it can be deployed to Cloudflare Pages, GitHub Pages, or another static host without a build step.

Do not place `ADMIN_SECRET`, license keys, or other private credentials in this website directory.
