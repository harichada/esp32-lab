# Writing and running code

This page covers the **Code** panel, the **Run as** choice, the **Run**, **Stop** and **Restart** buttons, what happens when your code is built, and where to read build messages.

## The Code panel

The **Code** tab at the bottom of the workbench is where you write your sketch. (A sketch is the Arduino word for a program.)

1. Go to **Workbench** and open a project.
2. Click the **Code** tab.
3. Type or change your code.

If the project is a read-only example, your first edit makes a copy into **My Projects**.

[screenshot: the Code panel with a sketch and the Run as menu]

## Run as

**Run as** decides how the project runs. It has these choices:

- **Arduino C++ (ESP32)**: your code is built and run on the virtual ESP32.
- **JavaScript (browser)**: your code runs inside the browser. Pico starter examples use this.
- **Circuit only (no code)**: no code runs. The circuit alone is simulated.

On a Pico project the first choice may read **Arduino C++ (Pico emulator)**. This is an optional path for Pico projects written as Arduino C++ (with `void setup` and `void loop`): the site may offer a Pico emulator instead of the JavaScript runtime.

Arduino C++ on the Pico isn't available yet. If you choose **Arduino C++ (Pico emulator)** and click **Run**:

- The status badge shows **Error**.
- **Build log** shows "This server has no Raspberry Pi Pico compiler installed."
- **Serial** adds "[This server cannot build Raspberry Pi Pico firmware. Arduino C++ for the Pico needs the Pico compiler on the server.]"

Use a Pico JavaScript sketch or an ESP32 project for now. The Pico examples open as **JavaScript (browser)**, which runs fine.

### Advanced

Under **Advanced** there is a **Compiler definitions** box (it shows **SIM** as a hint). The site describes it as: "Comma-separated compiler flags, such as SIM. These only affect Arduino C++ builds." Beginners can leave it alone.

## Run, Stop and Restart

- **Run** in the top bar starts the project. The classic toolbar's **Run** button (tooltip "Compile & run (Ctrl+Enter)") is the same action.
- **Stop** stops it. In the top bar, **Run** turns into **Stop** while the project is building or running.
- **Restart** in the classic toolbar stops and runs again in one step.
- **Reset** in the classic toolbar resets the simulation and repairs burned LEDs.

## What Run does

What happens depends on the kind of project.

**ESP32 (Arduino C++)**

1. Click **Run**.
2. The status changes to **Compiling**. The site builds your code. The first build takes longer, and a banner may say **Building your code... the first build takes longer.**
3. The status changes to **Running · QEMU**. Your program is now running on the virtual ESP32.

If you run the same code again, the build may be reused. The **Serial** panel can then show `[compiled (cached); starting QEMU]` followed by `[qemu] qemu started`.

**Pico (JavaScript)**

1. Click **Run**.
2. The status changes to **Running · JS**. There is no build step.

**Basic circuit**

There is nothing to compile. The circuit is simulated, and you can press switches and turn knobs straight away.

[screenshot: the top bar while running, showing Stop and the status badge]

## If a build takes too long

Builds have a time limit. If yours runs out, you see:

"Your sketch took too long to build. It's saved. Try Run again, and if it keeps happening, make the sketch smaller."

Click **Run** again. If it keeps happening, shorten the sketch.

## Build log

The **Build log** tab shows the compiler's output. When a build fails, look here for the line number and the error message.

1. Click the **Build log** tab at the bottom.
2. Read the messages, fix the code in **Code**, and click **Run** again.

## Networking in code

The Wi-Fi radio is not emulated. Sketches that use WiFi, HTTPClient or WiFiUdp are connected to pretend devices inside the lab through a stand-in called QemuNet. Real Wi-Fi access points and the real internet are not reachable from your sketch.
