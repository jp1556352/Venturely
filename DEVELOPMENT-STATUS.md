# Development status — 26 December 2026

- Production source baseline: 8d0b518a3cb72e93e8c6623d88986f07f6e903c2.
- The five outstanding regression failures are resolved: two AI tests now cover rival learning, price response, market share and the deliberate removal of a blanket demand penalty; the location test covers mirrored catalogue and independent stock/staff; two current cooperative tests exercise solo isolation, join capital and revision conflicts. Legacy turn logic retains its own tests.
- Live database verification used synthetic team identities in a rolled-back subtransaction: non-member rejection, single £15,000 join grant, optimistic revision conflict and cleanup passed.
- Live migration 20261226100528 restricted developer permission reads to the owner, excluded anonymous sessions, and preserved read-only client privileges. Verified with role-scoped tests.
- Developer test cash validates the session and target before and after permission checks; failed saves roll back changes and backups. The separate dual-session server-side developer-access candidate is not in this release: staged verification and explicit account binding are still required before client cutover.
- Private team/chat tables are inaccessible directly to client roles. Privileged team/chat RPCs are service-only. Supabase's leaked-password protection requires Pro or above; no plan change made. Full server-authoritative simulation integrity and authenticated browser end-to-end verification remain future work. Public purchases remain disabled.

## Information and expansion store
- Reviewed production commit 9966c5fc40ece6aa977ab46c76bf024e5e2d8052. Updated Overview and Extra features to cover the shipped sidebar features, all three modes, industry perks, rates and expansion scope. Distinguishes playable base features from developer previews and planned functionality.
- Dedicated Expansion Store retains expansions.html and lists all eleven planned prices (from the existing catalogue), 101 continental locations, and disabled Coming Soon controls. The game sidebar opens it separately to preserve active play. No checkout, payment, entitlement, backend or expansion-branch configuration changed.
- Local Node suite: 150/150 passing.

## V-Money store preview and pricing
- Based on production commit a9902480e2381d3f2288a06ad20740b90d46483f. Corporate Empire's planned public price is now £10.00, with its existing £100,000 grant unchanged. A separate Coming Soon card lists £100,000 in V-Money for £10.00.
- All twelve store controls remain disabled. No checkout, payments, backend pricing, balances, entitlements, saves or expansion branches changed.
- Local Node suite: 151/151 passing; HTML validation confirmed unique IDs and twelve disabled buttons.

## V-Money bundle range
- Based on production commit 3079c718fe864ed9a84589fed4960e0e0b684e2a. The previously proposed bundle preview was restored to the earlier release pending owner review. The owner has now approved nine V-Money amounts from £15,000 to £5 million, priced £3.00, £3.50, £7.00, £10.00, £15.00, £25.00, £50.00, £75.00 and £90.00 in ascending bundle order.
- All twenty store purchase controls are disabled. No checkout, payment, backend, entitlement or balance logic changed. Corporate Empire's £10.00 planned price remains unchanged.
- Local Node suite: 151/151 passing; HTML validation confirmed unique IDs and all twenty disabled purchase controls.

## Continental planned pricing
- Based on production commit 46ddee178998833351ccc5542de548938f34c509. Asia (20 cities) and North America (18 cities) have each doubled from £1.99 to £3.98 in public planned pricing and the shared display catalogue. All other prices, the nine V-Money previews and all disabled Coming Soon controls remain unchanged.
- No checkout, payment, backend pricing, entitlements, saves or expansion branches changed. Local Node suite: 151/151 passing.

## Proportional continental pricing
- Based on production commit 9e013772da2cf335ad3e2457a8070e097e1dfc75. Owner approved the calculated continental prices using £1.99 per ten city/polar locations (nearest penny): Europe £1.99, Asia £3.98, North America £3.58, South America £2.39, Africa £3.18, Oceania £2.59, Antarctica £2.39. Total £20.10.
- The eleven expansion and nine V-Money Coming Soon controls remain disabled, all other prices unchanged. No checkout, payments, backend pricing, entitlements, saves or expansion branches changed.
- Local Node suite: 151/151 passing, including checks for every proportional price and catalogue/store consistency.

## Career Mode · 26 December 2026

- Based on 13cf1566fd886b024d9d1fbed1c3de9b87fb5e75. See CAREERS.md for the comparison, retained catalogue and limitations. Store purchases remain disabled.
- Node 24 passed 157/157 tests, including six new tests. The screen harness uses mocked membership and permissions for access expiry, reload and sign-out.
- Outstanding checks include real browser layouts, live account and co-op sessions. Local Chromium lacked its executable. No backend migrations.

## Mobile web app
Based on 4f657a3. Local Node 24 passed 158 tests. Practice now persists separately on the device. The hosted Chrome test runs in Actions. Pending browser verification and deployment. Linked cloud saves retain the Wix timestamp check. Offline account startup may require reopening online. Paid packs still require online verification. Physical Android and iOS installation remains unverified.

## Multiplayer expansion sharing · 26 December 2026

- Staged at 53933c400f5a802864097e95822763aaafd65f58 against 4f657a3, then reapplied to the mobile/offline release fac1f516. Service worker shell v2 includes the updated game scripts. Team access remains online only.
- The private database resolves distinct verified purchases for approved members of one room on every fetch and save. No purchase or test grant is issued. Borrowed packs stay out of the personal endpoint, Regular, Practice, offline cache and other teams. The last owner's departure pauses affected activity while retaining assets. Corporate Empire retains one claim per company.
- Supabase applied the prerequisite ownership schema (20261226151719), private guards (20261226161945) and team RPC (20261226172152). Verified the deployed RPC against the tested source, service-only grants, personal endpoint deployment and read-only allow/deny checks. All 11 packs are planned. No checkout changes.
- Staging ran 162/162 tests including real disposable PostgreSQL with synthetic rooms and the game UI harness. In production, the full fixture rerun lost its tool connection. Separate checks found zero ownership or test rows. No live two-player browser run. The service verifies access and protected state changes, not every economic calculation in the simulator.
