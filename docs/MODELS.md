# Clipora's AI models on your own storage

Clipora's AI tools (auto captions, text to speech and dubbing, smart cutout, isolate voice, 3D zoom, AI remove and
caption translation) download a model the first time someone uses them. By default the models come from Hugging
Face, the site that publishes them. You can keep your own copy in storage you control, such as a Cloudflare R2
bucket, so the tools don't depend on Hugging Face being up or on its download limits.

Any model that isn't in your storage still loads from Hugging Face, so you can start with some of them.

## What goes in the storage

The models sit in the same folders as Hugging Face names them, for example
`onnx-community/whisper-base_timestamped/config.json`. The script `scripts/fetch-models.mjs` makes that folder.

| Set | What it covers | Size |
|---|---|---|
| default (`speech,tts,cutout,vocals,depth,erase`) | captions, lyrics and transcript; text to speech and dubbing into 19 languages; smart cutout; isolate voice; 3D zoom; AI remove | 1.33 GB |
| `m2m` | dubbing into Japanese, Korean and ten more; captions between any two languages; English into Portuguese | 0.73 GB |
| `translate` | `m2m` plus a model for each of the 62 language pairs that has its own | 7.80 GB |

The default set plus `m2m` comes to 2.07 GB. Everything together is 9.14 GB. The largest single file is 328 MB.

## Setting it up on Cloudflare R2

R2's free allowance each month is 10 GB stored, 1 million uploads and other writes, and 10 million downloads and
other reads, and R2 never charges for data sent out. Past 10 GB, storage costs $0.0185 a GB each month (Cloudflare's
pricing page, read 2026-12-24). R2 needs its subscription added through Cloudflare's checkout, with a payment
method, even when you stay within the free amounts.

1. **Add R2.** In the Cloudflare dashboard, open **R2 Object Storage** and complete the checkout to add the R2
   subscription (this is your decision; it asks for a payment method).
2. **Make a bucket.** Choose **Create bucket**, name it, for example `clipora-models`, and keep the default location.
3. **Let browsers read it.** In the bucket's **Settings**:
   - under **Public Development URL**, choose **Enable** and type `allow`. Cloudflare gives an address like
     `https://pub-1234abcd.r2.dev`. Cloudflare limits how fast that address answers and calls it for development, so
     for steady use add a **Custom Domain** under the same settings instead, on a domain you manage in the same
     Cloudflare account (for example `models.yourdomain.com`).
   - under **CORS Policy**, choose **Add CORS policy**, open the **JSON** tab and paste:

     ```json
     [
       {
         "AllowedOrigins": ["https://clipora-6ti.pages.dev"],
         "AllowedMethods": ["GET", "HEAD"],
         "AllowedHeaders": ["*"],
         "ExposeHeaders": ["Content-Length", "ETag"],
         "MaxAgeSeconds": 86400
       }
     ]
     ```

     Add any other address Clipora runs at (such as your own domain) to `AllowedOrigins`. Clipora shows this
     policy, with its own address filled in, in **Settings > AI models > Show the storage's CORS policy**.
4. **Make an upload key.** On the **R2 object storage** page, under **Account Details**, choose **Manage** next to
   **API Tokens**, then **Create Account API token**. Pick **Object Read & Write**, limit it to this bucket, and
   create it. Copy the **Access Key ID** and **Secret Access Key** straight away (the secret isn't shown again), and
   note your **account ID** (in the S3 address `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`). Keep these private.
5. **Download the models** to your computer (needs Node.js 22 and the Clipora repo; behind a company proxy, put
   `NODE_USE_ENV_PROXY=1` in front of the command):

   ```sh
   node scripts/fetch-models.mjs --only speech,tts,cutout,vocals,depth,erase,m2m --out models
   ```

   Use `--dry` first to see the size, or `--only speech,tts,cutout,vocals,depth,erase,translate` for everything. The
   script can be run again; files already there are skipped.
6. **Upload them** with [rclone](https://rclone.org/) 1.59 or newer (Wrangler uploads at most 315 MB a file, and one
   model file is 328 MB). Set up rclone once; `no_check_bucket=true` is what Cloudflare advises for a token limited to
   one bucket:

   ```sh
   rclone config create r2 s3 provider=Cloudflare access_key_id=<ACCESS_KEY_ID> \
     secret_access_key=<SECRET_ACCESS_KEY> endpoint=https://<ACCOUNT_ID>.r2.cloudflarestorage.com \
     acl=private no_check_bucket=true
   ```

   Then copy the folder into the bucket:

   ```sh
   rclone copy models r2:clipora-models --progress
   ```

7. **Point Clipora at it.** Either:
   - for everyone who uses your Clipora: in Cloudflare Pages, open the Clipora project's **Settings** and its variables
     section (**Variables and Secrets**, or **Environment variables**), add `VITE_MODELS_URL` with your bucket's address (for example `https://pub-1234abcd.r2.dev/`) for
     Production, and deploy again (a new push or **Retry deployment**); or
   - for this browser only: in Clipora, open **Settings > AI models**, paste the address and choose **Use this
     storage**.

   In **Settings > AI models**, **Check what's there** lists each tool and whether its model is in your storage.

## Other storage

Any storage that serves files over https and lets Clipora's address read them (CORS allowing `GET` and `HEAD`) works
the same way, for example an S3 bucket behind a CDN, or Clipora's own host: `npm run models -- --out
apps/web/dist/models` puts the models in the build, where Clipora finds them with no setting (see DEPLOY.md;
Cloudflare Pages takes files up to 25 MiB only, so it can't hold them).

Cloudflare's pages these steps follow (read 2026-12-22 to 2026-12-24): developers.cloudflare.com/r2/pricing,
/r2/get-started, /r2/buckets/public-buckets, /r2/buckets/cors, /r2/api/tokens, /r2/examples/rclone and
/r2/objects/upload-objects. Cloudflare may rename a menu; the steps there are the ones to follow.
