# Krishi Abhi Drones LLP

The operations portal uses React, Express, Supabase Auth, PostgreSQL and Supabase Realtime. Administrators manage employees, attendance, inventory, reports and exports. Employees see their own attendance, check in and out and record stock received or issued. All attendance dates use Indian Standard Time.

## Deploy for employees

The ChatGPT preview is private to the workspace owner. Use the hosted site's HTTPS address for employee access and email links. Existing projects using `001_operations.sql` can add dual-role logins by running [002_dual_roles.sql](supabase/migrations/002_dual_roles.sql) in the Supabase SQL Editor. Do not run 001 again. For employee stock access, apply [003_employee_inventory.sql](supabase/migrations/003_employee_inventory.sql) after 002. For the Master Inventory workbook, follow the [protected sync setup](#master-inventory-with-daily-alerts).

1. [Deploy the repository on Render](https://render.com/deploy?repo=https://github.com/Abhilash777gowda/abhi) or choose **New → Blueprint** in Render. Connect the GitHub repository and select `main`. The included [render.yaml](render.yaml) runs the frontend and backend together as one Node web service. Review the free plan and Singapore region before deploying. Free services can take time to wake up after inactivity.
2. In the Render setup form, set `SUPABASE_URL` to your Supabase project URL and `SUPABASE_PUBLISHABLE_KEY` to the publishable key from the project's **Connect** dialog. Both values are visible to browsers. Never use a service role key, database password or other secret here. Click **Deploy** and wait for **Live**.
3. Copy the actual HTTPS web service address from Render. In Supabase **Authentication → URL Configuration**, set **Site URL** to that address and add the same URL with a trailing slash to **Redirect URLs**. For example, if Render gives you `https://example.onrender.com`, add `https://example.onrender.com/`. Avoid wildcards.
4. Follow [Set up email delivery and verification](#set-up-email-delivery-and-verification) below. Request a fresh message from the hosted site. Emails requested from an older preview can still point there. Test registration and sign-in before sharing the Render address with employees. They only need their portal account.

The blueprint leaves automatic code deployments off. Use **Manual Deploy → Deploy latest commit** on Render to publish future updates.

## Try the sample workspace

Use Node.js 24. In the project directory run the following commands.

```sh
npm ci
npm run dev
```

Open port 3000. Without Supabase configuration, development mode displays two prefilled **demo** accounts. Choose Administrator in one browser and Employee in a separate private window. Check in as the employee to see the administrator's dashboard change. The preview runs the same SQL migration in a disposable local PostgreSQL database using PGlite. It uses a demo cookie and server-sent events. All preview changes disappear on server restart. Anyone with access to this preview can use these sample accounts. **Never enter real records in the demo.**

## Connect your Supabase project

1. In a new Supabase project, go to **SQL Editor → New query** and run [001_operations.sql](supabase/migrations/001_operations.sql) once as the project owner, followed by [002_dual_roles.sql](supabase/migrations/002_dual_roles.sql) and [003_employee_inventory.sql](supabase/migrations/003_employee_inventory.sql). The first script creates an empty workspace and adds the revision table to the Realtime publication. If the project does not already have a publication, create the `supabase_realtime` publication and enable `public.kad_changes` under **Database → Publications**.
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
6. Choose **Administrator** and sign in with the linked email and password. Both portals require a password. The portal uses email for registration confirmation and password recovery.

## Assign a password to a new team member

1. Verify the person's identity and email address. In Supabase **Authentication → Users**, check whether they already have an account. Preserve existing passwords. For a new account, select **Add user → Create new user** and set a different random initial password for each person using a password manager. Confirm only addresses whose ownership you have verified.
2. Link the confirmed user to the correct role. For an employee, use **Team → Add employee** or edit their existing record and enter their email. Only the project owner should assign an administrator using the SQL in the setup section above.
3. Deliver each initial password privately to its owner. On the sign-in screen the user selects their role and enters their email and password. No email link is required for an already confirmed password account.
4. Ask the user to change the password after signing in. Employees can select **Change password** under their name. Administrators can open their profile menu and select **Change password**. Enter the assigned password and the new password twice. This action updates only the signed-in user's Supabase Auth account.

Password changes are voluntary. Enable the Supabase Auth setting that requires the current password for changes if you want Supabase to enforce that check. **Forgot password?** still requires email delivery. Keep all personal email lists and initial passwords out of the repository and public files.

### One login for both portals

After applying migration 002, an administrator can also have a personal employee record. Keep one confirmed Supabase Auth user. Grant administrator access through the owner-only setup above if it is missing. In **Team**, add or edit the person's employee record using the same verified email. Linking an employee email never creates administrator access.

Choose **Administrator** for team operations or **Employee** to check in and out. Sign out to choose the other portal. Both use the same password. The portal selection stays in the current tab through a refresh. The database checks the authenticated user's membership on each read and write. Changing the administrator display name leaves the employee name unchanged. Archiving the employee or unlinking their email removes employee access and preserves the administrator login.

## Set up email delivery and verification

1. Enable the email provider, **Allow new users to sign up** and **Confirm email** under Supabase Authentication. To use links, add the exact portal address under **URL Configuration → Redirect URLs**. For local testing, add `http://localhost:3000/` separately.
2. Configure custom SMTP in Supabase for staff delivery. Supabase's built-in mailer is rate-limited and restricts recipients to members of the Supabase project team. Check Auth logs for delivery errors.
3. To let users verify directly in the open portal, edit the **Confirm signup** and **Reset Password** email templates in Supabase **Authentication → Emails**. Save this snippet in the body of each template. Keep the existing `{{ .ConfirmationURL }}` link if users should have both options. For code-only emails, replace the link with this snippet.

```html
<p>Enter this one-time code in the Krishi Abhi Drones portal.</p>
<p><strong>{{ .Token }}</strong></p>
<p>Keep this code private. If you did not request it, ignore this email.</p>
```

Request a new email after saving. Enter the code in the original tab and click **Verify code**. Use either the code or the link once per email. The app sends codes directly to Supabase. It never sends them to the Express backend.

If a signup link asks for ChatGPT access, the redirect went to the private preview. Supabase may already have confirmed the address. Return to the original tab and click **Sign in with password**. If Supabase still needs confirmation, use **Resend verification email** and enter the new code. The project owner can check confirmation status in **Authentication → Users**.

### Password sign-in, recovery and employee registration

- **Sign in** requires the selected role, email address and password. After signup verification, sign in with your password. This UI change leaves provider settings unchanged.
- **Forgot password?** lets an administrator or employee set a first password or replace a forgotten one. Verify the reset email, enter the new password twice and sign in again. Use at least eight characters and meet any stronger rules configured in Supabase.
- **Employee → Register** creates a Supabase Auth account. The employee verifies the work email and tells the administrator which address they used. An unverified address can request another confirmation from the sign-in page after trying to sign in with a password.
- **Administrator → Team → Add employee** or **Edit** links an account. Verify the employee's identity and enter the same confirmed address in **Employee login email**. Only then can the employee access their own records. Leave the field empty to keep an attendance record without a login. Clearing it or archiving the employee revokes their workspace access. Registration cannot grant administrator privileges.

### If Supabase reports a database error creating a user

Check the **Postgres Logs** for the failed signup. If the error names a missing `public.profiles` table in `public.handle_new_auth_user()`, a pre-existing Auth trigger can roll back the signup before email verification. The portal uses `kad.accounts` for access and does not install this trigger.

Prefer restoring the original table from its schema or backup, especially for a shared project. If that is unavailable, review the [optional profile repair](supabase/repairs/missing_profiles.sql) and run the entire file once in SQL Editor as the trigger function owner. It checks for the expected trigger and insert columns before creating an empty table with a UUID `id` and text `email`, `full_name` and `role`. It restricts reads and writes and cannot recover old rows or policies. It leaves existing accounts and the trigger in place.

After **Profiles ready**, retry one signup and link the confirmed account in **Team**. If the script stops or the logs point to a different cause, review the original trigger and schema before proceeding. This script is separate from the standard migrations. Deploying the app does not run it.

## Master Inventory with daily alerts

Use [MasterInventory.gs](integrations/MasterInventory.gs) for a workbook with a **Master Inventory** tab, headings on row 4, item records from row 5 and a final **TOTAL** row. Leave the spreadsheet's existing `Code.gs`, `sendDailyInventoryAlerts`, email recipients and timers intact. Do not install the generic connector in this workbook.

1. Make a backup. With a Google account that can edit the sheet, create a **new private standalone project** at [Google Apps Script](https://script.google.com/home/start). Paste the connector in this new project only. No web app deployment is required. Set the spreadsheet ID, the numeric `gid` of **Master Inventory**, the Supabase project URL and its publishable key in the private copy. Keep credentials out of source control.
2. Run `previewMasterInventory` and check the execution log against the current sheet. This reads the sheet and saves a fingerprint in the private project's properties. It leaves the workbook and database untouched. Confirm all 14 headings, the item count, total units and TOTAL row before proceeding. Fix any mismatch before running another preview.
3. When ready to change the live project, apply [003](supabase/migrations/003_employee_inventory.sql) after 001 and 002, then [004](supabase/migrations/004_google_sheets.sql) in the Supabase SQL Editor. As the owner, run `select kad.connect_master_inventory() as private_inventory_key;` once. If a connection exists, stop and check its configuration. This query leaves the old key intact. Save the new value as `KAD_KEY` under **Project Settings → Script properties** in the new project. Keep it private.
4. Run `startMasterInventory` once. It imports the catalog by **Item ID** (A) and installs a one-minute timer. An existing ID must match name, category, minimum and quantity. Use the updated app with that same Supabase project. Employees and administrators can use **Inventory → Update → Stock in** or **Stock out**. Check the next real change in **Administrator → Inventory** and in the matching G cell. Google can delay scheduled executions.
5. After import, enter quantity changes in the portal. Sync only writes matching **Qty in Stock** (G) values. It never appends or deletes rows. New website items stay in the portal. The linked catalog is fixed. The connector skips the TOTAL row, protects formulas and stops on ambiguous IDs, heading changes or conflicts. To troubleshoot, check **Apps Script → Executions**, reconcile any differences, then run `syncMasterInventory`. To pause it, run `stopMasterInventory`. It removes only its own recorded timer and leaves the database connection in place.

The website calculates stock levels from quantity and minimum. Sheet alerts continue to use **Condition** (J) and **Expiry Date** (M). A quantity of zero alone cannot trigger an “Out of Stock” email. The connector never writes those columns or sends mail. Prices, notes, conditions and expiry dates stay in the sheet. Formula results can recalculate normally when G changes.

## Google Sheets inventory

**Generic tables only.** For the Master Inventory tab, follow [Master Inventory with daily alerts](#master-inventory-with-daily-alerts) instead.

Use this optional one-way sync for a single tab. Initial setup imports stock into Supabase. After that, make changes in the portal. A private Google Apps Script checks for pending changes about once per minute, including when the web server sleeps. Everyone with sheet access can see the inventory, including newly added website items. Only the inventory fields are sent. Employee details, notes and attendance stay in Supabase.

1. Back up the tab. Give the Google account running the sync edit access. Use a **private standalone** project at [Google Apps Script](https://script.google.com/home/start) and copy [Inventory.gs](integrations/Inventory.gs) into it. Keep this script private, especially for a public sheet. There is no web app deployment or Google service account to configure.
2. Set the spreadsheet ID, numeric tab ID from the link's `gid`, Supabase project URL and publishable key at the top. If using a personalized script these four values are already set. Never put a service key in the script.
3. Run `previewInventory` and authorize Google access. Review the execution log for the tab name, headings, destination and row count. Preview reads the sheet and stores a fingerprint in the private script properties. It makes no data changes. If needed, set `KAD.header` to the header row number and `KAD.columns` to the exact headings. Run preview again after any changes.
4. In the Supabase SQL Editor run [004_google_sheets.sql](supabase/migrations/004_google_sheets.sql) after migration 003. Then run `select kad.new_sheet_key();` once as the database owner. In Apps Script open **Project Settings → Script properties** and save the returned private value as `KAD_KEY`. Do not share the key. Creating another key revokes the old one.
5. Run `startInventory` once. It imports up to 5,000 inventory rows, synchronizes website items and installs a one-minute trigger. Check **Administrator → Inventory** for status. Save an authorized change, allow a few minutes and check the matching row. Google schedules and quotas may delay updates.

### Sheet format and safeguards

- Use one table with a header near the top. The required columns are item name and a nonnegative whole stock quantity. Optional columns are unique SKU, category and minimum. A missing SKU column requires unique names. Blank category and minimum default to General and zero. Name, SKU and category limits are 80, 32 and 40 characters. Use quantities from 0 to 9,999,999.
- On import identical inventory keys must have the same name and stock. Resolve conflicts before importing. The import runs once per connection. Later manual sheet changes do not flow back into Supabase. Keep headings and row identities stable. Sorting complete rows is supported.
- The job updates mapped cells, appends new items and leaves archived rows at zero. It uses a separate **Website stock** column when quantity is a formula. It stops on duplicate keys, changed headings, conflicting values or a protected formula. Resolve errors under **Apps Script → Executions** and rerun `syncInventory`. Pending changes stay in Supabase until Google confirms a write. A retry writes the target quantity again, without applying a stock movement twice.
- Run `stopInventory` to remove the trigger. Rotate the key to revoke access, or delete the single row from `kad.inventory_sync` as the owner to disconnect and discard sync state. This leaves inventory and sheet rows intact. Do not disconnect with outstanding changes.
- The browser never receives the sync key. The key holder can initialize missing inventory once, fetch stock snapshots and report delivery. The key cannot grant roles or edit existing inventory in Supabase. Only its hash is stored in the private schema.

## Verify the connection

- The sign-in form should have blank fields and no demo label. Test both accounts in separate browser sessions. Employee check-in should appear in Recent activity without a manual refresh. Verify that an admin correction reaches the employee's My attendance view.
- The Live indicator tracks the Realtime channel. Only a revision number is published. Each browser reads its permitted records again after a change. A periodic refresh covers missed notifications. While editing, save or discard changes before refreshing. Conflicting writes are rejected.
- `npm test` runs local PostgreSQL tests and exercises the Supabase client with simulated email responses. `npm run build` type-checks and bundles the frontend. These tests require no hosted keys and send no email. Verify actual delivery with your own inbox after configuring Supabase.

## Data and access

- Supabase mode stores records in the private `kad` schema. Keep this schema out of the Data API's exposed schemas. The public RPCs `kad_state` and `kad_apply` check the authenticated user ID against owner-managed accounts. Job titles and the login screen's role selector cannot grant permissions.
- Employees cannot supply a different employee ID, day or time for their own punches. Same-day time corrections, absences and leave require an administrator. Employee access includes personal attendance and active inventory. Employees can receive and issue stock. Only administrators manage the catalog and view reports. Administrator exports include team, inventory, stock movements and attendance by date.
- This version leaves the previous SQLite database untouched. It does not transfer SQLite records to Supabase. Keep a backup and export real records from the previous version before switching. The legacy shared administrator password no longer applies.
- The server defaults to `0.0.0.0` on port `3000`. Override `HOST` or `PORT` as needed. In a restricted network allow the project hostname. The Company page also needs outbound HTTPS to krishiabhidrones.in and www.krishiabhidrones.in for its optional public content import.
- The logo is a vector rendering of the supplied artwork. The field and inventory photos are generated illustrations.
