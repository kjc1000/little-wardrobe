# Little Wardrobe

An installable Android web app for keeping track of children's clothes: what fits now, what's ready in the next size, and what's missing.

There is no account and no server. Clothes and photos are stored in the browser on your phone.

## Set up

1. In this repository on GitHub, open **Settings > Pages** and set **Source** to **GitHub Actions**.
2. Open **Actions > Publish to GitHub Pages** and choose **Run workflow**. The finished run shows the app's address.
3. Open that address in Chrome on your phone, then choose **⋮ > Add to Home screen > Install**.
4. To have photos read for you, make an API key at platform.claude.com, set a low spending limit, and enter it in the app's **Settings**.

## Good to know

- **Back up often.** Clearing Chrome's data, uninstalling the app or losing the phone erases everything. Backups are zip files saved to Downloads, so copy them somewhere else.
- **Never put a backup or an API key in this repository.** It may be public.
- Photos, label photos and typed lists go to Anthropic (Claude Haiku 5.5) to be read. Nothing else leaves the phone.
- Backups don't include the API key or items you haven't saved yet.

## Development

```sh
npm install
npm run dev     # run locally
npm test        # size rules, storage and backup tests
npm run build   # type-check and build into dist/
```
