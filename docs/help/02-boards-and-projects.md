# Boards and projects

A project is one circuit together with its code. This page explains the three kinds of project (ESP32, Raspberry Pi Pico and Basic circuit), how to open examples, how to start a blank project, and how **My Projects** keeps your work.

## The three kinds of project

### ESP32

- You write Arduino C++.
- The site builds your code for an ESP32 DevKit V1 and runs it on a virtual ESP32.
- On the **Start a circuit** page its card is **ESP32 DevKit**: "Arduino sketches on the DevKit V1, from Blink through sensors and games." After you pick it, the mode line reads **Arduino C++ · Virtual ESP32**.

### Raspberry Pi Pico

- The starter examples are written in JavaScript and run inside your browser. The commands `pinMode`, `digitalWrite` and `analogRead` work the way they do on a real Pico with Arduino.
- Its card is **Raspberry Pi Pico**: "RP2040 sketches in the browser. Pico Blink lights an LED on GP15 and the onboard LED." After you pick it, the mode line reads **JavaScript · Browser simulation**.
- The virtual ESP32 (QEMU) is for ESP32 only.
- If a Pico project is written as Arduino C++ (with `void setup` and `void loop`), the site may offer a Pico emulator instead of the JavaScript runtime. See [Writing and running code](04-writing-and-running-code.md#run-as).

### Basic circuit

- There is no microcontroller and nothing to compile.
- The circuit is solved live. Press switches, turn knobs, and watch LEDs and meters respond.
- Too much current can burn out LEDs, resistors and lamps. See [Burned parts](03-building-circuits.md#burned-parts).

## Pick or change your board

1. Click **Workbench** in the top bar to reach **Start a circuit**.
2. Click a board card.
3. To switch later, click **Change board** on the same page, or use the board menu in the top bar (**ESP32-WROOM-32 DevKit** or **RP2040 Raspberry Pi Pico**).

The **Open editor** button on **Start a circuit** opens the editor. If you have no project open, it starts a blank one for the board you last chose.

These links pick a board for you: https://esp32lab.duckdns.org/?board=esp32 and https://esp32lab.duckdns.org/?board=pico

## Examples

Examples are ready-made projects you can run and learn from.

To open one:

1. Click **Examples** in the top bar. This switches to **Workbench** and opens the example list. (The classic toolbar has an **Examples** control too.)
2. Choose an example.

On the **Start a circuit** page, the chosen board's examples also appear under **Start**, **Beginner**, **Intermediate** and **Advanced**.

ESP32 examples:

- Blink
- Button + LED
- Potentiometer → LED PWM
- Pot → PWM (JS sketch)
- LED fade (LEDC)
- I2C OLED + BME280 + MPU6050
- SPI TFT + MCP3008 + SD (FAT16 image)
- RC charging (scope)
- Transistor switch
- Wi-Fi/IR TV Remote
- ★ Traffic light + pedestrian button
- 🎮 Reaction-time game (OLED)
- 🎮 Simon memory game
- ★ OLED weather station (BME280)
- 🎮 Electronic dice (OLED + shake)
- ★ OLED stopwatch with laps
- ★ LED bar-graph VU meter
- ★ Morse code transceiver
- 🎮 Snake game (OLED)
- 🎮 Pong vs the ESP32 (OLED + pot)
- ★ Bubble spirit level (MPU6050)
- ★ Servo knob + radar sweep
- ★ NeoPixel ring light show
- ★ 16×2 LCD clock + menu
- ★ DHT22 thermostat (LCD)
- ★ Keypad door lock (4×4 keypad + LCD + servo)
- Blank

Pico examples: **Pico Blink**, **Pico button**, **Pico pot**.

Many of the richer examples use parts that need a free account. Without signing in you can still open the free starters such as Blink. See [Guest parts](10-troubleshooting-faq.md#a-part-or-example-is-locked).

### Examples are read-only

An example shows **EXAMPLE · READ-ONLY** and a **Make a copy** button. You cannot change the example itself.

- Click **Make a copy** to get your own version.
- Or just start editing. The site makes a copy into **My Projects** for you.
- **Save** on an example also makes a copy.

## Start a blank project

There are two ways, and they behave differently.

**From Start a circuit:** click **New blank project**. This starts a blank project for the board you have chosen. It does not always ask what kind of project you want.

**From My Projects (asks what you are building):**

1. Click **Projects** in the classic toolbar. The **My Projects** window opens.
2. Click **＋ New blank**.
3. The **New blank project** window asks **What are you building?** Choose one:
   - **Basic circuit** (tag **No code**): "An empty breadboard with no microcontroller. Add batteries, resistors, LEDs, switches and meters. The circuit is solved live, with nothing to compile."
   - **ESP32** (tag **Real firmware**): "An ESP32 DevKit V1 on a breadboard with an empty sketch. Your Arduino code is compiled and run on an emulated ESP32 (QEMU)."
   - **Raspberry Pi Pico** (tag **JS sketch**): "A Pico on a breadboard with an empty JavaScript sketch. pinMode, digitalWrite and analogRead follow the arduino-pico core. QEMU stays ESP32-only."

[screenshot: the New blank project chooser with its three options]

**Cancel**, **✕** or the Esc key closes the chooser and leaves your current project as it was.

## My Projects

**My Projects** is the list of projects stored in this browser on this device.

1. Click **Projects** in the classic toolbar. (Its tooltip reads "My Projects: open, rename, duplicate, delete, export/import".)
2. The window titled **My Projects** opens.

[screenshot: fig-26.jpg | My Projects | My Projects after the three tutorials.]

At the top are **＋ New blank** and **Import JSON / diagram.json**. Each project has:

- **Open**: open it in the editor.
- **Rename**: change its name.
- **Duplicate**: make a second copy.
- **Export**: download it as a file.
- **Delete**: remove it. The site asks "Delete this project? (Export it first if you want a backup)".

If the list is empty it says: "No projects yet. Open an example and press “Make a copy” (or just start editing it)."

Projects in **My Projects** live in your browser's storage. They are not guaranteed to last: clearing browser data removes them. To keep a backup, see [Saving and sharing](07-saving-and-sharing.md).
