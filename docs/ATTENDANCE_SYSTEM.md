# Attendance System

## Features
- Admin/coordinator creates sessions with time window, location, radius, QR token, and attendance code.
- Members check in only when session is open.
- Supports GPS verification, attendance code, and QR token (token-based).
- Manual attendance updates by admin/coordinator.
- Duplicate check-in prevention (unique session+user).
- CSV export and summary stats.

## Check-in Flow
1. Admin creates session (`POST /attendance/sessions`).
2. Admin opens session (`POST /attendance/sessions/{id}/open`).
3. Member opens dashboard attendance page.
4. For GPS: browser requests location permission at check-in time only.
5. Frontend submits check-in (`POST /attendance/sessions/{id}/check-in`).
6. Backend validates:
   - session exists and is open
   - within session time window
   - no duplicate record
   - QR/code match (if provided)
   - haversine distance within radius (if geo configured)
7. Record saved as `present` or `late` (>10 min after start).
8. Notification and audit log created.

## Privacy & Security
- Location requested only during check-in action.
- No continuous tracking.
- Member location is not exposed to other members.
- Only necessary check-in location/distance stored for verification.
- Manual corrections are audited.

## Admin Operations
- Open/close session
- View records
- Manual mark present/late/absent
- Export CSV report (`GET /attendance/sessions/{id}/export`)

## Limitations / Next Improvements
- Add QR image rendering in UI (token already generated).
- Add geofence map preview for admins.
- Add configurable late threshold and grace period per session.
- Add signed attendance URLs/rotating QR codes for higher security.
