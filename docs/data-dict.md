---
title: 'Data Dictionary'
hide_description: true
hide_button: true
compact: true
---
[Back to Main Page](index)

Document Version 1.1

### Universal Conventions

1. UUID for primary keys
2. TIMESTAMPTZ instead of TIMESTAMP
3. Lowercase `snake_case` for names

### Dictionary Contents

#### users

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| user_id | UUID | Primary Key, generated | Unique user identifier |
| email | VARCHAR (100) | Unique | User email/login |
| password_hash | TEXT | n/a | Salted password hash |
| first_name | VARCHAR (100) | n/a | First name |
| last_name | VARCHAR (100) | n/a | Last Name |
| role | VARCHAR(20) | n/a | user or admin |
| phone | VARCHAR(16) | Optional | Account phone number |
| created_at | TIMESTAMPTZ | n/a | Account creation time |
| updated_at | TIMESTAMPTZ | n/a | Time last updated |

#### vehicle

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| vehicle_id | UUID | Primary Key, generated | Unique vehicle identifier |
| user_id | UUID | Optional foreign key | Account owner, if set |
| license_plate | VARCHAR(20) | n/a | License plate number |
| state | VARCHAR(20) | n/a | State of vehicle registration |
| make | VARCHAR(50) | Required for registered vehicles | Manufacturer |
| model | VARCHAR(50) | Required for registered vehicles | Model |
| year | SMALLINT | Between 1900 and 2100 | Model year |
| color | VARCHAR(50) | n/a | Color |
| created_at | TIMESTAMPTZ | n/a | Registration time |

#### parking_facility

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| facility_id | UUID | Primary Key, generated | Unique facility identifier |
| name | VARCHAR (100) | n/a | Facility name |
| address | TEXT | n/a | Street address |
| latitude | NUMERIC(9,6) | -90 - 90 | Geographic latitude |
| longitude | NUMERIC(9,6) | -180 - 180 | Geographic longitude |
| is_active | BOOLEAN | n/a | Facility status |

#### parking_floor

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| floor_id | UUID | Primary Key, generated | Unique floor identifier |
| facility_id | UUID | Foreign Key, parking_facility.facility_id | Parent facility |
| name | VARCHAR (100) | n/a | Floor name |
| floor_number | INTEGER | n/a | Floor number/level |
| map_reference | TEXT | Optional | Older map reference |
| layout_image | BYTEA | Optional | Uploaded floor image |
| layout_content_type | TEXT | Optional | Image media type |
| is_active | BOOLEAN | n/a | Floor status |

#### parking_space

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| space_id | UUID | Primary Key, generated | Unique space identifier |
| floor_id | UUID | Foreign Key, parking_floor.floor_id | Parent floor |
| space_number | VARCHAR(20) | n/a | Human-readable identifier |
| space_type | VARCHAR(20) | n/a | Type of space |
| is_active | BOOLEAN | n/a | False when the space is retired |
| is_blocked | BOOLEAN | Default false | Temporary block |
| map_x | NUMERIC(6,3) | Optional, 0 to 100 | Marker position from the left |
| map_y | NUMERIC(6,3) | Optional, 0 to 100 | Marker position from the top |

#### parking_session

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| session_id | UUID | Primary Key, generated | Unique session identifier |
| user_id | UUID | Optional foreign key | Session user, if signed in |
| vehicle_id | UUID | Foreign Key, vehicle.vehicle_id | Session vehicle |
| space_id | UUID | Foreign Key, parking_space.space_id | Session space |
| arrival_time | TIMESTAMPTZ | n/a | Entry time |
| departure_time | TIMESTAMPTZ | n/a | Exit time |
| status | VARCHAR(20) | n/a | Session state |
| created_at | TIMESTAMPTZ | n/a | Record creation |
| recorded_plate | VARCHAR(20) | Optional | Plate saved at the time of parking |
| fee_cents | INTEGER | Optional, zero or more | Final fee in cents |
| demo_paid_at | TIMESTAMPTZ | Optional | Time of simulated payment |

#### parking_reservation

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| reservation_id | UUID | Primary key | Unique reservation ID |
| kiosk_code | VARCHAR(12) | Unique | Code used at the kiosk |
| phone | VARCHAR(16) | Required | Contact phone at booking |
| user_id | UUID | Optional foreign key | Website account for an advance reservation |
| vehicle_id | UUID | Foreign key | Vehicle |
| space_id | UUID | Foreign key | Space |
| session_id | UUID | Optional and unique | Session linked at check-in |
| created_at | TIMESTAMPTZ | Required | Ticket creation time |
| expires_at | TIMESTAMPTZ | Optional for walk-ups | End of an advance hold |
| status | VARCHAR(20) | held, expired, or checked_in | Ticket state |
| recorded_plate | VARCHAR(20) | Optional | Plate saved at booking |

#### parking_feedback

| Column | Type | Constraints | Description |
| --- | --- | --- | --- |
| session_id | UUID | Primary key and foreign key | Completed session |
| rating | SMALLINT | 1 to 5 | Session rating |
| comment | VARCHAR(1000) | Optional | Written feedback |
| created_at | TIMESTAMPTZ | Required | Submission time |

### Other Details

* A vehicle’s plate and state must be unique together.
* Floor numbers are unique within a facility. Space labels are unique within a floor.
* A space or vehicle can have only one held reservation and one active session at a time. The API checks both before booking.
* The hourly rate comes from the app settings. Finished sessions store their own fee.
* Retired spaces keep their original records so parking history can still refer to them.
