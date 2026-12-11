# Learn, Quiz and Compare in detail

This page describes the three learning modes control by control, with the full ESP32 pin table. For a shorter introduction and the missions, see [Learning](06-learning.md).

## Learn mode

Learn mode puts the board on the left and a reference panel on the right. The panel has three tabs: Pinout, Power and What is emulated. Selecting a row highlights the matching pin or part on the board.

### Pinout tab

The Pinout tab lists every header pin with its GPIO number and functions. Filter chips narrow the list.

| Filter (ESP32 DevKit) | Pins |
| --- | --- |
| All | 30 |
| Power | 4 |
| Digital GPIO | 25 |
| ADC | 15 |
| PWM | 21 |
| I2C/SPI/UART | 10 |
| Strapping & Boot | 5 |

Click a pin row to see its detail below the list. The detail shows what the lab does with each of the pin's functions.

[screenshot: fig-04.jpg | Learn: pinout lesson | Learn mode, Pinout tab, with pin D2 selected.]

### ESP32 DevKit V1 pin reference

| Header label | GPIO | Functions |
| --- | --- | --- |
| VIN | – | Power in, about 5 V |
| 3V3 | – | 3.3 V output |
| GND (two pins) | – | Ground |
| EN | – | Reset (control) |
| D13 | 13 | Digital, ADC2 ch 4, PWM |
| D12 | 12 | Digital, ADC2 ch 5, PWM, strapping |
| D14 | 14 | Digital, ADC2 ch 6, PWM |
| D27 | 27 | Digital, ADC2 ch 7, PWM |
| D26 | 26 | Digital, ADC2 ch 9, PWM |
| D25 | 25 | Digital, ADC2 ch 8, PWM |
| D33 | 33 | Digital, ADC1 ch 5, PWM |
| D32 | 32 | Digital, ADC1 ch 4, PWM |
| D35 | 35 | Digital, ADC1 ch 7, input only |
| D34 | 34 | Digital, ADC1 ch 6, input only |
| VN | 39 | Digital, ADC1 ch 3, input only |
| VP | 36 | Digital, ADC1 ch 0, input only |
| D15 | 15 | Digital, ADC2 ch 3, PWM, strapping |
| D2 | 2 | Digital, ADC2 ch 2, PWM, strapping, on-board LED |
| D4 | 4 | Digital, ADC2 ch 0, PWM |
| RX2 | 16 | Digital, PWM, UART2 RX |
| TX2 | 17 | Digital, PWM, UART2 TX |
| D5 | 5 | Digital, PWM, SPI SS, strapping |
| D18 | 18 | Digital, PWM, SPI SCK |
| D19 | 19 | Digital, PWM, SPI MISO |
| D21 | 21 | Digital, PWM, I2C SDA |
| RX0 | 3 | Digital, PWM, UART0 RX |
| TX0 | 1 | Digital, PWM, UART0 TX |
| D22 | 22 | Digital, PWM, I2C SCL |
| D23 | 23 | Digital, PWM, SPI MOSI |

### Power tab

The Power tab shows how 5 V from USB becomes the 3.3 V the chip runs on. Click a stage to see it on the board.

1. Micro-USB supplies 5 V.
2. A protection diode drops it to just under 5 V. The diode is not on the 3D model.
3. The VIN pin sits at about 5 V.
4. The AMS1117 regulator outputs 3.3 V.
5. The 3V3 pin carries 3.3 V.
6. The ESP32-WROOM-32 module runs from 3.3 V.

The EN pin is listed separately as the control pin. The regulator is visual only: its dropout and heating are not modelled.

[screenshot: fig-05.jpg | Learn: power lesson | Learn mode, Power tab.]

### What is emulated tab

This tab is the lab's own record of how faithfully each feature is simulated. Filter by status, and click **Show** to highlight the feature on the board.

