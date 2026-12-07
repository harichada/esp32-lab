# Oscilloscope (Scope)

The **Scope** tab is an oscilloscope: an instrument that draws how a voltage changes over time. Use it to see a pin blinking, an LED fading, a capacitor charging, or a serial message going out. This page shows how to attach a signal, read the screen, and use the extra tools: measurements, cursors, trigger, FFT, the logic analyzer and the telemetry strip.

## Open the Scope

1. Go to **Workbench** and open a project.
2. Click the **Scope** tab at the bottom. On a phone, tap **More**, then **Scope** under **Panels**.
3. Click **Run** in the top bar so there is a signal to look at.

The instrument is labeled **MSO-4** and **MIXED-SIGNAL · 4 CH · 8 D**. That means four voltage channels (**CH1** to **CH4**) and eight on/off logic channels.

## Attach a signal

A probe is the connection between a point in your circuit and a Scope channel. With no probes the screen says "NO PROBES — press ⌁ PROBE, then click any pin or wire · or Inspector → ⌁".

1. Press **⌁ PROBE**. The screen says "PROBE ARMED — click a pin or wire on the circuit".
2. Click a pin or a wire on the circuit.
3. The signal appears as **CH1**. The channel row shows where it is attached, for example "LED1.A".

Other ways to attach a signal:

- Select a part, then press **⌁** beside a pin in the **Inspector** pin table (tooltip "Probe on scope").
- Select a wire, then press **⌁ Probe on scope** in the **Inspector**.
- Press the **⌁** button on an empty channel row (tooltip "Arm probe for this channel") to choose which channel the next click fills.
- With the Scope open, press P to arm or disarm the probe. Esc cancels.
- In the **3D** view, press **⌁ Probe**, click a wire or pin, then pick **CH1** to **CH4**.

To remove a probe, press the remove button on its channel row (tooltip "Remove probe").

## Get a clear picture quickly

Press **AUTOSET**. The Scope chooses a time scale and a voltage scale that fit the signal, and sets the trigger for you. Try this first whenever the trace looks flat, squashed or too fast to read.

## The buttons along the top

| Button | What it does |
|---|---|
| **⌁ PROBE** | Arms the probe. Your next click on a pin or wire attaches it. |
| **AUTOSET** | Picks scales that fit the signal. |
| **SINGLE** | Captures one event and then holds the picture. Good for something that happens once. |
| **RUN** | Starts and stops the display. When the Scope has focus, the space bar does the same. |
| **PERSIST** | Keeps older traces faintly on screen, so you can see how a signal varies. |
| **CURSORS** | Shows two movable lines for measuring time and voltage. |
| **FFT** | Shows which frequencies make up the selected channel. |
| **LOGIC** | Opens the logic analyzer. |
| **CSV ⤓** | Downloads what is on screen as a spreadsheet file. |
| **CLR** | Clears the captured data. |

A status word shows what the Scope is doing: **AUTO** (drawing continuously), **WAIT** (waiting for the trigger), **ARMED** (waiting for a single capture) or **TRIG'D** (the trigger was found).

## Set the scales

The screen is divided into squares called divisions. Two settings say what one division is worth.

**Time, under HORIZONTAL**

- The time setting runs from 1 µs to 1 s per division. Use **−** and **+** or the list.
- **POS** slides the picture left and right.
- With the mouse over the screen, the scroll wheel changes the time setting.

**Voltage, on each channel row**

- Each channel has its own volts-per-division setting, from 10 mV to 5 V. Use **−** and **+** or the list.
- The channel's **POS** buttons move its trace up and down.
- Hold Shift and use the scroll wheel to change the voltage setting of the selected channel.

Click a channel row to select it. The selected channel is the one that cursors, **FFT** and Shift+wheel act on.

## Trigger: hold a repeating signal still

Without a trigger, a repeating signal slides across the screen. The trigger tells the Scope to start each sweep at the same point on the signal, so the picture stands still.

Under **TRIGGER**:

