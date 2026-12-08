# mgravesmusic.com

Official website for **Michael G** (Michael Graves): singer-songwriter, performer and educator.

Plain HTML, CSS and JavaScript. No build step, so it can be hosted on GitHub Pages, Netlify or any static host.

## Pages
| File | Page |
|---|---|
| `index.html` | Home: photo carousel, ARTPOP statement, latest singles |
| `about.html` | About / Bio |
| `projects.html` | Mr. Sweet and Out My Head, with Apple Music / Spotify buttons |
| `booking.html` | Booking info and inquiry form |
| `education.html` | Lessons page (lighter, more formal style) and lesson inquiry form |

## Adding links (social media, Linktree, streaming)
All links live in **`js/config.js`**. Paste each URL between the quotes and every page updates.
Links left blank still show, dimmed, until a URL is added.

## Forms
The booking and education forms show a thank-you message but **do not send anything yet**.
To make them work, point each `<form>` at a form service (e.g. Formspree or Netlify Forms) and remove `data-demo-form`.

## Images
Photos are in `assets/img/`. To swap one, replace the file and keep the same name.

## Domain
`CNAME` is set to `mgravesmusic.com` for GitHub Pages.
