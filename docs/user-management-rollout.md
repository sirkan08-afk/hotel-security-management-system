# User Management – rollout notes

## Scope
- Isolated implementation on `feature/user-management`.
- Portal login remains Supabase Auth in project `nldoneixnuapuzpeeznl`.
- Contractor Registration uses a separate Supabase project and its Auth flow is not modified.
- Edge Function `portal-user-management` is deployed and ACTIVE (version 2); the revised UI remains on this branch and is not live on production `main`.

## Account model
- New Portal usernames create Auth emails as `<username>@patrol.com`.
- Editing an existing username preserves that account's current email domain. The Portal login accepts either a username (mapped to `@patrol.com`) or a full email address for legacy accounts.
- Employee Code is a separate required field for new accounts and must be unique. It is locked when editing existing accounts to preserve Patrol references.
- Roles map to `patrol_profiles.role` (`admin` / `guard`) and `user_roles.role` (`ADMIN` / `SECURITY`).
- Disabled accounts are marked `patrol_profiles.active = false` and banned through Supabase Auth.

## Contractor Registration limitation
Creating a Portal account does not create an account in the separate Contractor Registration Supabase project. A new user needs a separately provisioned Contractor account before using that module. Existing account mappings are unchanged.

## Deployment and security
- Edge Function `portal-user-management` is deployed to `nldoneixnuapuzpeeznl` with JWT verification enabled.
- The function independently validates the caller JWT and requires an active Admin profile.
- Service-role credentials remain server-side and are not included in browser code.
- The current Admin cannot disable or demote itself. The last active Admin cannot be demoted or disabled.
- Disabled users are rejected at login and session restoration. Existing sessions may remain usable until their access token expires; this is not guaranteed instant remote logout.

## Verification
- Database schema checked: `patrol_profiles.employee_code` is UNIQUE; profile role values are `admin` / `guard`; `user_roles` supports `ADMIN` / `SECURITY`.
- Existing records were reviewed in aggregate; no existing user records were changed.
- A live authenticated Admin session is required to test list/create/edit/password/disable/enable end-to-end. These privileged actions have not been claimed as passed. The browser scripts passed JavaScript syntax compilation, and the Edge Function deployed successfully as version 2.

## Before production
1. Test all Admin actions with an authenticated Admin account.
2. Confirm separate Contractor account provisioning for new users.
3. Smoke-test Contractor, Work Permit, Patrol, CCTV, Logbook and Employee Vehicle Registration.
4. Merge to `main` only after those checks pass.
