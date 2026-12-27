# My private music player

* Friends: `https://YOUR-USER.github.io/REPO/`
* You: `https://YOUR-USER.github.io/REPO/manage.html`

## One-time setup

1. Repository **Settings → Pages → Deploy from a branch → `main` / root → Save**.
2. Create a token: GitHub **Settings → Developer settings → Fine-grained tokens → Generate new token**.
   Repository access: **Only select repositories** (this one). Permissions: **Contents → Read and write**.
3. Open `manage.html`, paste the token and choose an owner password (10+ characters, keep it safe: it cannot be recovered).

## Adding music

1. In Suno, download your songs as MP3.
2. In the manage page: **New album → Add cover → Add songs** (you can pick many at once).
3. Paste lyrics in each song, then **Sync lyrics** and tap along. `.lrc` files with the same name as the MP3 are picked up automatically.
4. Use the **On/Off** switches, set a password for friends, and press **Publish changes**.

## What is and is not protected

* Songs and covers are stored encrypted. There is no MP3 to download from the site or the repository.
* Albums and songs that are **Off** are left out of what friends receive.
* A friend who has the password and technical skill can still record or extract a song they can play.
* Turning a song off, or changing the password, cannot take back what was already shared: older versions stay in the repository history.
* Use a long friends password. The encrypted files are public, so a short one can be guessed.
