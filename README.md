# Imazeo for n8n

[![Verified by n8n](https://img.shields.io/badge/n8n-verified-EA4B71)](https://n8n.io/integrations/imazeo/)
[![npm version](https://img.shields.io/npm/v/@imazeo/n8n-nodes-imazeo)](https://www.npmjs.com/package/@imazeo/n8n-nodes-imazeo)
[![JSR version](https://img.shields.io/jsr/v/@imazeo/n8n-nodes-imazeo)](https://jsr.io/@imazeo/n8n-nodes-imazeo)
[![CI](https://github.com/Imazeohq/imazeo-n8n-nodes/actions/workflows/ci.yml/badge.svg)](https://github.com/Imazeohq/imazeo-n8n-nodes/actions/workflows/ci.yml)
[![License](https://img.shields.io/npm/l/@imazeo/n8n-nodes-imazeo)](LICENSE.md)

Build n8n workflows for image transforms, PDFs, website captures, Office documents, QR codes and project files. The node uses a project API key and n8n's native binary fields.

[n8n integration guide](https://imazeo.com/docs/sdks/#n8n) · [Find Imazeo on n8n](https://n8n.io/integrations/imazeo/) · [API documentation](https://imazeo.com/docs/) · [Workflow examples](workflows/)

## Connect your first workflow

1. Open the node picker and search for **Imazeo**. If needed, ask an instance owner or admin to install the [verified community node](https://docs.n8n.io/integrations/community-nodes/installation-and-management/install-verified-community-nodes/). On self-hosted instances that allow [installation by package name](https://docs.n8n.io/integrations/community-nodes/installation/gui-install/), enter `@imazeo/n8n-nodes-imazeo`. n8n installs the npm package.
2. Create **Imazeo API** credentials. Copy a project key from the [customer portal](https://app.imazeo.com/). Leave **API Origin** at `https://api.imazeo.com` and **Project ID** empty to resolve the project from the key. A configured project ID must match the key.
3. Run **Project → Get Context**. Check `data.projectId` before sending files. This reads the authenticated context without processing media.
4. Import the [QR example](workflows/01-qr-code.json), select your credential on the Imazeo node and execute the workflow. Open **Binary → data** for the PNG.

## Choose an operation

For controls and examples that match your installed node, use the repository tag for that version.

| Resource | Use it for |
| --- | --- |
| **Image** | Upload an original from a binary field, list, inspect, download or delete it. Upload returns `_id` on the output item. |
| **Transform** | Resize, crop, trim, pad, optimize or convert an owned image or a public URL. Browse and download stored transformations. |
| **Create PDF** | Turn DOCX, XLSX, PPTX, HTML, a public website or an image into a PDF. Choose paper size, orientation, margins and an optional preview. |
| **PDF** | Read document info, render pages, extract pages, text or images, organize, merge, split, compress, flatten, repair, run OCR or convert to PDF/A. |
| **PDF Source** | Inspect metadata, form fields, thumbnails or a page image before editing. |
| **PDF Edit** | Change metadata, fill forms, crop or resize pages, number or watermark pages, redact content, protect or unlock a PDF. |
| **Conversion** | Render HTML directly to an image. For Office and website images, check capabilities, create a job, look it up, poll, cancel, save or download it. |
| **QR Code** and **Barcode** | Generate PNG or SVG. Barcode supports Code 128, Code 39, EAN-13, EAN-8, UPC-A and ITF-14. |
| **Dynamic QR** | Create and update redirect links, query capabilities, read analytics or export CSV. |
| **Saved Artifact** | Save a binary result to the project, list, inspect, download or delete it. |
| **Output** | Browse project media or get output counts. Set Query Options to `{"scope":"generated"}` to exclude originals. |
| **Credit** and **Processing Operation** | Quote a request, find it by its original key, get status or recover a retained result. |
| **Project** | Read the project and key IDs associated with the credential. |

## Importable examples

Each example starts manually and contains no credentials. Select **Imazeo API** on every Imazeo step. Processing uses your project's credits and available features.

| Workflow | Result | Project impact |
| --- | --- | --- |
| [Check project and count outputs](workflows/04-project-summary.json) | Generated output summary | Read only |
| [Generate a QR code](workflows/01-qr-code.json) | PNG in `data` | QR generation |
| [Resize a public image](workflows/02-transform-url.json) | 400 × 400 WebP | Remote fetch and ephemeral transform |
| [Upload an image and barcode its ID](workflows/03-upload-and-barcode.json) | Code 128 barcode | Stores the original and generates a barcode |
| [Create a printable checklist](workflows/05-html-to-pdf.json) | PDF and an optional PNG preview | Quotes and processes HTML in the same run |
| [Save a QR code](workflows/06-qr-to-artifact.json) | Artifact record in `data` | Generates a QR code and saves its PNG to the project |

## Files and item linking

Use the name of the incoming binary field, usually `data`. Multiple source PDFs or an image watermark must be separate binary fields **on one input item**. The node processes separate input items independently. Each returned item points back to its input.

- **PDF → Render** returns one item per page. Choose page numbers such as `2,5`, both range ends, or **All Pages** for up to the first ten pages. **Extract** returns one PDF containing the selection. Both default to page one.
- **Split** returns a PDF per part with `start` and `end`. **Extract Images** returns a PNG per embedded image, even when several come from the same page. **Extract Text** returns a UTF-8 text file.
- **Get Thumbnails** preserves page order. An unavailable thumbnail has `available: false` and no binary file. **Crop Preview** and **Redaction Preview** return a PNG and page information. Keep the original PDF on another branch for editing.
- With **Include Page Preview**, the PDF uses the chosen output field and the PNG uses `preview` when available. Check `pageCount` and, where supplied, `previewPageNumber`.
- **Transform → Download** accepts an ETag in **If-None-Match**. An unchanged file returns `notModified: true` without binary data.

## Build a document workflow

**Organize pages.** Put two PDFs in `cover` and `report`. Set **Input Binary Fields** to `cover,report` and **Page Layout** to `1:0,2/1:90,2/2:0`. This keeps the cover, rotates the report's first page clockwise and adds its second page unchanged. Use up to ten sources and 100 output entries.

**Fill a form.** Read **PDF Source → Get Form Fields**, then use the editable names and supported choices from `data.fields`. **PDF Edit → Fill Form** accepts a JSON array of changes. An unchecked checkbox uses boolean `false`. Omit unchanged fields. For metadata, adding an empty field clears its value.

**Crop or redact.** Coordinates run from 0 to 1000 across the displayed page, measured from the top left. A crop box of `50,100,950,900` keeps the middle 90% of the width and 80% of the height. Cropping changes visibility. Use **Redact** to remove content. This selection covers the top tenth of page one.

~~~json
[{"page":1,"left":0,"top":0,"right":1000,"bottom":100}]
~~~

**Create a PDF from Office files.** Use the document binary field. Choose source options such as a worksheet or slide number, then set PDF output options separately. For an image of a document page, use the conversion job flow below.

## Quotes, jobs and recovery

**Credit → Quote** accepts **Processing Options** or a JSON **Request Body** such as `{"kind":"website.capture","units":1}`. Explicit fields override the corresponding JSON values. Use one unit per request except for `pdf.render`, which uses the page count. Enable **Remote Image** for public URL sources of `image.transform` and `image.to-pdf`.

| Task | Quote kind |
| --- | --- |
| Office document to image | `docx.render`, `xlsx.render`, `pptx.render` |
| Office document to PDF | `docx.to-pdf`, `xlsx.to-pdf`, `pptx.to-pdf` |
| HTML or website to image | `html.capture`, `website.capture` |
| HTML or website to PDF | `pdf.html-to-pdf`, `pdf.website-to-pdf` |

1. For asynchronous **Conversion → Create**, choose the engine and provide a matching, unexpired **Quote ID** and a UUID v4 **Idempotency Key**. Keep the key for lookup. A quote returns `data.id`. Preserve or rejoin the source binary when the preceding step returns only JSON.
2. Use **Conversion → Get** with the returned job ID. Wait between checks and bound the number of attempts. Stop on `failed` or `cancelled`. Once `data.status` is `completed`, use **Download** for binary output or **Save** for a private artifact.
3. If submission was interrupted, use **Conversion → Lookup** with the original key. For synchronous requests with an idempotency key, use **Processing Operation → Lookup** with the kind and key. Check `replayEnabled` on the quote and `hasResult` on the operation before relying on recovery.

Synchronous processing accepts optional idempotency and quote IDs under **Request Options** or **Additional Options**. PDF source inspection sends a file immediately. A quote step alone does not pause a workflow for approval. Insert an approval or cost condition before processing when needed.

## Project records and privacy

**Saved Artifact → Save** accepts one binary field and an artifact kind. Display name and content type default to the input filename and MIME type. A saved password-protected PDF requires its password for validation. Keep credentials and passwords out of **Request Snapshot**. Use **Conversion → Save** for completed asynchronous jobs.

**Dynamic QR → Create** takes `name`, `destination` and an optional `analyticsEnabled` flag. Use `data.redirectUrl` as QR content. Updates require the current `expectedRevision` and a new idempotency key. Scan analytics and CSV export support `days`, `device`, `browser`, `country` and `bot` filters.

Processing transfers selected files, content and options to Imazeo. Use trusted expressions for document passwords. Masked fields can still be stored in workflow exports. Review execution retention before handling private files or scan data.

For a `401`, check the credential. For a `403`, check the project and plan. For a `429`, respect `Retry-After` when provided. The node refuses redirects and does not retry mutations automatically. Review n8n's retry settings before enabling automation.

[Authentication](https://imazeo.com/docs/authentication/) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE.md)
