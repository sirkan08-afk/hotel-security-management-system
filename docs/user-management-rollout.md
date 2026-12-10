# User Management – rollout notes

## Scope and current state
- Implementation is isolated on `feature/user-management`; PR #9 remains a draft and is not merged to production `main`.
- Portal Auth project: `nldoneixnuapuzpeeznl`.
- Contractor Registration Auth project: `aclsqitjruccxkzjtxbl`.
- Production `main` and existing Contractor data/storage have not been changed.
- The additive `employee_code_registry` migration has now been applied to the Portal database. Verification found 5 reserved employee codes seeded from the existing 5 Portal profiles.
- The revised `portal-user-management` Edge Function is deployed to the Portal project as version 6 with JWT verification enabled.
- The user confirmed that the Contractor service-role secret was saved in the Portal project. Secret values are never read back or exposed in GitHub/chat.
- The live Contractor Registration URL in the Portal points to the separate `sirkan08-afk/contractor-app-` repository, not the module copy in this repository. Its matching login change is prepared separately in Draft PR #1: https://github.com/sirkan08-afk/contractor-app-/pull/1.

## Account model
- Admin enters one employee code / username and one password.
- Portal Auth alias: `<code>@patrol.com`.
- Contractor Auth alias: `<code>@contractor.com`.
- Legacy Contractor aliases for ADMIN001 and SEC001–SEC003 remain mapped to their existing `@contractor.local` addresses.
- New employee codes are permanently reserved in `employee_code_registry`; a deleted code cannot be reused.
- Disable and enable operations are intended to update both Auth projects and the Portal profile.
- Delete is a soft-delete: both Auth users are banned, the Portal profile is made inactive, and the code registry is marked `deleted`. Auth identities and historical records are retained.
- Contractor entries and Storage objects are not migrated or deleted.
- Existing login screens are intentionally unchanged.

## Required server configuration
Before deploying the revised Edge Function, configure these secrets in the Portal Supabase project (`nldoneixnuapuzpeeznl`) under Edge Functions → Secrets:
- `CONTRACTOR_SUPABASE_URL=https://aclsqitjruccxkzjtxbl.supabase.co`
- `CONTRACTOR_SUPABASE_SERVICE_ROLE_KEY` = the service-role key from the Contractor project.

The Contractor service-role key must remain server-side. Never place it in browser code, GitHub, or chat. The available connected Supabase actions do not expose a secret-management operation, so an authorized project administrator must add this secret in the Supabase Dashboard.

## Security controls
- Edge Function JWT verification must remain enabled.
- The function validates the caller JWT and requires an active Portal Admin profile.
- Self-disable/delete and removal of the last active Admin are blocked.
- The registry is protected by RLS; only `service_role` receives table privileges.
- Existing sessions may remain usable until their access token expires; banning an Auth user is not a guarantee of instant remote logout.

## Verification completed
- Portal project and Contractor project both report `ACTIVE_HEALTHY`.
- No duplicate employee codes were found in `patrol_profiles` before migration.
- Migration applied successfully; registry verification returned 5 reserved codes (5 active, 0 disabled, 0 deleted).
- Browser JavaScript syntax checks passed in the previous implementation pass.
- No authenticated end-to-end tests of dual-project create, edit, password reset, disable, enable, or soft-delete have been completed.

## Remaining rollout gates
1. Add the Contractor service-role secret in the Portal Supabase Dashboard.
2. Deploy the revised `portal-user-management` Edge Function with JWT verification enabled.
3. Test create/login on both apps, edit, password reset, disable/enable, soft-delete, and permanent code reservation using a dedicated test code.
4. Confirm all four legacy Contractor accounts still sign in.
5. Smoke-test Contractor Registration, Work Permit, Patrol, CCTV, Logbook, and Employee Vehicle Registration.
6. Mark PR #9 ready and merge only after the tests pass.
