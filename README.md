# Krishi Abhi Drones LLP

The operations portal uses React, Express, Supabase Auth, PostgreSQL and Supabase Realtime. Administrators manage employees, attendance, inventory, reports and exports. Employees see their own attendance history and can check in and out for the current day. All attendance dates use Indian Standard Time.

## Try the sample workspace

Use Node.js 24. In the project directory run the following commands.

```sh
npm ci
npm run dev
```

Open port 3000. Without Supabase configuration, development mode displays two prefilled **demo** accounts. Choose Administrator in one browser and Employee in a separate private window. Check in as the employee to see the administrator's dashboard change. The preview runs the same SQL migration in a disposable local PostgreSQL database using PGlite. It uses a demo cookie and server-sent events. All preview changes disappear on server restart. Anyone with access to this preview can use these sample accounts. **Never enter real records in the demo.**

## Connect your Supabase project

1. In a new Supabase project, go to **SQL Editor → New query** and run [001_operations.sql](supabase/migrations/001_operations.sql) once as the project owner. The script creates an empty workspace and adds the revision table to the Realtime publication. If the project does not already have a publication, create the `supabase_realtime` publication and enable `public.kad_changes` under **Database → Publications**.
2. Under **Authentication → Users**, create the administrator's account and verify the address with its owner. Copy the confirmed user's UUID. If the account already exists, use its UUID. Set up email delivery and redirects as described below.
3. In **SQL Editor**, replace the placeholder UUID and display name below and run this once. Verify that one row is returned. Only the project owner should grant administrator privileges.

```sql
insert into kad.accounts (uid, access, display_name)
select id, 'admin', 'Your name'
from auth.users
where id = 'REPLACE_WITH_ADMIN_USER_UUID'::uuid
  and email_confirmed_at is not null
returning uid, access, display_name;
```

4. In the project **Connect** dialog, find the HTTPS project URL and the **publishable key**. Set these environment variables on the Node server, or put them in an untracked `.env` in the project root. The server also accepts the names `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Paste the HTTPS URL without backslashes. The app supplies both public values to the browser at runtime. Never use a secret key, a service-role key, or a database password here.

```dotenv
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
NODE_ENV=production
```

5. Run `npm run build` then `npm start`. After changing settings restart Node. In production the server refuses to start without both project values. The browser needs HTTPS and secure WebSocket access to the project host. Use HTTPS for the deployed app.
6. Choose **Administrator**, enter the linked address and select **Email me a sign-in link**. Open the email in the same browser profile. **Use password** also works if you already have a password.

## Set up email delivery and redirects

Existing workspaces using `001_operations.sql` need no additional SQL for this update.

1. In Supabase **Authentication → URL Configuration**, add the exact portal address to **Redirect URLs**, including the trailing slash, for example `https://portal.example.com/`. Use your own HTTPS origin. Set **Site URL** to the production portal when deployed. For local testing, add `http://localhost:3000/` separately. Avoid wildcards. A private preview works only for its owner.
2. In the Auth settings, enable the email provider, **Allow new users to sign up** and **Confirm email**. Keep the `{{ .ConfirmationURL }}` link in the **Magic Link**, **Confirm signup** and **Reset Password** email templates. The app expects links, not numeric codes.
3. Configure custom SMTP in Supabase for staff delivery. Supabase's built-in mailer is rate-limited and restricts recipients to members of the Supabase project team. Check Auth logs for delivery errors.

### Sign-in, password recovery and employee registration

- **Sign in by email** works for existing accounts. The portal sends a one-time link and checks the account's assigned role when the link opens. Open the latest link using the same browser profile and device that requested it. A new tab is fine. If a link redirects to the wrong site, check **Redirect URLs**, save the correct address and request another link.
- **Forgot password?** lets an administrator or employee set a first password or replace a forgotten one. Open the reset link, enter the new password twice and sign in again. Use at least eight characters and meet any stronger rules configured in Supabase.
- **Employee → Register** creates a Supabase Auth account. The employee verifies the work email through the link and tells the administrator which address they used. An unverified address can request another confirmation from the sign-in page after trying to sign in with a password.
- **Administrator → Team → Add employee** or **Edit** links an account. Verify the employee's identity and enter the same confirmed address in **Employee login email**. Only then can the employee access their own records. Leave the field empty to keep an attendance record without a login. Clearing it or archiving the employee revokes their workspace access. Registration cannot grant administrator privileges.

## Verify the connection

- The sign-in form should have blank fields and no demo label. Test both accounts in separate browser sessions. Employee check-in should appear in Recent activity without a manual refresh. Verify that an admin correction reaches the employee's My attendance view.
- The Live indicator tracks the Realtime channel. Only a revision number is published. Each browser reads its permitted records again after a change. A periodic refresh covers missed notifications. While editing, save or discard changes before refreshing. Conflicting writes are rejected.
- `npm test` runs local PostgreSQL tests and exercises the Supabase client with simulated email responses. `npm run build` type-checks and bundles the frontend. These tests require no hosted keys and send no email. Verify actual delivery with your own inbox after configuring Supabase.

## Data and access

- Supabase mode stores records in the private `kad` schema. Keep this schema out of the Data API's exposed schemas. The public RPCs `kad_state` and `kad_apply` check the authenticated user ID against owner-managed accounts. Job titles and the login screen's role selector cannot grant permissions.
- Employees cannot supply a different employee ID, day or time for their own punches. Same-day time corrections, absences and leave require an administrator. Employee access is limited to personal records. Administrator exports include team, inventory, stock movements and attendance by date.
- This version leaves the previous SQLite database untouched. It does not transfer SQLite records to Supabase. Keep a backup and export real records from the previous version before switching. The legacy shared administrator password no longer applies.
- The server defaults to `0.0.0.0` on port `3000`. Override `HOST` or `PORT` as needed. In a restricted network allow the project hostname. The Company page also needs outbound HTTPS to krishiabhidrones.in and www.krishiabhidrones.in for its optional public content import.
- The logo is a vector rendering of the supplied artwork. The field and inventory photos are generated illustrations.
