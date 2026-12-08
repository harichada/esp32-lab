# Troubleshooting and FAQ

This page answers common questions and problems: locked parts, sign-in, slow or failed builds, full storage, burned LEDs, read-only examples, the theme, and switching between the site's looks.

## Parts and examples

### A part or example is locked

Some parts need a free account. Without signing in you can use: ESP32, breadboard, LED, resistor, pushbutton, potentiometer, buzzer, ground, 3.3 V supply, 5 V supply, text label, Pico, and the 2-pin key used in the Pico button example.

Locked parts show **Sign in free to use this part**. The same lock applies to examples and imported projects that use locked parts.

To unlock everything, sign in. It is free. You can use Google, GitHub or an email address. See [Sign-in](07-saving-and-sharing.md#sign-in).

### I cannot edit an example

Examples are read-only and show **EXAMPLE · READ-ONLY**. Click **Make a copy**, or just start editing: the site copies it into **My Projects** for you. **Save** also makes a copy.

### My LED went dark and will not light again

It probably burned out. Too much current can burn LEDs, resistors and lamps.

1. Click **Reset** in the classic toolbar ("Reset simulation state (repairs burned LEDs)"). On a phone, use **More**, then **Reset state**.
2. Add a resistor in line with the LED so it does not happen again.

## Running code

### The build is slow

The first ESP32 build takes longer. A banner may say **Building your code... the first build takes longer.** Later runs of the same code are usually quicker.

While that banner is showing it can cover the **Search parts** field. It clears when the build finishes.

### "Your sketch took too long to build"

The full message is: "Your sketch took too long to build. It's saved. Try Run again, and if it keeps happening, make the sketch smaller."

Click **Run** again. If it keeps happening, shorten the sketch.

### The build failed

Open the **Build log** tab and read the error. It usually names a line in your code. Fix it in **Code** and click **Run** again.

### The status badge shows "Id…", "Com…" or "Run…"

On a 1440-pixel-wide desktop the badge can be cut short. The full words are **Idle**, **Compiling** and **Running**.

### My sketch cannot reach the internet

That is expected. The Wi-Fi radio is not a real radio. Network sketches talk to pretend devices inside the lab. Real access points and websites are not reachable.

### Can I run a Pico project on the virtual ESP32?

No. QEMU, the virtual ESP32, is for ESP32 only. Pico starter examples run as JavaScript in your browser.

### "This server has no Raspberry Pi Pico compiler installed."

Arduino C++ on the Pico isn't available yet. The status badge shows **Error** and this message appears in **Build log**. Set **Run as** back to **JavaScript (browser)** and use a Pico JavaScript sketch, or use an ESP32 project for now.

### Does the lab replace a real board?

No. It is a simulator for learning and trying ideas. Test on a physical board before you rely on a design.

## Saving

### "Couldn't save. Your browser storage is full."

1. Click **Export** in the message to download the project.
2. Click **Open My Projects**.
3. Delete projects you no longer need.
4. Save again.

### Where did my projects go?

Projects saved with **Save** live in this browser on this device. They do not appear in another browser or on another device, and clearing browser data removes them. To move a project, use **Download** and **Import**, or save it to your account. See [Saving and sharing](07-saving-and-sharing.md).

### My import failed or parts are missing

- The file must be a `.json` file of at most 5 MB, with at most 400 parts and 1000 wires.
- In a third-party `diagram.json`, some part types cannot be imported and are skipped.

## Sign-in

### The code did not arrive

This applies when you sign in with email. Check your spam folder. Then click **Resend code**; it may show a countdown first. To use a different address, click **Use another email**.

### "This code has expired. Request a new code."

Codes last 10 minutes. Ask for a new one.

### The code is not accepted

Enter the code in the same browser where you asked for it. A code is six digits.

### I signed in but my projects are not in my account

Signing in does not move your projects. Open **My Projects** and click **Save current project to account** for each project you want there.

## Looks

### How do I switch between light and dark?

Click the theme icon in the top bar, or **Theme** in the classic toolbar. On a phone, use **More**, then **Theme**. Your choice is remembered. Glass HUD starts in dark until you choose.

### Interfaces

The site has more than one look. They share the same commands but arrange the controls differently. This help describes the default, Glass HUD.

| Look | How to get it |
|---|---|
| Glass HUD (the default) | Open the site normally, or add `?ui=6` to the address |
| Workbench (warm ivory look) | Add `?ui=2` to the address |
| Studio Dark | Add `?ui=3`, or use **More**, then **Interface**, then **Try new UI (Studio Dark)** |
| Night Bench | Add `?ui=4` to the address |

For example: https://esp32lab.duckdns.org/?ui=2

- Studio Dark is remembered for your next visit. To leave it, click **Switch back**.
- The others apply to the page you opened with that address.
- On Night Bench, **Interface** may not appear inside **More**.

### The site looks different from this help

You may be in another look. Open https://esp32lab.duckdns.org/?ui=6 to see Glass HUD. If you are in Studio Dark, click **Switch back**.

### On my phone, Examples does not show the list, or Open editor will not respond

See [Known phone quirks](08-phone-use.md#known-phone-quirks).

## Quick table of common problems

| Problem | Cause and fix |
| --- | --- |
| A part or example says "Sign in free to use this part" | It needs a free account. Sign in with Google, GitHub or an email code. |
| An example cannot be edited | Examples are read-only. Click **Make a copy**, or start editing and the lab copies it for you. |
| The LED stays dark | Check the LED direction: anode towards the GPIO, cathode towards ground. Check that the GPIO number in the sketch matches the pin you wired. |
| The LED went dark and will not light again | It burned out from too much current. Click **Reset simulation state**, then add a series resistor. |
| A button press is ignored | Hold the button or its hotkey a little longer. A very short click can be missed. |
| `analogRead` always returns 0 or 4095 | The pin is tied to ground or 3.3 V. Check the wiper wire, and use an ADC-capable pin. |
| An output pin does nothing | GPIO 34, 35, 36 and 39 are input only. Choose another pin. |
| The first run is slow | The first build of a sketch takes longer. Later runs of the same code reuse it. |
| "Your sketch took too long to build" | The project is saved. Click Run again. If it repeats, make the sketch smaller. |
| The build failed | Open **Build log**. The error usually names a line in your code. Fix it and run again. |
| The status shows Error on a Pico project | Arduino C++ for the Pico is not available yet. Set **Run as** to JavaScript (browser). |
| The sketch cannot reach the internet | Expected. Network sketches talk to virtual devices inside the lab, not to real sites. |
| "Couldn't save. Your browser storage is full." | Export the project from the message, delete old projects in My Projects, then save again. |
| Saved projects are missing | Local projects live in one browser on one device. Use Download and Import, or an account, to move them. |
| Import failed or parts are missing | The file must be JSON, at most 5 MB, 400 parts and 1000 wires. Unsupported part types are skipped. |
| The email sign-in code did not arrive | Check spam, then click **Resend code**. Codes expire after 10 minutes. |
| The scope shows "NO PROBES" | Select a part and click **Probe on scope** beside a pin, then run the circuit. |

For what the lab does not imitate, see [What the simulation does not model](19-reference.md#what-the-simulation-does-not-model).
