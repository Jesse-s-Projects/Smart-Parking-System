---
title: 'API Reference'
hide_description: true
hide_button: true
compact: true
---
[Back to Main Page](index)

Document Version 1.1

#### API Reference created with assistance from generative AI

### Basic Info

* Local API address is `http://localhost:5000`.
* Send JSON for request bodies. Send floor images as raw PNG, JPEG, or WebP bytes.
* Use UUIDs for record IDs and integer cents for fees. A `204` response has no body.

### Health Check

| Route | Access | Input | Result |
| --- | --- | --- | --- |
| `GET /api/health` | Public | None | `200` with `status`, `database`, `hourlyRateCents`, and `holdMinutes` |

### Accounts

| Route | Access | Input | Result |
| --- | --- | --- | --- |
| `GET /api/auth/me` | Signed in | None | `200` current account |
| `POST /api/auth/register` | Public | `email`, `password`, `first_name`, `last_name`, `phone` | `201` account and session cookie |
| `POST /api/auth/login` | Public | `email`, `password` | `200` account and session cookie |
| `POST /api/auth/logout` | Public | None | `204`, clears the session cookie |
| `PATCH /api/auth/profile` | Signed in | `phone` | `200` with the updated account |

* Sign-in and registration set the `parksmart_session` cookie. Send it on signed-in requests. Logout clears the cookie.

### Floors

| Route | Access | Input | Result |
| --- | --- | --- | --- |
| `GET /api/floors` | Signed in | None | `200` with active floors and their facility names and image availability |
| `GET /api/floors/:id/image` | Signed in | Floor UUID | `200` with the stored image and its media type |
| `GET /api/parking-spots` | Signed in | None | `200` with bookable spaces for drivers or all active spaces for admins |

### Vehicles

| Route | Access | Input | Result |
| --- | --- | --- | --- |
| `GET /api/vehicles` | Signed in | None | `200` with the account’s vehicles |
| `POST /api/vehicles` | Signed in | Vehicle details | `201` with the vehicle |
| `PATCH /api/vehicles/:id` | Signed in | Vehicle UUID and vehicle details | `200` with the updated vehicle |
| `DELETE /api/vehicles/:id` | Signed in | Vehicle UUID | `204` removes it from the account |

* Use `license_plate`, `state`, `make`, and `model` for vehicle details. `year` and `color` are optional. Floor images are returned as files.

### Reservations and Kiosk

| Route | Access | Input | Result |
| --- | --- | --- | --- |
| `GET /api/reservations` | Signed in | None | `200` with up to 100 recent activity records for the signed-in user |
| `POST /api/reservations` | Signed in | `spotId`, `vehicleId` | `201` with `reservation_id`, `kiosk_code`, `expires_at`, `status`, and `space_number` |
| `POST /api/sessions/:id/feedback` | Signed in | Session UUID, integer `rating` from 1 to 5, optional `comment` up to 1,000 characters | `200` with saved `rating` and `comment` |
| `GET /api/kiosk/availability` | Public | None | `200` with `hourlyRateCents` and an array of bookable `spaces` |
| `POST /api/kiosk/walk-in` | Public | `spotId`, `plate`, two-letter `state`, `phone` | `201` with `code`, bay and floor labels, plate, status, arrival time, and hourly rate |
| `POST /api/kiosk/lookup` | Ticket code | `code` | `200` with ticket and session details, fee estimate, and hourly rate |
| `POST /api/kiosk/check-in` | Ticket code | `code` for a live advance reservation | `200` with `arrival_time` and `status` |
| `POST /api/kiosk/check-out` | Ticket code | `code` for an active session | `200` with `arrival_time`, `departure_time`, `fee_cents`, `status`, `demo_paid_at`, and `duration_seconds` |

* An online booking needs a saved vehicle and an account phone number. Kiosk ticket actions use a 12-character parking code.

### Admin Spaces and Floors

All routes in this section require an administrator.

| Route | Input | Result |
| --- | --- | --- |
| `POST /api/admin/floors/:id/spaces` | Floor UUID, `number`, `type` | `201` with `id`, `space_number`, and `type` |
| `DELETE /api/admin/spots/:id` | Space UUID | `204` after retirement. Repeating the operation for the same retired bay also returns `204`. |
| `PUT /api/admin/floors/:id/image` | Floor UUID and raw PNG, JPEG, or WebP bytes up to 5 MB | `204`. Uploading replaces the old image and clears marker positions for that floor. |
| `PUT /api/admin/floors/:id/markers` | Floor UUID and a JSON object with a `markers` array | `204` saves the changes together |
| `PATCH /api/admin/spots/:id/position` | Space UUID, numeric `x` and `y` from 0 to 100, and a floor with a layout | `204` after repositioning a single marker |
| `PATCH /api/admin/spots/:id/block` | Space UUID and Boolean `blocked` | `204` after updating maintenance availability |

* A marker item uses `id` plus any changes to `type`, `status`, or both `x` and `y`. Marker coordinates are percentages from 0 to 100. Status can be `available` or `blocked`. Space types are `standard`, `accessible`, `ev`, and `compact`.

### Admin Reports

All routes in this section require an administrator.

| Route | Input | Result |
| --- | --- | --- |
| `GET /api/admin/dashboard` | Optional `month=YYYY-MM` and `plate` query parameters | `200` with `report`, `sessions`, and `vehicles`. Month defaults to the current UTC month. The plate filter applies to vehicle rows. |
| `GET /api/admin/reports` | Query `kind`, `start=YYYY-MM-DD`, and `end=YYYY-MM-DD` | `200` with daily aggregates for the inclusive UTC date range |
| `GET /api/admin/reports/csv` | Query `kind` and `month=YYYY-MM` | `200` monthly CSV |
| `GET /api/admin/reports/email` | None | `200` with Boolean `enabled` |
| `POST /api/admin/reports/email` | JSON `month` and `recipient` | `204` sends three CSVs to the mail server |

* Use `Sessions`, `Financial`, or `Feedback` for kind. Dates use UTC. Report email needs server mail settings.

### Common Errors

* `400` means a request field is missing or invalid.
* `401` means sign-in is required or the credentials were incorrect.
* `403` means access was denied.
* `404` means the record or route was not found.
* `409` means the request conflicts with a current booking, open session, or existing record.
* `413` means the request was too large.
* `500` means the server could not complete the request.
* Report email can return `502` if sending failed or `503` if email is disabled.

Error responses include an `error` message.