# Account-based multiplayer

Multiplayer uses the existing Wix member login, validated server-side against VentureEmpire's OAuth client/site. The Supabase edge endpoint rejects visitor tokens. Rooms and company revisions stay in Supabase; Wix solo saves are untouched. Each team member's Wix member ID, nickname and join date are persisted.

New shared companies start with £60,000 in headquarters. A private invite link or code grants immediate membership to a signed-in player, and each newly approved teammate adds £15,000 to the shared pot once. Existing members can reopen a company without another bonus. Only share the invite with trusted people. Previously pending members can reopen the invite to join directly. Deletion votes remain anonymous to teammates; the current rule is one Yes to delete. Private chat group invitations and moderation remain separate.

Return to joined teams from My multiplayer companies on any device. Existing company balances are preserved. Invite links store a pending invitation in session storage for up to 30 minutes during secure sign-in.

Deployment: apply the membership, private chat, deletion vote and direct invite migrations, deploy ve-team-account with verify_jwt=false (the function validates Wix access tokens itself before database access), and publish the updated frontend. Never grant anonymous or authenticated access to the service-only team RPC or put a service-role key in the public client.

## Expansion access

Approved teammates can use a pack while at least one approved member owns it. Owners may be offline. Access follows the company and never transfers to another account. A member who only borrows a pack cannot pass it to another team. Personal developer activations, test grants and V-Money are excluded.

The team RPC checks membership under the existing room lock. It returns teamRoom and teamPacks outside the save. The client keeps that list in memory, refreshes it on sync and discards it on disconnect. A disallowed change gets the last accepted revision back. Existing assets remain in the company. An active suspended branch can be left through Swap location. A corporate grant stays claimed even if the roster changes.

Deploy the expansion ownership migration before the team sharing migration. The latter contains the private guards and the service-only team RPC. Deploy ve-expansion-access with the existing Wix token verification. No payment function is required. To replay the database integration tests locally with PostgreSQL installed, run `VE_POSTGRES_TEST=1 node --test tests/team-packs.test.js` as a non-root user.
