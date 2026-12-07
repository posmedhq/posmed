# posmed

Command line client for [Posmed](https://posmed.id). Upload a short video or photos and schedule them to YouTube,
Instagram, Facebook, and TikTok from a terminal, a cron job, or CI.

```sh
npx posmed login                      # server URL and an API key from Settings › API
npx posmed validate es-batu.mp4       # check the video against each platform, locally
npx posmed ingest es-batu.mp4 --brand ohkokbisa --date 2026-11-12 \
  --title "Kenapa es batu bening?" --text "Jawabannya ada di cara membekukannya."
npx posmed status                     # the next 7 days
```

Running the same `ingest` again does not create a duplicate: the idempotency key comes from the file, the brand, and
the date. Pass `--idempotency-key` to use your own.

## Commands

| Command | What it does |
| --- | --- |
| `login`, `logout` | Save or remove the server URL and API key |
| `brands` | Brands, their accounts, and default times |
| `validate <video>` | Duration, resolution, codec, and which platforms accept it, without uploading |
| `ingest <video>` or `ingest <photo.jpg>...` | Upload and schedule. 2 to 10 JPEG photos become a carousel |
| `status [content-id]` | The schedule, or one post with the status per account |
| `reschedule <target-id> <time>` | Move one account to a new time |
| `cancel <target-id>`, `retry <target-id>` | Cancel, or send a failed one again |
| `shift --days N` | Move every unsent post by whole days, asks first |
| `pause <brand>`, `resume <brand>` | Hold a brand, then continue |
| `delete <content-id>` | Delete a post and its unsent schedule |
| `quota` | Plan limits and the YouTube quota for today |

Every command takes `--json` for scripts. Errors then print `{ "error": { "code", "message" } }` and exit with
status 1.

Times without a zone, such as `2026-11-12 07:00`, are read in the time zone of this machine. `--date` in `ingest` is
in the brand time zone.

## Configuration

`posmed login` writes `~/.config/posmed/config.json` (mode 600). Flags `--url` and `--key`, or the environment
variables `POSMED_URL` and `POSMED_API_KEY`, take precedence, which suits CI:

```yaml
- run: npx posmed ingest out/video.mp4 --brand ohkokbisa --date ${{ env.DATE }}
  env:
    POSMED_URL: https://posmed.example.com
    POSMED_API_KEY: ${{ secrets.POSMED_API_KEY }}
```

The full API is documented at `/docs` on your Posmed server.
