# Building circuits

This page shows how to add parts to the breadboard, connect them with wires, look at your circuit in different views, and repair parts that burned out. Everything here happens in **Workbench** mode.

## Add a part

1. Find the parts catalog. In the Glass HUD workbench, use the **Search parts** field in the toolbar. The classic layout has a **Parts library** panel with a search box that reads **Search parts…**. Both use the same catalog.
2. Type a name, or browse the groups.
3. Drag the part onto the canvas, or click it to add it.

The groups are:

| Group | Examples of parts |
|---|---|
| Boards | Breadboard 830, ESP32 DevKit V1, Raspberry Pi Pico |
| Passive | Resistor, Capacitor, Inductor |
| Semiconductors | LED, Diode 1N4148, NPN 2N2222, N-MOSFET AO3400, RGB LED 5 mm |
| Input | Pushbutton 6 mm, Slide switch SPDT, Potentiometer, Photoresistor (LDR), Rotary encoder KY-040 |
| Power | 3.3 V supply, 5 V supply, Battery / LiPo, Ground |
| Output | Buzzer (active) |
| Instruments | Voltmeter, Ammeter, Oscilloscope probe |
| I2C / displays | OLED SSD1306 128×64, BME280 temp/pressure/humidity, LCD 16×2 I2C (PCF8574 + HD44780) |
| SPI / displays / storage | TFT ILI9341 240×320 (SPI), microSD card module (SPI) |
| Motors / LEDs | Servo SG90 (PWM), NeoPixel strip WS2812B, NeoPixel ring WS2812B |
| Motors / actuators | L298N dual H-bridge motor driver, Stepper 28BYJ-48 (5 V, 64:1), Buzzer (passive) 12085 |
| Sensors | DHT22 temp/humidity, Thermistor NTC 10k |
| ICs | PCF8574 I2C 8-bit expander, DS3231 RTC module (I2C) |
| Misc | Text label |

This is a sample, not the full catalog. Search to see everything.

### Parts that need an account

Without signing in you can use: ESP32, breadboard, LED, resistor, pushbutton, potentiometer, buzzer, ground, 3.3 V supply, 5 V supply, text label, Pico, and the 2-pin key used in the Pico button example.

