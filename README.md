# Little Wardrobe

An installable Android web app for keeping track of children's clothes: what fits now, what's ready in the next size, and what's missing.

Clothes and photos are stored in the browser on your phone. There is no account. Two phones can share one wardrobe through an optional sharing server that you run yourself (see [Sharing](#sharing)).

## Set up

1. In this repository on GitHub, open **Settings > Pages** and set **Source** to **GitHub Actions**.
2. Open **Actions > Publish to GitHub Pages** and choose **Run workflow**. The finished run shows the app's address.
3. Open that address in Chrome on your phone, then choose **⋮ > Add to Home screen > Install**.
4. To have photos read for you, make an API key at platform.claude.com, set a low spending limit, and enter it in the app's **Settings**.

## Good to know

- **Back up often.** Clearing Chrome's data, uninstalling the app or losing the phone erases everything. Backups are zip files saved to Downloads, so copy them somewhere else.
- **Never put a backup or an API key in this repository.** It may be public.
- Photos, label photos and typed lists go to Anthropic (Claude Haiku 5.5) to be read. Nothing else leaves the phone unless you turn on sharing.
- Backups don't include the API key or items you haven't saved yet.

## Sharing

`server/` is a small Cloudflare Pages project that passes changes between phones. Every phone keeps a full copy, so the app works offline. The latest edit of each item wins, and deleted clothes can be put back for 30 days. While sharing is on, names, sizes, clothes and photos are stored in your Cloudflare database.

1. In Cloudflare, create a D1 database. The server makes its own tables.
2. Create a Pages project from this repository, with the root directory `server`, no build command, and the output directory `public`.
3. In the project's settings, add a D1 binding named `DB` and a secret named `SETUP_CODE` (at least 12 characters), then redeploy. The project's address says when it's ready.
4. Put that address in `SYNC_URL` in `vite.config.ts`. Sharing is hidden in the app until this is set.
5. In the app, turn on sharing in **Settings** with the setup code, then invite the other phone. The same code reconnects you if you lose your phone.

Only the app's own address may use the server. Set `APP_ORIGIN` if yours isn't `https://kjc1000.github.io`.

## Development

```sh
npm install
npm run dev     # run locally
npm test        # size rules, storage and backup tests
npm run build   # type-check and build into dist/
```
