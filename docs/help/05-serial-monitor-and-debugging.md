# Serial monitor and debugging

The tabs at the bottom of the workbench help you see what your project is doing. This page covers **Serial**, **Scope**, **Network**, **Devices** and **Parts list**, and mentions **Build log** and **About**.

The full row of tabs is: **Code**, **Serial**, **Network**, **Devices**, **Scope**, **Parts list**, **Build log**, **About**.

## Serial

Serial is the text channel a board uses to send messages. When your code calls something like `Serial.println`, the text appears here.

[screenshot: the Serial panel while Blink is running]

The panel has:

- A log of everything the board has printed.
- A line box labeled **Send to UART0 — Enter**. Type text and press Enter to send it to your program. (UART0 is the board's main serial port.)
- **time**: a checkbox for showing times in the log.
- **follow**: a checkbox that keeps the newest lines in view.
- **@NET**: tick it to also see the raw network messages in Serial. It is off to begin with. Leave it off to keep Serial clean; the **Network** tab shows the same activity in readable form.
- A copy button (tooltip "Copy serial").
- **Clear**: empties the log.

To check that your program is alive:

1. Add a print line to your sketch.
2. Click **Run**.
3. Open **Serial** and look for your text after the start-up lines.

## Scope

**Scope** is an oscilloscope: it draws how a signal changes over time. Use it to see a blinking pin, a fading LED, or a capacitor charging.

On projects that use an infrared LED there is also a heading "IR waveform (last RMT frame on the IR LED)", which shows the last infrared signal that was sent.

To show a signal on the Scope:

1. Open the **Scope** tab. When nothing is attached it says "NO PROBES — press ⌁ PROBE, then click any pin or wire · or Inspector → ⌁".
2. Press **⌁ PROBE**. The Scope says "PROBE ARMED — click a pin or wire on the circuit".
3. Click a pin or a wire on the circuit. It becomes **CH1**, and the channel row shows where it is attached, for example "LED1.A".

The Scope has four channels, **CH1** to **CH4**, so you can watch up to four signals together.

Other ways to attach a signal:

- Select a part, then press **⌁** beside a pin in the **Inspector** pin table. Or select a wire and press **⌁ Probe on scope**.
- Press the **⌁** button on an empty channel row (tooltip "Arm probe for this channel") to choose which channel the next click fills.
- With the Scope open, press P to arm or disarm the probe. Esc cancels.
- In the **3D** view, press **⌁ Probe**, click a wire or pin, then pick **CH1** to **CH4**.

## Network

**Network** shows the **Network log**, with **Copy** and **Clear**. It lists what a network sketch tried to do.

Remember that the Wi-Fi radio is not real hardware. Network sketches talk to pretend devices inside the lab. Real access points and the real internet do not work.

## Devices

**Devices** shows controls for the pretend devices that an example talks to. In the **Wi-Fi/IR TV Remote** example it includes things like a TV power button and a TV PSK entry. These belong to that example; they are not general-purpose tools.

## Parts list

**Parts list** is a bill of materials: a list of every part in the current circuit. It is useful when you want to build the same circuit with real components.

## Build log and About

- **Build log** shows compiler output. See [Writing and running code](04-writing-and-running-code.md#build-log).
- **About** shows information about the site.

## A simple way to find a problem

1. Does it build? If not, read **Build log**.
2. Does it run? The status should read **Running · QEMU** or **Running · JS**.
3. Is the program doing what you think? Add print lines and read **Serial**.
4. Is the circuit right? Check the wiring in **2D**, look at **Warnings**, and see whether a part has burned out. **Reset** repairs burned LEDs.
5. Is the signal right? Look at it in **Scope**.
