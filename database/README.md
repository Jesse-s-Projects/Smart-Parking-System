# PostgreSQL schema

For a manual setup, run these SQL files in order.

1. [db_bootstrap_v5.sql](schema/db_bootstrap_v5.sql) creates the schema.
2. [db_seed_demo_v1.sql](seeds/db_seed_demo_v1.sql) adds the demo accounts, vehicles, and parking spaces.

Docker Compose runs both files automatically. For local Node.js, run `npm --prefix server run setup:demo`. This also sets the demo passwords if you configured them. V5 can be run again and keeps existing records.

You can confirm the demo floor and space data with:

```sql
SELECT f.name, COUNT(*) AS spaces
FROM parking_floor f
JOIN parking_space p USING (floor_id)
GROUP BY f.floor_number, f.name
ORDER BY f.floor_number;
```

The result is eight spaces on Level 1 and eight on Level 2 in a fresh demo database. The server determines availability from active sessions, unexpired holds, and maintenance blocks. Completed sessions remain in the database for history and monthly reporting.