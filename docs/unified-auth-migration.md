# Unified Security Platform – migration work plan

## Goal
Consolidate the Contractor Registration V8 source into the existing Hotel Security Management System repository and move all applications to one Portal Supabase Auth identity. ADMIN manages accounts centrally. Display names are snapshotted on each new record so historical reports keep the name recorded at transaction time while new reports use the current profile name.

## Production systems discovered (read-only inspection, 2026-12-10)
- Portal repository: `sirkan08-afk/hotel-security-management-system`.
- Contractor source repository: `sirkan08-afk/Contactor-visitor`, app under `v8/`.
- Portal Supabase: `WORK_PERMIT` (`nldoneixnuapuzpeeznl`), ACTIVE_HEALTHY.
- Contractor Supabase: `contractor-visitor-v8` (`aclsqitjruccxkzjtxbl`), ACTIVE_HEALTHY.
- Portal currently has 5 Auth users and 5 `patrol_profiles`.
- Contractor currently has 4 Auth users, 265 `contractor_entries`, and one private Storage bucket `contractor-private` containing 251 objects.
- Every existing Contractor entry has a non-null `created_by` UUID.
- No production data or Auth accounts were modified during this inspection.

## Target architecture
- Portal Supabase remains the canonical Auth project.
- `patrol_profiles` remains the canonical staff profile source (employee code, display name, role, active status); Auth email is the canonical login identity.
- Contractor Registration uses the same Portal Auth session and the same ADMIN account manager.
- Contractor records and private image storage must be migrated to the canonical project (or accessed through a separately secured server-side bridge). A Portal JWT cannot directly authorize requests to the old Contractor Supabase project.
- Keep the current Contractor project intact until row counts, image access, report exports, and sign-in are verified on the target.
- Do not delete the old Contractor project, old Auth users, or old Storage bucket as part of the initial rollout.

## Display-name snapshot rule
For every newly created report/event row, persist both the stable Auth user UUID and the display name at write time. Do not render historical report names by joining to the current profile name.
Known Portal tables that already have useful snapshots:
- `cctv_inspections.inspector_name`, `inspector_code`
- `cctv_nvr_recording_periods.created_by_name`
- `cctv_recording_incidents.reported_by_name`
- `employee_vehicle_registrations.reviewer_name`

Portal tables requiring review/addition of actor-name snapshots include:
- `patrol_logs.guard_id` → `guard_display_name` (and optionally employee code)
- `patrol_day_plans.configured_by` → `configured_by_name`
- `work_permits.created_by` → `created_by_display_name`
- `work_permit_approvals.actor_id` → `actor_display_name`
- `work_permit_department_approvals.actor_id` → `actor_display_name`
- `work_permit_checklists.inspector_id` → `inspector_name`
- `work_permit_inspection_photos.uploaded_by` → `uploaded_by_name`
- `line_security_messages.reviewed_by` → `reviewed_by_name`
- Contractor `contractor_entries.created_by` → `created_by_name`

## Historical-data limitation
Existing Portal rows in several tables and all 265 Contractor rows have actor UUIDs but do not all have a stored display-name snapshot. For those old rows, the exact name as it appeared at the time cannot be reconstructed if a profile was renamed in the past. During migration, backfill the best available historical name from the source profile/Auth metadata, record that it is a legacy backfill, and never overwrite it afterwards. All new rows must snapshot the display name at creation.

## Account migration requirements
1. Build a non-destructive mapping between the 4 Contractor Auth users and canonical Portal Auth users by verified email/account identity; do not merge accounts solely because their display names match.
2. Preserve existing Portal accounts and employee codes. Do not automatically remove legacy accounts such as ADMIN001-OLD.
3. Where an account has no safe match, stage it for ADMIN review rather than creating a duplicate or silently changing its email.
4. Use a single ADMIN interface to create users, change login email/username, set display name, role, password, and active state.
5. Protect the last active ADMIN and prevent self-lockout.

## Rollout gates
- This branch contains a source copy only; the copied Contractor page still points to its original Supabase project and retains its original sign-in screen. It is not yet wired to shared Auth and must not be published as an integrated module.
- Next implementation: adapt Contractor front end to Portal Auth, migrate table and Storage data using a controlled server-side migration, add RLS policies, then add immutable name snapshots.
- Validate all modules (Contractor, Work Permit, Patrol, CCTV, Logbook, Employee Vehicle Registration) before merging to production.
- Do not change GitHub Pages production or either live database until the migration and authenticated end-to-end tests pass.
