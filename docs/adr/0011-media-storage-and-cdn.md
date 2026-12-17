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
