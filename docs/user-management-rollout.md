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

## Deployment (after review)
1. Deploy Edge Function `portal-user-management` to Supabase project `nldoneixnuapuzpeeznl` with JWT verification enabled.
2. Ensure standard Supabase Edge Function environment variables are available: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
3. Do not expose the service-role key to browser code.
4. Publish the GitHub Pages branch only after the function is deployed and the test checklist passes.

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
