# User Management – rollout notes

## Scope
- Isolated implementation on `feature/user-management`.
- Portal login remains Supabase Auth in project `nldoneixnuapuzpeeznl`.
- Existing Contractor Registration Supabase project and authentication flow are not modified.
- No production Edge Function has been deployed by this change.

## Files
- `user-management.html`: Admin-only account management UI, loaded inside the existing Portal iframe.
- `supabase/functions/portal-user-management/index.ts`: Edge Function source.
- `index.html`: adds the User Management navigation item; validates profile active status; hides the navigation item for non-admin profiles.

## Account model
- Username maps to the Auth email local-part: `<username>@patrol.com`.
- Existing `employee_code` is retained when an existing user's username/email is changed, preserving references used by Patrol and Contractor integrations.
- New accounts initialize `employee_code` from the initial username.
- Roles map to `patrol_profiles.role` (`admin` / `guard`) and `user_roles.role` (`ADMIN` / `SECURITY`).
- Disabled users are marked `patrol_profiles.active = false` and banned through Supabase Auth.

## Deployment status
- Edge Function `portal-user-management` has been deployed to Supabase project `nldoneixnuapuzpeeznl` with JWT verification enabled.
- Supabase reports the function status as ACTIVE, version 1.
- The GitHub Pages UI remains isolated on `feature/user-management`; it is not live on the production `main` branch yet.
- The function uses standard Supabase Edge Function environment variables (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`). The service-role key is only read server-side and is not included in browser code.

## Publish after review
1. Complete the test checklist with an authenticated Admin session.
2. Confirm the new-account Contractor access limitation is acceptable or implement a separate, coordinated account provisioner for the Contractor Supabase project.
3. Merge the pull request to `main` only after the tests pass.

## Test checklist
- Existing ADMIN001 can still log in and use the existing Portal modules.
- SEC001, SEC002, SEC003 can still log in; User Management navigation is hidden.
- Admin can list users, create a Security account, create an Admin account, edit name/username/role, reset password, disable and re-enable an account.
- Disabled user cannot establish or restore a Portal session.
- The current admin cannot disable itself or remove its own admin role.
- The last active Admin cannot be demoted or disabled.
- Existing Contractor Registration login remains unchanged.
- Contractor, Work Permit, Patrol, CCTV, Logbook and Employee Vehicle Registration are smoke-tested before production rollout.

## Important limitation
The existing Admin/Guard role values are preserved and synchronized in the existing profile/role tables. This first release does not redesign permissions inside the individual embedded applications.
