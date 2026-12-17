# ADR-0012: Managed PaaS hosting; region chosen by latency measured from Accra

- **Status:** Proposed
- **Date:** 2026-12-17

## Context
Users are in Accra. No major hyperscaler region is in Ghana itself. Candidate regions: Western Europe (London, Frankfurt, Paris), AWS af-south-1 (Cape Town), others. Network routes from Ghana often go via Europe, so a geographically closer African region is not automatically faster. Data protection law (Act 843) allows cross-border processing with appropriate safeguards and disclosure.

## Decision (proposed)
- Use a **managed platform** (Render, Railway, Fly.io, DigitalOcean App Platform or AWS App Runner/ECS) with **managed Postgres and Redis in the same region**.
- **Before choosing a region, measure** latency from several Accra networks (MTN, Telecel, AirtelTigo, campus Wi-Fi) to candidate regions; choose the lowest p50/p95.
- Put **Cloudflare** in front for TLS, CDN, WAF and DDoS protection (it has points of presence in/near West Africa).
- Document the data location and safeguards in the Privacy Policy.

## Consequences
- Positive: minimal ops work; good latency from evidence, not guesses.
- Negative: some vendor lock-in; migration later is possible since everything is standard containers + Postgres.
- To accept this ADR: record the latency measurements and the chosen provider/region here.
