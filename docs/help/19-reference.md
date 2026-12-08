# Reference: parts, limits and glossary

## How the simulation works

- **Real firmware.** An ESP32 Arduino sketch is compiled for the real chip (core `esp32:esp32` 3.3.x, board `esp32doit-devkit-v1`) and executed in QEMU.
- **Circuit solver.** The page solves the wired circuit (modified nodal analysis with diode, LED, transistor and capacitor models) and feeds pin voltages back to the firmware in lock-step.
- **Three run modes.** Arduino C++ (ESP32), JavaScript (browser), and Circuit only (no code) for pure analog circuits.
- **Instruments.** Serial monitor, 4-channel oscilloscope, 8-channel logic analyser with UART and I²C decode, network log, and a live Inspector for voltages.

## Parts catalogue

Parts in bold work without an account. All others need a free sign-in.

| Group | Parts |
| --- | --- |
| Boards | **Breadboard 830**, **ESP32 DevKit V1**, **Raspberry Pi Pico** |
| Passive | **Resistor**, Capacitor, Ceramic capacitor, Electrolytic capacitor, Inductor, Crystal HC-49, Resistor network SIP-9 (bussed) |
| Semiconductors | **LED**, IR LED (TSAL6200), Diode 1N4148, Zener diode, NPN 2N2222, PNP 2N2907, N-MOSFET AO3400, RGB LED 5 mm, LED bar graph 10-segment, Diode 1N4007, Schottky diode 1N5819, NPN 2N3904, PNP 2N3906, Darlington TIP120, MOSFET IRLZ44N, Optocoupler PC817 |
| Input | **Pushbutton 6 mm**, **Key (2-pin tactile)**, **Potentiometer**, Slide switch SPDT, Photoresistor (LDR), Keypad 4×4 membrane, Toggle switch (SPST), Rotary encoder KY-040, Analog joystick, Trimmer pot 3296, DIP switch 4-way, DIP switch 8-way, Tactile button 12 mm, Self-locking push switch, Reed switch, Tilt switch SW-520D |
| Power | **3.3 V supply**, **5 V supply**, **Ground**, Battery / LiPo, LDO MCP1700 / AP2112 3.3 V, 9 V battery (PP3), AA battery pack, Coin cell CR2032, Bench power supply (adjustable), Regulator LM7805, Regulator AMS1117-3.3, Buck converter LM2596, Fuse (glass 5×20), Li-ion 18650 cell + holder |
| Output | **Buzzer (active)**, Incandescent lamp, DC motor (hobby) |
| Instruments | Voltmeter, Ammeter, Oscilloscope probe, Digital multimeter (V/A/Ω) |
| I2C / Displays | OLED SSD1306 128×64, BME280, MPU6050, LCD 16×2 I2C, LCD 20×4 I2C |
| SPI / Displays / Storage | TFT ILI9341 240×320, MCP3008 8-channel ADC, microSD card module |
| Motors / LEDs | Servo SG90, NeoPixel strip WS2812B, NeoPixel ring WS2812B |
| Sensors | DHT22, DHT11, DS18B20, HC-SR04 ultrasonic, PIR HC-SR501, LDR module, Soil moisture (capacitive), MQ-2 gas / smoke, Sound sensor (LM393), IR receiver VS1838B, BMP280, HX711 + load cell, Photodiode BPW34, Phototransistor PT334, Thermistor NTC 10k |
| Displays | 7-segment digit, TM1637 4-digit display, MAX7219 8×8 LED matrix |
| ICs | 7400, 7402, 7404, 7408, 7432, 7486 logic gates, 74HC595, 74HC165, CD4017, CD4511, NE555 timer, LM358 op-amp, LM393 comparator, PCF8574, MCP23017, 24C32 EEPROM, DS3231 RTC |
| Motors / Actuators | Relay module 1-channel, Relay module 2-channel, Buzzer (passive), Vibration motor, Solenoid, L298N H-bridge, L293D driver, ULN2003 stepper driver, Stepper 28BYJ-48, A4988 stepper driver, Stepper NEMA17 |
| Misc | **Text label** |

## Status badge values

| Badge | Meaning |
| --- | --- |
| Idle | Nothing is running |
| Compiling | The server is building the Arduino C++ sketch |
| Running · QEMU | Real firmware is running on the virtual ESP32 |
| Running · JS | A JavaScript sketch is running in the browser |
| Error | The build or run failed. Read the Build log. |

## Breadboard hole names

Missions refer to holes by row letter and column number, such as `i5`. Rows a–e sit above the centre gap and rows f–j below it. Columns run 1 to 63. The five holes of one column on one side of the gap are connected.

## Glossary

| Term | Meaning |
| --- | --- |
| ADC | Analog-to-digital converter. Turns a voltage into a number, 0–4095 on the ESP32. |
| Anode / cathode | The positive and negative legs of an LED or diode |
| arduino-cli | The command-line Arduino build tool the server uses to compile sketches |
| BOM | Bill of materials, shown in the Parts list tab |
| GPIO | General-purpose input/output pin |
| I²C, SPI, UART | Serial buses for talking to sensors, displays and computers |
| LEDC | The ESP32's PWM peripheral |
| Pull-up | A resistor that holds an input HIGH until a button pulls it LOW. `INPUT_PULLUP` enables the internal one. |
| PWM | Pulse-width modulation. Fast on/off switching that sets average power, used for dimming. |
| QEMU | The emulator that runs the compiled ESP32 firmware |
| Sketch | The Arduino word for a program |
| Strapping pin | A pin whose level at reset selects a boot option |
| Wiper | The moving contact of a potentiometer |

## What the simulation does not model

The lab is explicit about its limits. Keep these in mind before trusting a result.

- **Radio.** The 802.11 radio is not emulated: no scan, RSSI or access point. Bluetooth is not modelled.
- **Analog details.** No ADC noise. PWM reaches the circuit as an average level, not a per-cycle waveform.
- **On-chip peripherals.** Touch pins, the DAC, the hall sensor and deep-sleep currents are not modelled.
- **Board parts.** The regulator, USB bridge, and EN and BOOT buttons are drawn but not simulated.
- **Pico.** JavaScript sketches only. PIO is not modelled, and PWM frequency and resolution calls are not provided.
- **Modules.** Displays and sensors answer their bus protocol but are simplified. For example, the MPU6050 has no FIFO or DMP, and the microSD card supports only basic sector reads and writes.

The lab is for learning and trying ideas. Test on a physical board before relying on a design.

## Safety habits to carry to real hardware

- ESP32 and Pico pins are 3.3 V and are not 5 V tolerant.
- Always put a resistor in series with an LED.
- Power sensors from the 3V3 pin unless their datasheet says otherwise.
- Use ADC1 pins for analog sensors in projects that also use Wi-Fi.

The full ESP32 pin table is in [Learn, Quiz & Assemble and Compare in detail](14-learn-quiz-compare.md#esp32-devkit-v1-pin-reference).
