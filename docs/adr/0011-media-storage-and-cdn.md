# ADR-0011: Direct-to-object-storage uploads with CDN delivery

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
Images are the bulk of bandwidth. Students pay for mobile data. Routing uploads through API servers wastes server capacity.

## Decision
- Client compresses images (max ~1600 px, WebP), requests a **presigned upload URL**, uploads **directly** to object storage (**Cloudflare R2**, chosen for zero egress fees; S3 is the alternative).
- A worker validates the file type, strips EXIF/GPS metadata, scans for unsafe content, and creates size variants (thumbnail, feed, full) plus a blurhash placeholder.
- Media served through the **CDN** with long cache lifetimes; feeds load small variants first.

## Consequences
- Positive: cheap bandwidth, fast loads, API servers stay light, privacy protected by metadata stripping.
- Negative: media status lifecycle (uploading → processing → ready/blocked) adds client complexity.

## As built (December 2026)
For the MVP, uploads go **through the API**, which processes them at once and keeps them on local disk behind a small `Storage` interface (`apps/api/src/lib/storage.ts`). Before launch:
- ~~Add an R2/S3 version of `Storage`.~~ Done ([ADR-0023](0023-private-bucket-for-photos.md)). Presigned direct uploads and a worker can wait until photo traffic costs real money.
- Keep the rule that photos on removed voices stop loading: purge them from the CDN, or keep its cache time short.
- Add safety scanning, including matching against known child abuse images (docs/08). Nudity and violence are scanned since [ADR-0024](0024-scan-photos-ask-a-moderator.md); known child abuse images aren't matched yet.
