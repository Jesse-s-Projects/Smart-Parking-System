---
title: 'App Architecture'
hide_description: true
hide_button: true
compact: true
---
[Back to Main Page](index)

Document Version 1.1

### Main Parts

* Website - A React app for accounts, reservations, history, and admin tools.
* Kiosk - A second React app for walk-up parking, check-in, and checkout.
* API - Express receives requests, checks permissions, and reads or updates parking records.
* Database - PostgreSQL stores accounts, vehicles, parking spaces, floor plans, reservations, stays, and feedback.

### How a Booking Works

1. The website sends the selected space and vehicle to the API.
2. The API locks the vehicle and space while it checks availability and saves the reservation. This keeps two requests from booking the same bay.
3. The driver enters the reservation code at the kiosk. Check-in starts a parking session.
4. Checkout records the departure time and a simulated fee based on time parked. The bay becomes available again.

A walk-up creates the ticket and session at the same time. Retiring a bay marks it inactive and keeps the row so past reservations and stays still have a space reference.

### Accounts and Access

Passwords are stored as salted hashes. The website uses a session cookie to identify a signed-in user. The server checks the administrator role before allowing admin actions. Kiosk check-in and checkout use a parking code. Restarting the app clears sign-in sessions, while parking records stay in the database.

### Running the App

Docker Compose starts PostgreSQL and the app. Startup runs the V5 bootstrap, then loads the demo data. The app build packages the website at `/` and the kiosk at `/kiosk/`. Express serves both and handles requests under `/api`. The database volume keeps records across normal restarts. Monthly CSVs are built from the database and can be sent through a configured mail server.