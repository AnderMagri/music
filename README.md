# My private music player

* Friends: `https://andermagri.github.io/music/`
* You: `https://andermagri.github.io/music/manage.html`

## One-time setup

1. Repository **Settings → Pages → Deploy from a branch → `main` / root → Save**.
2. Create a token: GitHub **Settings → Developer settings → Fine-grained tokens → Generate new token**.
   Repository access: **Only select repositories** (this one). Permissions: **Contents → Read and write**.
3. Open `manage.html`, paste the token and choose an owner password (10+ characters, keep it safe: it cannot be recovered).

## Adding music

1. In Suno, download your songs as MP3.
2. In the manage page: **New album → Add cover → Add songs** (you can pick many at once).
3. Paste lyrics in each song, then **Sync lyrics** and tap along. `.lrc` files with the same name as the MP3 are picked up automatically.
4. Use the **On/Off** switches and press **Publish changes**.

An albums-and-lyrics file (load it before adding the MP3s) fills in titles, lyrics, order and On/Off by file name.

## Sharing one song

Open the song and press **Share**. The link previews with the song name and album cover, and opens the player on that song; the friend taps play.
The preview pages and covers are made when you press **Publish changes**. The link stops working if the song or its album is Off.

## Hidden songs

The owner has a private link, `control.html#…`, that is not stored in this repository. It shows or hides any song and can play the hidden ones for ten minutes. Anyone who has that link can hear the hidden songs, so keep it to yourself. Saving a change also needs a GitHub token, pasted once on each device.

## What is and is not protected

* Anyone who has the link can listen. There is no password for listeners.
* Names and album covers of shared songs are readable by anyone, so link previews can show them.
* There is no download button and no plain MP3 in the repository, but the keys that unlock the shared songs are public.
  Someone with technical skill can download them.
* Albums and songs that are **Off** are not shared, and their keys stay behind your owner password.
* Turning a song off cannot take back what was already shared: older versions stay in the repository history.

Icons: [Phosphor Icons](https://phosphoricons.com), MIT license.
