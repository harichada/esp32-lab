# Getting started

This page takes you from your first visit to a blinking LED. You will pick a board, open the Blink example, press **Run**, and learn what a working result looks like. It takes a few minutes and needs no account.

## What you see on your first visit

Open https://esp32lab.duckdns.org. The site opens in its dark Glass HUD look, with a floating bar across the top.

[screenshot: landing page with the Glass HUD bar and the Boards 3D explorer]

The bar holds, from left to right:

- The name **ESP32 Circuit Lab**.
- A board menu with **ESP32-WROOM-32 DevKit** and **RP2040 Raspberry Pi Pico**.
- Mode tabs: **Boards**, **Workbench**, **Learn**, **Quiz & Assemble**, **Compare**.
- **Run**, and a status badge that starts as **Idle**.
- **Examples** (on ESP32 it often reads **Examples (42)**, because it shows how many there are).
- **Commands**, with **Ctrl K** beside it.
- A theme icon that switches between light and dark.
- **Sign in**.

You land in **Boards** mode. It shows the board in 3D with labels on its parts and lists of its pins. Buttons such as **3/4 Hero**, **Top**, **Bottom**, **Front**, **Auto-rotate**, **Fit all**, **Reset** and **X-ray** change how you look at it. This is for exploring. To build something, go to **Workbench**.

## Pick a board

1. Click **Workbench** in the top bar.
2. You see the heading **Start a circuit** and the text **Pick a board. Then you only see that board's examples.**
3. Click the **ESP32 DevKit** card.

[screenshot: Start a circuit with the ESP32 DevKit and Raspberry Pi Pico cards]

After you pick ESP32, the page shows the line **Arduino C++ · Virtual ESP32** and three choices: **Open Blink**, **New blank project** and **Change board**. Below them, the board's examples are grouped under **Start**, **Beginner**, **Intermediate** and **Advanced**.

[screenshot: Start a circuit after ESP32 is picked, showing Open Blink]

## Open Blink

1. Click **Open Blink**. Its description reads "The starter sketch. It blinks the LED on GPIO 2." (GPIO means a numbered pin on the board that your code can switch on and off.)
2. The editor opens. You see a breadboard with an ESP32, a resistor and an LED already wired, and the project name **Blink (real firmware)**.

You can also jump straight there with this link: https://esp32lab.duckdns.org/?ex=blink

[screenshot: the editor with the Blink example open]

## Run it

1. Click **Run** in the top bar. (The classic toolbar under it also has a **Run** button; it is the same action.)
2. The status badge changes from **Idle** to **Compiling**. Compiling means the site is turning your code into a program the chip can run. The first build can take a while, and a banner may say **Building your code... the first build takes longer.**
3. Wait for the badge to read **Running · QEMU**. QEMU is the name of the virtual ESP32 that runs your program.

[screenshot: Blink running, with the status badge and the lit LED]

## What success looks like

- The status reads **Running · QEMU**.
- **Run** has turned into **Stop**.
- The **Serial** panel at the bottom shows the virtual chip's start-up lines. (Serial is the text channel a board uses to send messages to your computer.)
- The LED on the breadboard blinks. It is wired to GPIO 2 through a 220 Ω resistor. The blue LED on the board itself blinks too.

Click **Stop** when you are done.

On a 1440-pixel-wide desktop the status badge can be cut short and show "Id…", "Com…" or "Run…". The full words are still **Idle**, **Compiling** and **Running**.

## Next steps

- Change the code and run it again: [Writing and running code](04-writing-and-running-code.md).
- Add your own parts: [Building circuits](03-building-circuits.md).
- Try a guided mission: [Learning](06-learning.md).

## The top bar

The top bar stays visible in every mode.

| Control | What it does |
| --- | --- |
| Active board | Switches between ESP32-WROOM-32 DevKit and RP2040 Raspberry Pi Pico. Boards, Learn, Quiz and the example list follow this choice. |
| Run / Stop | Compiles and starts the current Workbench project. Turns into Stop while building or running. Shortcut: Ctrl+Enter. |
| Status badge | Shows Idle, Compiling, Running · QEMU, Running · JS or Error. |
| Examples (n) | Lists the ready-made projects for the active board: 42 for ESP32, 3 for Pico. |
| Commands (Ctrl+K) | Opens the command palette. Type to find any command, panel or example. |
| Theme (sun icon) | Switches between dark and light themes. |
| Sign in | Opens the free sign-in window (Google, GitHub or email code). |

Below the bar are the five mode tabs: Boards, Workbench, Learn, Quiz & Assemble, Compare. Each mode has its own address, so you can bookmark or share it.

| Address ending | Opens |
| --- | --- |
| `#boards` | Boards mode |
| `#workbench` | Workbench mode |
| `#learn` | Learn mode |
| `#quiz` | Quiz & Assemble mode |
| `#compare` | Compare mode |
| `?ex=blink#workbench` | The Blink example in the Workbench. Replace `blink` with another example's id. |

## Guest and signed-in use

|  | Guest | Signed in (free) |
| --- | --- | --- |
| Boards, Learn, Quiz, Compare | Yes | Yes |
| Build, wire, run, measure | Yes | Yes |
| Parts | 13 starter parts | Full catalogue |
| Examples | Those built from starter parts | All |
| Save in this browser | Yes | Yes |
| Save to an account, open on another device | No | Yes |

Locked parts and examples show the note "Sign in free to use this part". See [Sign-in](07-saving-and-sharing.md#sign-in).

[screenshot: fig-01.jpg | Boards page overview | The lab in Boards mode: top bar, mode tabs, pin list and 3D board.]
