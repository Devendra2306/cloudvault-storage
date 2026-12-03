# CloudVault Quick Print

The kiosk accepts the eight-character code created by CloudVault Drive or by the kiosk uploader. A QR link pre-fills the code. Retrieve a job to preview or download its files. PDF and supported image files can be printed from the browser preview.

Start the CloudVault API and run:

```sh
npm ci
npm run dev
```

The kiosk defaults to `http://localhost:3000/api/v1` on localhost. Set `VITE_API_URL` at build time if the API runs elsewhere.

Jobs expire after 24 hours. The uploader can delete a newly created job from its confirmation screen. The code shared with the kiosk grants retrieval access. Drive-created jobs reference the existing Drive file.