- The list chooses which channel to watch, **CH1** to **CH4**.
- **↑** starts the sweep when the signal rises through the level. **↓** starts it when the signal falls.
- **LVL** sets the level, in volts. A small marker at the right edge of the screen shows it.
- **AUTO** keeps drawing even when no trigger is found. **NORM** draws only when the trigger is found, and otherwise shows **WAIT**.

For a 3.3 V digital signal, a level around half way (about 1.6 V) works well. **AUTOSET** sets this for you.

## Measurements

The **MEASURE** box shows numbers for each attached channel. Until a signal is attached it says "Probe a signal to see Vpp, Vrms, frequency, duty…".

| Reading | Meaning |
|---|---|
| **Vpp** | Peak to peak: the highest voltage minus the lowest. |
| **Vmax** | The highest voltage. |
| **Vmin** | The lowest voltage. |
| **Vavg** | The average voltage. |
| **Vrms** | The effective (RMS) voltage, useful for comparing with a steady voltage. |
| **Freq** | How many times the signal repeats each second. |
| **Period** | How long one repeat takes. |
| **Duty** | For an on/off signal, the share of the time it is on. A dimmed LED driven by PWM shows its brightness here. |

## Cursors

1. Press **CURSORS**. Two dashed lines appear, marked **A** and **B**.
2. Drag each line to the points you want to compare.
3. Read the results on the screen:
   - **ΔT**: the time between the two lines.
   - **1/ΔT**: that time as a frequency.
   - **A·CH** and **B·CH**: the voltage of the selected channel at each line.
   - **ΔV**: the difference between those voltages.

Press **CURSORS** again to hide them.

## FFT

Press **FFT** to add a second graph under the trace. It shows the frequency content of the selected channel: a peak at each frequency that is present in the signal. Press **FFT** again to hide it.

## Logic analyzer

A logic analyzer shows pins as simply on or off, which suits digital signals. This one follows the ESP32's own GPIO pins, so no probes are needed. It is headed **LOGIC · ESP32 GPIO**.

1. Press **LOGIC**.
2. Eight rows appear, **D0** to **D7**. To begin with they follow GPIO 2, 4, 5, 18, 19, 21, 22 and 23.
3. Use the list beside each row to choose a different GPIO.

### Decode a message

**DECODE** turns the on/off pattern into the bytes being sent.

- **UART** (serial): choose the row that carries the data under **RX**, and the speed under **BAUD** (300, 1200, 2400, 9600, 19200 or 115200). The baud must match the speed your sketch uses.
- **I²C**: choose the rows for **SDA** and **SCL**. When you pick I²C the Scope looks for GPIO 21 and GPIO 22, the usual I²C pins on the ESP32.
- **none** turns decoding off.

The decoded values are drawn in boxes along the rows.

## Telemetry strip

The telemetry strip keeps a small live reading on screen even when the Scope tab is closed.

- On a channel row, press the pin button (tooltip "Pin to telemetry strip").
- Or press **📌** beside a pin or wire in the **Inspector**.

The strip is headed **TELEMETRY** and shows each pinned signal's name, its current value and a small graph. Press the pinned item's button (tooltip "Unpin") to remove it.

## Save what you see

Press **CSV ⤓** to download the part of the capture that is on screen. The file opens in any spreadsheet program. Its name starts with `scope_` followed by the date and time.

## Infrared signals

Projects that use an infrared LED also show a heading "IR waveform (last RMT frame on the IR LED)", with the last infrared message that was sent.

## If the screen is blank or hard to read

1. Is the project running? The top bar should read **Running**.
2. Is a probe attached? An unused channel row says "unassigned".
3. Press **AUTOSET**.
4. If the status says **WAIT**, the trigger is not being met. Switch the trigger to **AUTO**, or move **LVL** to a voltage the signal actually crosses.
5. If the trace is a flat line, the signal may truly be steady. Check the circuit, and check that your code changes that pin.
6. If the display is stopped, press **RUN**.
