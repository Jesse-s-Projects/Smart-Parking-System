# Smart-Parking-System
Automatic parking system with web integration that uses check-in kiosks and a SQL database to track and log vehicles, helping to manage congestion, minimize tracking errors, and streamline the parking process for customers.

# Requirements
* Docker Desktop with Docker Compose
* Git

# Tech Stack
* React and Vite for the website and kiosk
* Node.js and Express for the API
* PostgreSQL for the database
* Docker Compose to run the app and database

# Setup and Running the App
1. Ensure the Docker service is running. On Windows, make sure Docker Desktop is open.
2. Clone the repo: `git clone https://github.com/Jesse-s-Projects/Smart-Parking-System.git`.
3. Navigate into the repo directory.
4. Start the app and database: `docker compose up --build --wait`.
5. Open the website at http://localhost:5000/.
6. Open the kiosk at http://localhost:5000/kiosk/.

The app creates the database tables and loads demo data automatically. The default website accounts are:
* Driver: `demo@parking.local` / `parksmart-driver`
* Admin: `admin@parking.local` / `parksmart-admin`

To stop the app and database while keeping your data, run `docker compose down`.

To stop the app and database and destroy any data permanently, run `docker compose down --volumes`.

# Environment Settings
Docker Compose runs with the defaults in `compose.yaml`. To change the demo passwords or enable report email, create a file named `.env` in the same folder as `compose.yaml`.

* Set `DEMO_USER_PASSWORD` and `DEMO_ADMIN_PASSWORD` to change the demo website passwords. Each password must be 8 to 200 characters.
* Set `REPORT_SMTP_URL` to your SMTP connection URL and `REPORT_FROM_EMAIL` to the sender address to enable report email. This will be updated to be more user friendly in a later release.
* After saving the file, run `docker compose up --build --wait` again to apply the settings.

For local development outside Docker, copy `server/.env.example` to `server/.env` and enter your PostgreSQL connection details. To point the kiosk at a different API address, copy `kiosk/.env.example` to `kiosk/.env` and edit `VITE_API_URL`. Keep files containing passwords out of Git.