# Saving and sharing

Your work can be kept in three places: in this browser (**Save**), in a file on your computer (**Download**), and, if you choose, in a free account. This page explains each one, how to bring a file back in with **Import**, and how to sign in.

## Where your work lives

| Where | How | Good to know |
|---|---|---|
| This browser, on this device | **Save** | Kept in the browser's storage. Clearing browser data removes it. |
| A file | **Download** | A backup you control. You can send the file to someone else. |
| Your account | **Save current project to account** | Optional. Lets you open the project on another device. |

No storage is promised to be permanent. For anything you care about, download a file as well.

## Save in this browser

1. Click **Save** in the classic toolbar, or press Ctrl S. (Its tooltip reads "Save to My Projects (Ctrl+S); on an example this makes a copy".)
2. A message confirms it, for example: Saved “…” locally in My Projects.

If the project is an example, **Save** makes your own copy.

Find saved projects under **Projects**, which opens **My Projects**. See [Boards and projects](02-boards-and-projects.md#my-projects).

## Download a file

1. Click **Download** in the classic toolbar. (Its tooltip reads "Download project JSON".)
2. Your browser saves a file named after the project. JSON is a plain-text file format.

To share a project, send this file. The other person opens it with **Import**.

In **My Projects**, each project also has **Export**, which downloads that project.

## Import a file

1. Click **Import** in the classic toolbar, or open **My Projects** and click **Import JSON / diagram.json**.
2. Choose a `.json` file.
3. On success you see "Loaded [filename] into My Projects".

You can import:

- A project file downloaded from this site.
- A third-party `diagram.json` file (a Wokwi-style format). Some part types from that format cannot be imported and are skipped. This site is not affiliated with Wokwi.

Limits: the file can be up to 5 MB, with up to 400 parts and 1000 wires.

If an imported project uses parts that need an account, those parts are locked until you sign in.

## Sign-in

Signing in is free. It unlocks all parts and lets you save projects to your account. You do not need an account to use the free parts or to save in your browser.

1. Click **Sign in** in the top bar.
2. A window titled **Sign in or create an account** opens. It says: "Sign in or create an account to unlock all parts. Save projects to your account when you choose. Local copies stay on this device."
3. Choose how to sign in:
   - Click **Continue with Google** or **Continue with GitHub** and follow that service's steps. Or
   - Use your email address, as in the steps below.

To sign in with email:

1. Type your address in **Email address**. The help text says: "No password needed. We will email a six-digit code valid for 10 minutes. Your account is created only after verification."
2. Click **Email me a code**.
3. Check your inbox and spam folder. The window says "Code sent to [email]. Enter it in this browser."
4. Type the code in **Six-digit email code**.
5. Click **Verify and sign in**.

Use the same sign-in method to return to an existing account. Accounts using different methods are not automatically linked.

[screenshot: fig-27.jpg | Sign-in window | The sign-in window.]

If the code does not arrive, click **Resend code** (it may show a countdown first). To start again with a different address, click **Use another email**.

If you see "This code has expired. Request a new code.", ask for a new one. Enter the code in the same browser you asked from.

After you sign in, the site shows your name or **Signed in**, with **Sign out**. On a phone, sign-in lives under the **Account** heading in the **More** sheet.

## Save to your account

Saving to your account is a separate step from **Save**. Signing in alone does not copy your projects there.

1. Sign in.
2. Open **My Projects**. When you are signed in it has a section called **In your account**.
3. In that section, click **Save current project to account**.

If you are not signed in, **My Projects** shows "Sign in to save versions of your projects to your account." and a **Sign in** button instead.

The site explains: "Changes are saved on this device. Save to account creates a version you can open on another device; earlier versions are kept."

To open an account project, click **Open** beside it under **In your account**.

Messages you may see:

- "No projects saved to your account yet." Nothing has been saved there so far.
- "Loading projects saved to your account." Wait a moment.
- "Couldn't load the projects in your account." Click **Try again**.

## If browser storage is full

If a save fails you see: "Couldn't save. Your browser storage is full. Export this project to keep it, then delete old projects in My Projects to free up space."

1. Click **Export** to download the project so it is not lost.
2. Click **Open My Projects**.
3. Delete projects you no longer need.
4. Save again.

**Dismiss** closes the message without doing anything.

## Sharing

- **A project:** download the JSON and send the file. The other person uses Import.
- **An example:** send its address, such as `https://esp32lab.duckdns.org/?ex=traffic#workbench`.
- **A mode:** send the address with `#boards`, `#learn`, `#quiz` or `#compare`.

A project address containing `?p=` points at a project stored in your own browser. It does not open on another device.

## What changes after you sign in

- **Top bar.** The Sign in button is replaced by your account email and a **Sign out** button.
- **Parts.** All 121 parts in the Parts panel can be placed. The "Sign in free to use this part" note is gone.
- **Examples.** Every example opens and runs, including the OLED, LCD, sensor, servo, NeoPixel and motor projects.
- **My Projects.** A new **In your account** block appears above the local list. It shows the sign-in method and a **Save current project to account** button. The lab's own note reads: changes are saved on this device, and saving to the account creates a version you can open on another device, with earlier versions kept. Local projects made as a guest stay in the list.

Saving to the account is a deliberate step. Nothing is uploaded until you press the button.

[screenshot: fig-35.jpg | All parts unlocked | The Parts panel after sign-in, with no locked parts.]
