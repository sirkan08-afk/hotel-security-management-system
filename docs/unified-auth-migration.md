# Security Portal – dual-project account management

## Current production projects (read-only inspection, 2026-12-10)
- Portal / WORK_PERMIT Supabase: `nldoneixnuapuzpeeznl`.
- Contractor Registration V8 Supabase: `aclsqitjruccxkzjtxbl`.
- Contractor data remains in its existing project: 265 `contractor_entries` rows and the private `contractor-private` Storage bucket (251 objects at inspection time).
- Existing Auth users and historical records are preserved. This feature does not migrate, delete, or rewrite Contractor data.

## Account behavior being implemented
- ADMIN enters one Employee Code / Username, display name, password, and role. No email field is shown.
- New accounts are created in both Auth projects:
  - Portal: `<employee-code>@patrol.com`
  - Contractor: `<employee-code>@contractor.com`
- The two Auth accounts use the same password at creation. Portal `patrol_profiles` and `user_roles` remain the Portal-side profile/authorization records.
- The existing Portal login screen is unchanged. Existing legacy Contractor email mappings remain supported; new codes use the generated `@contractor.com` alias.
- The Contractor V8 User ID login screen is unchanged; new IDs resolve to the generated Contractor alias.

## Disable and delete rules
- Disable: ban both Auth users and set the Portal profile plus employee-code registry to `disabled`.
- Enable: unban both Auth users and set the profile plus registry to `active`.
- Delete: this is a protected soft-delete, not a physical Auth/database deletion. Both Auth users are banned, the Portal profile is marked inactive, and the registry is marked `deleted`.
- The employee-code registry has a primary key on `employee_code`. Codes are never removed from the registry after a successful account has been created; a deleted code such as `7008` can never be registered again.
- Existing transaction rows, Contractor records, and storage images are retained. The deleted profile/Auth identity is retained to preserve historical references.
- The last active ADMIN cannot be disabled, deleted, or demoted; an ADMIN cannot disable/delete their own currently signed-in account.
- If the matching Contractor Auth user cannot be found, the operation is rejected before changing either project rather than silently leaving one side out of sync.

## Required server configuration before deployment
The Portal Edge Function `portal-user-management` needs server-side access to the Contractor Auth Admin API. Configure these secrets in the Portal Supabase project (Project Settings / Edge Functions / Secrets):
- `CONTRACTOR_SUPABASE_URL=https://aclsqitjruccxkzjtxbl.supabase.co`
- `CONTRACTOR_SUPABASE_SERVICE_ROLE_KEY=<service_role key from the Contractor project>`

Never put the service-role key in browser code or send it in chat. The Edge Function reads it server-side only.

## Rollout gates
1. Review and apply `supabase/migrations/20261210190000_employee_code_registry.sql` to the Portal project. It creates the private registry and reserves all current Portal employee codes before any new code can be created.
2. Configure the two Contractor secrets above in the Portal project.
3. Deploy the updated `portal-user-management` Edge Function with JWT verification enabled.
4. Run authenticated Admin tests: create a new test code, verify both Auth aliases/passwords, login to Portal and Contractor, edit name/role, reset password in both, disable/enable both, soft-delete, and verify the deleted code is rejected.
5. Verify legacy users and all Portal modules. Keep this PR in Draft until these checks pass.

## Deployment status
- All code changes in this PR are on `feature/user-management` only.
- The PR is not merged. Production `main`, both live databases, and the deployed Edge Function have not been changed by these code edits.
- The migration file is staged in GitHub but has not been applied. The required Contractor service-role secret has not been configured. No end-to-end account test has been run.
