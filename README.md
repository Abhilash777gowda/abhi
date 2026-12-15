# Krishi Abhi Drones

A single-administrator operations dashboard for employee attendance and stock management. React and TypeScript run in the browser. Express serves the application and stores changes in SQLite.

## Run locally

Use Node.js 24 and npm. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open port 3000. Use `npm test` for the API and database tests. For a production build run `npm run build` followed by `npm start`. The same Node process serves both the frontend and the API.

## Start using real records

The first run creates fictional employees, inventory, attendance and activity. The logo is original and the drone and product images were generated for this project.

1. Before entering real information, select **Settings → Clear workspace** and type **CLEAR**. This one-time action deletes **all** records including any changes made in the sample workspace. Alternatively, start with a new, empty database by setting `SEED_DEMO=false` and a fresh `DB_PATH` before the first run.
2. Edit your display name in Settings. Add employees and their joining dates under Team.
3. Choose a date in Attendance, mark statuses and optionally add same-day check-in and check-out times. Save the changes. Dates use Indian Standard Time. Unmarked days are distinct from absences.
4. Add items with unique SKUs, opening quantities and minimum levels. Use **Update stock** to receive or issue whole units. Stock at or below its minimum appears in alerts. Archived stock must first reach zero.
5. Export attendance by date or inventory movements from Reports. Inventory and Team also have CSV exports for the current list.

## Operation and privacy

- This is a shared administrator workspace. By default anyone who can reach the server can read and edit its records. Use only sample data in that mode. Before using real records, restrict network access, set a strong `APP_PASSWORD` via the process environment and serve the production build over HTTPS. HTTP Basic authentication then uses the username `admin`. There are no separate employee accounts or per-user permissions.
- The server listens on `0.0.0.0` by default. Set `HOST=127.0.0.1` to restrict it to the local machine. `PORT` defaults to 3000.
- `DB_PATH` defaults to `data/operations.sqlite`. Keep this directory on persistent storage. Back up the database using SQLite's backup feature or stop the app and copy the entire data directory. Browser refreshes and server restarts retain records. Changes use a shared revision to prevent stale writes. Reload before retrying a conflicting edit.
- The Company page links to [krishiabhidrones.in](https://krishiabhidrones.in/) and requests the homepage from the server. Allow outbound HTTPS to krishiabhidrones.in and www.krishiabhidrones.in. The server extracts public text and same-site links from HTML and caches a successful response for an hour. Refresh retries the import. Client-rendered content may require opening the website directly. Embedding depends on the website's frame policy.
