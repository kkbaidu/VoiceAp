# ADR-0023: Keep photos in a private bucket, served by the API

- **Status:** Accepted. For now this replaces the direct uploads and CDN in [ADR-0011](0011-media-storage-and-cdn.md)
- **Date:** 2026-12-18
- **Deciders:** Founder

## Context
Photos were on the API's own disk. Many hosts wipe that disk on every update, and two servers can't share it.

## Decision
- Online, photos go in an **S3-compatible bucket** (`STORAGE_PROVIDER=s3`): Cloudflare R2, Amazon S3 and others. Development keeps the local disk.
- **The bucket is private.** Uploads and downloads still pass through the API, so a removed photo stops loading from us at once, and location data is stripped before anything is stored.
- Requests are signed with `aws4fetch`, a small library with no dependencies of its own, instead of the much larger AWS SDK.
- **A list of files to delete** (`files_to_delete`). Database triggers add a photo's files in the same step that deletes its record. A file leaves the list only once storage confirms; failures are tried again every 10 minutes. Before, an outage at the wrong moment could leave an "erased" photo in storage for good.
- Uploads go on the same list until they're recorded, so one that fails halfway is cleaned up too.
- `pnpm storage:test` checks a bucket: save, read, delete, and that strangers can't read it.

## Alternatives considered
- **Uploads straight to the bucket, served by a CDN (ADR-0011):** saves server traffic, but needs an upload worker and a way to purge removed photos everywhere. Worth it when photo traffic becomes a real cost.

## Consequences
- Every photo view passes through the API. Phones keep photos for an hour, which helps.
- **Keep file versioning off.** With it on, Amazon S3 keeps old copies of deleted photos, which breaks our promise to erase them.
- On Amazon S3 the key needs permission to list the bucket; without it, a missing photo looks like a refusal.
- Photos already on a disk aren't moved. There are none to move before launch.
- Nudity and violence are scanned since [ADR-0024](0024-scan-photos-ask-a-moderator.md); known child abuse images aren't matched yet.
