# Vamp music library

Use only audio you own or have permission to play in your Discord servers. The library is shared by every server using this installation. Do not put private audio or secrets here. It is empty on first install.

1. Copy local WAV, MP3, OGG, FLAC or M4A files into this directory on the host. Use ASCII letters, digits, spaces, underscores and hyphens in the filename, starting with a letter or number. For example: `Luna - Moonlight.mp3`. The `Artist - Title` format works with no extra setup.
2. For more accurate search or YouTube link matching, create **catalog.json** in this folder. Use the exact filename and your recording's 11-character YouTube video ID (the part after `v=` or `youtu.be/`). The example below is fictional. Replace the ID, title, artist and filename with your own. You can omit youtubeId for tracks without a video.

```json
[
  {"file":"Luna - Moonlight.mp3","title":"Moonlight","artist":"Luna","youtubeId":"abcDEF123_4"}
]
```

3. Run `/tracks` or `,tracks`. Join a voice channel. Try `/play query:Moonlight Luna`, `,play Luna Moonlight`, `,play Moonlight by Luna` or `,play https://youtu.be/abcDEF123_4`. A filename works too. If there are multiple matches, use the exact filename.

The catalog is reread when searching. Each file and video ID may occur once. If a video does not map to a local recording, the bot offers a watch link instead of playing audio in Discord. It never fetches audio from YouTube or any other site. There is no Spotify or AudD integration.

Queue controls: `/queue view`, `/queue remove position:2`, `/queue move position:3 new_position:1`, `/queue repeat option:current track`, `/volume volume:50`, `/skip` and `/stop`. Positions are one-based and exclude the current song. Queues disappear on restart. Music files and catalog.json are ignored by Git. Keep your own backup.
