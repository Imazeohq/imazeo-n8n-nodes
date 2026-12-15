# @imazeo/n8n-nodes-imazeo

Use the Imazeo community node in n8n to transform images, process PDFs, render
Office documents and public websites, generate QR codes and barcodes, and work
with project outputs. Operations use Imazeo API v1 and your project's plan and credits.

## Install

1. In n8n: **Settings → Community Nodes → Install**
2. Enter `@imazeo/n8n-nodes-imazeo`
3. Restart n8n if prompted

Requires a self-hosted n8n instance with community nodes enabled. Store the
project key in n8n credentials so you can share workflows without the key.

## Credentials

Create **Imazeo API** credentials in n8n:

| Field          | Notes                                                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **API Key**    | Project API key from the [Imazeo customer portal](https://app.imazeo.com/). |
| **API Origin** | Defaults to `https://api.imazeo.com`. Enter the origin only. |
| **Project ID** | Optional. Leave it blank to use the project associated with the key. |

To verify your credentials without processing a file, run **Project → Get Context**.
To create your first file, import the [QR workflow](workflows/01-qr-code.json),
attach your credentials, and run it. Open the `data` binary output to download the PNG.

## Resources and operations

| Resource                 | Operations                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| **Image**                | Upload, Get, Get Many, Download, Delete                                                      |
| **Transform**            | Create (owned image ID or public URL), Get, Get Many, Download, Delete                       |
| **QR Code**              | Generate (PNG or SVG)                                                                        |
| **Barcode**              | Generate (`code128`, `code39`, `ean13`, `ean8`, `upca`, `itf14`)                             |
| **PDF**                  | Info, Render, Merge, Extract                                                                 |
| **Conversion**           | Capabilities, Create (DOCX/XLSX/PPTX/website), Get, Get Many, Lookup, Cancel, Download, Save |
| **Dynamic QR**           | Capabilities, Create, Get, Get Many, Update, Analytics, Export Analytics                     |
| **Saved Artifact**       | Save, Get, Get Many, Download, Delete                                                        |
| **Output**               | Get Many, Summary                                                                            |
| **Credit**               | Quote                                                                                        |
| **Processing Operation** | Get, Lookup, Result                                                                          |
| **Project**              | Get Context                                                                                  |

Binary inputs and outputs use n8n binary properties. Multi-page PDF renders that return JSON with base64 pages are expanded into one item per page.

- **Transform → Create** keeps the source, result mode and format visible. Set dimensions, fit and quality in **Additional Options**.
- **Transform → Download** accepts **If-None-Match** in **Additional Options**. An unchanged result returns `notModified: true` without binary data.
- **PDF → Render** and **Extract** default to page 1. In **Additional Options**, enter **Pages** such as `2,5`, or set both range ends. **Render** also supports **All Pages**. Use one selection method per request.

## Conversion workflow

1. Use **Credit → Quote** with Request Body
   `{"kind":"website.capture","units":1}`.
2. Use **Conversion → Create**, choose **Website**, and enter a public HTTP(S)
   URL. Set Quote ID from the preceding item's `data.id` and supply a UUID v4
   Idempotency Key. Keep the key for recovery of that request.
3. Create returns the job in `data`. Use an n8n Wait node between bounded
   **Conversion → Get** checks. Stop on `failed` or `cancelled`; download or
   save only after `data.status` is `completed`.
4. **Download** returns binary property `data`. **Save** creates a private artifact.

DOCX, XLSX and PPTX creation uses an input binary property. Quote with
`docx.render`, `xlsx.render` or `pptx.render` and `units: 1`. **Query Options** under **Additional Options**
contains rendering fields such as `page`, `format` and `scale`, plus engine-specific
options. Capabilities reports enabled engines and limits. Get Many returns at
most 50 conversion jobs for the chosen engine. Lookup takes the original key.

## Dynamic QR and saved outputs

Dynamic QR creation takes `name`, `destination` and optional `analyticsEnabled`
in Request Body. Updates require `expectedRevision` and an idempotency key; they
can change the destination, analytics preference, QR options or status
(`active`, `paused`, `deleted`). Generate a QR using the returned `redirectUrl`
as content. Analytics and CSV export accept `days`, `device`, `browser`,
`country` and `bot` in Query Options. Counts cover retained scans. Keep scan
details and exports private.

QR and barcode generation support Transparent Background and a Design object.
Design fields include `schemaVersion: 1`, `templateVersion: 1` and `template`;
QR allows `classic`, `rounded`, `dots`, `label`, while barcode allows `classic`
and `label`. QR logos reference an owned project image using `logoImageId`.

Saved Artifact → Save takes binary media and Request Body fields `kind`,
`displayName`, `contentType`, and optional `requestSnapshot`/`sourceImageId`.
Kinds are `qr`, `barcode`, `pdf_render`, `pdf_merge`, `pdf_extract` and
`image_transform`. Save completed document/website jobs through Conversion → Save.
Get Many on artifacts, outputs and dynamic links returns `data` and pagination
`meta`. Set `page` and `limit` to select a page. Filter artifacts with `q` and
`kind`, outputs with `q` and `type`, and links with `search` and `status`.
Use `{"scope":"generated"}` in Query Options on **Output → Get Many** or
**Output → Summary** to exclude uploaded originals.

Synchronous media operations accept optional **Idempotency Key** and **Quote ID** fields under **Request Options**.
Inspect `replayEnabled` on a quote before relying on durable replay. Processing
Operation → Lookup takes `kind` and the original `key`; Result recovers retained
binary or structured JSON output. No mutation is retried automatically. Requests
refuse redirects so project credentials stay on the configured origin.

## Sample workflows

Importable examples in [`workflows/`](./workflows/):

1. [`01-qr-code.json`](./workflows/01-qr-code.json) — generate a PNG QR code
2. [`02-transform-url.json`](./workflows/02-transform-url.json) — transform a public image URL to WebP
3. [`03-upload-and-barcode.json`](./workflows/03-upload-and-barcode.json) — upload an image, then barcode the image ID

After import, attach your **Imazeo API** credentials on each Imazeo node.

## Errors and rate limits

API failures surface in n8n with the Imazeo error message when available, plus
hints for common cases (`401`, `403`, `429`). For a rate limit, use the delay in
`Retry-After` when present. For a processing request with an uncertain outcome,
check the operation or conversion by its original key before you submit again.

## Documentation

- [Imazeo API documentation](https://imazeo.com/docs/)
- [Project API keys](https://imazeo.com/docs/authentication/)
- [n8n community node installation](https://docs.n8n.io/integrations/community-nodes/installation/)
- [npm package](https://www.npmjs.com/package/@imazeo/n8n-nodes-imazeo)

## Development

```bash
npm install
npm run build
npm run lint
npm test
npm run dev
```

## Releases

Use the **Publish** workflow for a version tag. It has separate npm and JSR
jobs, so a failed job can be rerun independently. n8n installs the node from npm.

Before releasing, run `npm test`, `npm run build`, `npx @n8n/node-cli@latest lint`
and `npx @n8n/scan-community-package .`. The local scan checks the package before
publication. n8n checks npm provenance against the published release.

## License

[MIT](./LICENSE.md)
