# CloudVault

CloudVault is a file manager with previews, folders, tags, trash, file sharing, and a separate Quick Print kiosk. The web apps use React and Vite. The Express API stores metadata in PostgreSQL through Prisma and keeps file bytes in AWS S3 or Cloudinary.

[CloudVault deployment](https://www.cloudvault.co.in) · [Quick Print deployment](https://print.cloudvault.co.in)

![CloudVault Drive with sample PDF and text files](cloudvault/frontend/public/drive-screenshot.webp)

## Try the local demo

The demo runs on your machine with read-only sample files. Its fixture API runs independently of CloudVault accounts, PostgreSQL, and cloud storage.

```sh
npm ci --prefix cloudvault/frontend
npm run demo --prefix cloudvault/frontend
```

Open [the local demo](http://127.0.0.1:4180) and sign in with the sample credentials printed in your terminal.

## Architecture

```mermaid
flowchart LR
    Drive["CloudVault Drive"] --> API["Express API"]
    Print["Quick Print kiosk"] --> API
    API -->|Prisma| DB["PostgreSQL"]
    API -->|File bytes| Storage["S3 or Cloudinary"]
```

[Interactive architecture diagram](.archify/architecture-cloudvault-20261203-100600/cloudvault.html)

The API checks share permissions before serving file content. The browser supplies a share token for shared access or an account access token for Drive access.

## Development

Use Node.js 22.12 or later. Install dependencies and generate the Prisma client:

```sh
npm ci
npm ci --prefix cloudvault/frontend
npm ci --prefix cloudvault/print
npm run prisma:generate
```

Configure `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `APP_URL`, and `ALLOWED_ORIGINS` in the backend environment. Choose `STORAGE_PROVIDER=cloudinary` and set the Cloudinary cloud name, API key, and API secret, or choose `STORAGE_PROVIDER=s3` and set `AWS_REGION`, `AWS_S3_BUCKET_NAME`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`. Firebase and email delivery require their respective provider configuration. Keep provider credentials in the backend environment.

Set `PORT=3001` in the backend environment and `VITE_API_URL=http://localhost:3001/api/v1` in the frontend environment so Vite can run on port `3000`. Apply migrations to your development database, then run the API and app in separate terminals:

```sh
npx prisma migrate deploy
npm start
npm run dev:frontend
```

Set the kiosk's `VITE_API_URL` to `http://localhost:3001/api/v1` for that setup, then run `npm run dev --prefix cloudvault/print`. The kiosk runs on port 5174. Drive uploads default to a 500 MB limit per file. Quick Print uploads accept up to 10 files per job and 50 MB per file.

## Sharing security

Shares previously set a file-level public flag. That flag granted access independently of a share's permissions. The API now checks active share grants, expiration, passwords, recipient restrictions, view limits, and download permissions on the relevant request. Metadata requests leave the view counter unchanged. A content request atomically consumes a view. The migration clears the old flags.

New Cloudinary uploads use authenticated delivery. Existing public Cloudinary assets retain their original delivery configuration and need a provider-side migration to invalidate previously exposed URLs. CloudVault share endpoints stream content through the API. [Cloudinary delivery-type documentation](https://cloudinary.com/documentation/image_upload_api_reference#rename_public_id)

Quick Print uses an eight-character retrieval code and a separate uploader deletion token. Existing jobs without a deletion token expire on schedule. Refresh tokens rotate when used and keep the session's expiration.

Run the HTTP regression tests and production builds locally:

```sh
npm test
npm run build --prefix cloudvault/frontend
npm run build --prefix cloudvault/print
```

The tests use fixtures for PostgreSQL, storage, and Firebase. They cover revoked and expired shares, view-only permissions, password and view limits, social sign-in claims, reset attempt limits, refresh rotation, print deletion, and preservation of S3 copies.

## Roadmap

Paid plans and storage add-ons are coming soon. Direct-to-S3 resumable uploads, semantic search with citations, file version history, and TOTP are future work.