| Feature (ESP32) | Status | In the lab |
| --- | --- | --- |
| Arduino C++ firmware | Fully implemented | Compiled on the server with arduino-cli, runs in Espressif's QEMU |
| Digital GPIO | Fully implemented | Pin writes reach the circuit solver; solved levels are read back in lock-step |
| UART0 serial | Fully implemented | Connected to the Serial tab |
| RMT transmit (IR) | Fully implemented | Frames are decoded and delivered only if the IR LED conducts in the solved circuit |
| ADC | Partially emulated | `analogRead` returns the solved pin voltage. No ADC noise. |
| LEDC PWM | Partially emulated | Duty is applied as an average drive. No per-cycle waveform. |
| Wi-Fi | Partially emulated | `WiFi.begin()` brings up a real lwIP stack over an emulated Ethernet link. No scan, RSSI or access point. |
| USB-to-UART bridge | Visual only | Serial data goes straight from UART0 to the Serial tab |
| 3.3 V regulator | Visual only | Dropout and heating are not modelled |
| EN and BOOT buttons | Visual only | Use Run and Stop to restart firmware |
| 3D board model | Visual only | Drawn from published dimensions |
| Bluetooth | Not supported | Not modelled |
| Touch, DAC, hall sensor | Not supported | Also deep-sleep currents |

[screenshot: fig-06.jpg | What is emulated | Learn mode, What is emulated tab.]

### Lesson notes

Click **Lesson notes** at the bottom of the panel for a one-page lesson on the board. It contains a short summary, a specification table, labelled board highlights, a pin guide, common pitfalls, a first sketch and **Try it** links that open matching examples and missions.

The pitfalls for the ESP32 DevKit are worth knowing before you wire anything:

- The pins are 3.3 V. A 5 V signal on a GPIO can damage a real chip.
- GPIO 34, 35, 36 (VP) and 39 (VN) are input only and have no internal pull-up or pull-down.
- ADC2 pins share the radio. On real hardware `analogRead` fails on them while Wi-Fi is on. Use ADC1 (GPIO 32–36 and 39) for sensors.
- BOOT is GPIO0. Holding it while pressing EN starts serial download mode.

Two more buttons sit beside Lesson notes: **Take the quiz** opens Quiz mode and **Compare boards** opens Compare mode.

[screenshot: fig-07.jpg | Lesson notes | Lesson notes for the ESP32 DevKit V1.]

## Quiz mode

This mode has one exercise: **Find the part**.

### Find the part

The quiz asks eight scenario questions about the board. One example: "The power LED is on, but uploads fail and the Serial Monitor shows nothing. Which part carries serial data between USB and the ESP32?"

Answer by clicking the part or pin on the 3D board, or by choosing it from the Parts and Pins lists on the left. The panel tracks the round, score and streak.

| Button | Effect |
| --- | --- |
| Hint | Gives a clue. An answer after a hint scores no points. |
| Show me | Reveals the answer and flies the camera to it |
| Next | Moves to the next round after an answer |
| Start over | Resets the round, score and streak |

After each answer the panel explains the part, so a wrong answer still teaches something.

[screenshot: fig-08.jpg | Quiz answer feedback | Find the part: the answer highlighted on the board with its explanation.]

## Compare mode

Compare mode is a side-by-side table of the two boards. In each cell the first line describes the real hardware and the "In the lab" line says what the simulator does with it.

Four capability chips sit above the table: **Wi-Fi Built-in**, **Dual-Core**, **PIO State Machines** and **Beginner Friendly**. Click one to see which board has it. Click **Clear** to remove the highlight. "Beginner Friendly" means the lab has an Easy guided mission for that board.

| Feature | ESP32-WROOM-32 DevKit V1 | RP2040 Raspberry Pi Pico |
| --- | --- | --- |
| CPU | Xtensa LX6 | Arm Cortex-M0+ |
| Cores | 2 | 2 |
| Clock | Up to 240 MHz | Up to 133 MHz |
| Flash | 4 MB, inside the module | 2 MB QSPI, a separate chip |
| SRAM | 520 KB | 264 KB |
| Logic voltage | 3.3 V, not 5 V tolerant | 3.3 V, not 5 V tolerant |
| Wireless | Wi-Fi 802.11 b/g/n, Bluetooth 4.2 with BLE | None (the Pico W adds a radio) |
| ADC | 12-bit, 15 header pins | 12-bit, 3 header pins |
| PWM | LEDC, 16 channels, 21 header pins | 8 slices, 16 channels, 26 header pins |
| PIO state machines | None | 8 |
| Code in the lab | Arduino C++ in QEMU: fully implemented | JavaScript runtime in the browser: partially emulated |
| Wireless in the lab | Partially emulated (lwIP over emulated Ethernet) | Not supported |
| Examples in the lab | 44 | 3 |

The last row of the on-screen table gives three shortcuts per board: **Inspect in 3D**, **Start Guided Mission** and **Take Hardware Quiz**.

[screenshot: fig-10.jpg | Compare boards | Compare mode.]
