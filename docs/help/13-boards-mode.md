# Boards mode: the 3D board explorer

Boards mode is a 3D explorer for the selected board. Use it to learn where each part and pin sits before you wire anything.

## Screen layout

- **Left panel.** Board name and dimensions, then every header pin as a button, grouped by row and listed from the USB end. Pin colours mark power, ground and control pins.
- **Centre.** The 3D model with a label on each major part and dimension lines.
- **Bottom toolbar.** Camera and display controls.
- **Right card.** Appears when you select a part or pin.

## Moving the camera

| Action | Mouse | Keyboard |
| --- | --- | --- |
| Orbit | Drag | Arrow keys |
| Zoom | Scroll wheel | + and − |
| Reset | Reset button | Home |

| Toolbar button | Effect |
| --- | --- |
| 3/4 Hero | Angled overview, the default |
| Top / Bottom / Front | Straight-on views |
| Auto-rotate | Slowly spins the board |
| Fit all | Frames the whole board |
| Reset | Returns to the default camera |
| X-ray | Shows an illustration of the copper under the solder mask. It is not the maker's artwork. |
| Dimensions | Shows or hides the measurement lines |

## Parts on the ESP32 DevKit V1

Click a label on the model, or a name in the list, to fly to that part and open its card.

| Part | What it does |
| --- | --- |
| ESP32-WROOM-32 module | The microcontroller module: CPU, flash and radio |
| RF shield | Metal can over the chip and flash |
| PCB antenna | The Wi-Fi and Bluetooth antenna trace |
| Micro-USB | 5 V power and the serial link to a computer |
| CP2102 USB-to-UART bridge | Turns USB into the UART0 serial link on TX0 and RX0. Also drives EN and GPIO0 so an upload tool can reset the chip. |
| AMS1117 3.3 V regulator | Drops the 5 V USB supply to the 3.3 V the ESP32 runs on |
| EN button | Reset |
| BOOT button | GPIO0. Held during reset, it starts serial download mode. |
| Power LED | Lit whenever the board has power |
| On-board LED (GPIO2) | The blue LED, `LED_BUILTIN` in Arduino sketches |

## Pin cards

Click a pin, for example **D2**, to open its card. The card shows:

- the GPIO number and capability tags, such as Digital, ADC2 ch 2, PWM and Strapping;
- a plain-language note about quirks, such as shared ADC channels or boot behaviour;
- **Solved voltage**: the live voltage on that pin in the Workbench circuit, when a circuit with this board is running.

Each part card also carries an emulation label, such as "Visual only", so you know whether the lab models the part's behaviour.

[screenshot: fig-02.jpg | Pin D2 detail card | Pin D2 selected: capability tags, notes and the solved-voltage readout.]

[screenshot: fig-03.jpg | Top view with X-ray | Top view with X-ray on, showing the illustrated copper.]

## Dimension sources

Open **Where the dimensions come from** at the bottom of the left panel for the sources: Espressif datasheets, the Arduino-ESP32 core, and typical measured outlines for the carrier board.