Other parts show **Sign in free to use this part**. Clicking one opens the sign-in window. Signing in is free. See [Sign-in](07-saving-and-sharing.md#sign-in).

## Wire parts together

A wire joins two pins. (A pin is a metal leg or contact on a part.)

1. Click **Wire** in the toolbar if it is not already active.
2. Click a pin.
3. Click another pin. The wire appears.

While wiring:

- Click empty space to add a bend.
- Press Esc to cancel the wire.

The **90°** option keeps wires at right angles.

## Move, rotate and delete

| To do this | Do this |
|---|---|
| Select a part or wire | Click it |
| Deselect | Press Esc |
| Delete the selection | Press Delete or Backspace, or use the delete button in the toolbar |
| Rotate a part | Press R |
| Flip a two-lead part, or mirror a schematic symbol | Press F |
| Add a bend to an existing wire | Double-click the wire |
| Open a wire's menu | Right-click the wire |
| Move around the canvas | Drag the background |
| Undo or redo | Use the undo and redo buttons, or Ctrl Z and Ctrl Y |

## Views

The toolbar has buttons that show the same circuit in different ways.

- **2D**: the breadboard view where you build. This is the main editor.
- **Sch**: the electronic schematic, a diagram that uses standard symbols. Its tooltip reads "Electronic schematic (view only)". You can look, pan and zoom, but you edit in **2D**.
- **3D**: a 3D view of your build. Its tooltip reads "3D cinematic view (WebGL)".

When another view is showing, the classic toolbar offers **View · 2D** to get back.

In the schematic you can choose how it is laid out:

- **Tidy**: a neat arrangement. This is what you get until you choose otherwise.
- **Breadboard**: arranges the schematic like your breadboard.

Zoom and fit controls:

- The zoom buttons zoom in and out.
- **Fit to view** (Shift+F) is the fit button in the zoom controls at the top right of the canvas. It brings the whole circuit into view. On a phone the same button is called **Fit circuit to view**.
- **Fit all** appears in the schematic view once you zoom in. It zooms back out to show the whole schematic, the same as **Fit to view** (on a phone, **Fit circuit to view**). After you click it, the button goes away until you zoom in again.
- In the **3D** view, a separate **Fit all** button frames the whole 3D model.
- The minimap is a small overview of the canvas.

## Edit in the schematic

Schematic editing is an optional feature, so you may not have it yet. When it is on, the hint under the schematic starts with "Drag a part to move it" (on a phone, "Tap a pin, then another pin"), and you can build microcontroller circuits (ESP32, Raspberry Pi Pico, more boards coming) in the schematic as well as on the breadboard. Both views show the same circuit: a change in one appears in the other, and the simulation is the same.

Editing works in the **Tidy** arrangement.

| To do this | Mouse or keyboard | Phone |
|---|---|---|
| Add a part | Pick it in the parts list, then click the sheet. Or drag it from the list onto the sheet | Pick it in the parts list, then tap the sheet |
| Connect two pins | Click a pin, then the other pin. Click the empty sheet on the way to add a corner | Tap a pin, then the other pin |
| Stop drawing a wire | Press Esc | Tap **Cancel** |
| Take the wires off a pin | Click the pin, then press Delete | Tap the pin, then **Disconnect** |
| Remove a connection | Click its line, then press Delete | Tap its line, then **Delete wires** |
| Move a part | Drag it, or select it and use the arrow keys | Drag it |
| Turn a symbol | Select it and press R | Select it and tap **Turn** |
| Select several parts | Shift-click each one, or hold Shift and drag a box | Tap **Multi-select**, then tap each part |
| Duplicate | Ctrl+D (Cmd+D on a Mac) | Tap **Duplicate** |
| Delete a part | Select it and press Delete | Select it and tap **Delete** |
| Change a value | Select the part and use the **Inspector** | The same |
| Fix a loose wire (shown in red) | Click it, then press Delete. Or click it, press C (or choose **Connect**), then click the pin it should go to | Tap it, then **Delete wire** or **Connect** |
| Undo or redo | Ctrl+Z, Ctrl+Y | The undo and redo buttons |

Things to know:

- A part you add in the schematic also appears in the breadboard view, in a free spot where it touches nothing. It is connected only by the wires you draw.
- A connection you make is an ordinary wire. You will see it in the breadboard view too.
- When you delete a part, its wires stay, as jumpers do on a real board. A wire that now leads nowhere is drawn as a short dashed red line with a ring at its end, on the pin it still hangs from. It does no harm on its own, but the next part placed where its free end sits would be connected to it. Delete it, or connect it to the pin you meant.
- Parts that share a breadboard row are connected by the row, not by a wire. To separate them, move one of them in the breadboard view.
- Turning a symbol changes the drawing only. Boards and chips stay upright so their pin names are readable.
- Once you move something, the schematic keeps your arrangement and saves it with the project. **Re-tidy**, next to **Fit all**, puts every part back in the neat arrangement. You can undo it.
- With the keyboard alone: press Tab to reach a part and Enter to select it. Tab then reaches its pins. Press Enter on a pin to start a wire, Tab to the pin you want, and Enter again to connect.
- On a phone, zoom in with two fingers when pins are close together.

## Inspector

The **Inspector** shows details of what you have selected. Before you select anything it reads **Select a part or wire**.

1. Click **Inspector** in the toolbar if it is not showing.
2. Click a part or a wire.
3. Its details appear in the Inspector. On a desktop, selecting a part opens the Inspector for you.

For every part the Inspector has:

- **⟳ Rotate**, **↔ Flip** and **🗑 Delete**. In the schematic, flip becomes **↔ Flip H** and **↕ Flip V**.
- A live readout of what the part is doing.
- A table of its pins. Each pin has **⌁** (tooltip "Probe on scope") to show that pin on the Scope, and **📌** to keep its reading on screen.

For a wire the Inspector has **Colour** swatches, **⌁ Probe on scope**, **📌 Telemetry** and **Delete wire**.

Many parts also have settings you can change. Some examples:

| Part | What you can change |
|---|---|
| ESP32 DevKit V1 | Power |
| Raspberry Pi Pico | Power, Variant |
| Resistor | Resistance (Ω), Power rating (W) |
| Capacitor | Capacitance (F), Type |
| LED | Colour, Vf @20 mA (V), Max current (A) |
| Pushbutton 6 mm, Key (2-pin tactile) | Keyboard key, Label, Cap colour |
| Potentiometer | Resistance (Ω), Wiper |
| Battery / LiPo | Voltage (V), Internal R (Ω), Label |
| Photoresistor (LDR) | Light (lux) |
| DHT22 temp/humidity | Temperature (°C), Humidity (%) |
| BME280 temp/pressure/humidity | I2C address, Temperature (°C), Humidity (%), Pressure (hPa) |
| OLED SSD1306 128×64 | I2C address |
| Servo SG90 (PWM) | Pulse at 0° (µs), Pulse at 180° (µs) |
| NeoPixel strip WS2812B, NeoPixel ring WS2812B | LED count |
| Text label | Text, Size, Colour, Note background |
| Oscilloscope probe | Channel |

Sensor settings such as **Temperature (°C)** or **Light (lux)** let you pretend the surroundings changed, so you can see how your code reacts.

Some parts have nothing to set and show only Rotate, Flip and Delete: the breadboard, the 3.3 V and 5 V supplies, Ground, Slide switch SPDT, Buzzer (active), Voltmeter and Ammeter.

The **Warnings** heading lists problems the lab has noticed in your circuit.

## Burned parts

The lab imitates real electronics, including damage. Too much current can burn out LEDs, resistors and lamps. A common cause is an LED connected to power without a resistor.

To repair them:

1. Click **Reset** in the classic toolbar. Its tooltip reads "Reset simulation state (repairs burned LEDs)".
2. Fix the cause, for example by adding a resistor in line with the LED.

In a basic circuit, **Run** or **Stop** followed by **Run** can also reset the circuit.

## More about wiring

- A pin can be a part's leg, a board header pin or a breadboard hole.
- Breadboard holes in the same column half (a–e or f–j) are joined, as on a real breadboard, so two legs in one column need no wire. The long rails at the top and bottom carry power and ground along the board.
- The list beside **Wire** sets the colour of new wires: auto, green, red, black, blue, yellow, orange, white, purple, gray or brown.
- The current-flow toggle animates current along the wires while the circuit runs.
- A new board seats itself on the breadboard, and small parts land in free holes.

For a table of every toolbar button, see the [Workbench tour](12-workbench-tour.md).
