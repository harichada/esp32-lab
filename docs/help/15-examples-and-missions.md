# Examples and missions

Examples are finished projects you can run and study. Missions are short guided builds that walk you through wiring a circuit yourself.

## Opening an example

There are four ways to open an example:

- the **Examples (n)** button in the top bar;
- the list on the Workbench start page;
- the command palette (Ctrl+K), by typing part of the name;
- a direct address, `/?ex=<id>#workbench`.

Examples open read-only. Click **Make a copy**, or simply start editing, and the lab copies the example into My Projects.

## ESP32 examples

"Guest" marks examples that run without an account. The others use parts that need a free sign-in.

| Example | Id | Level | Guest |
| --- | --- | --- | --- |
| Blank | `blank` | Start | Yes |
| Blink | `blink` | Beginner | Yes |
| Button + LED | `button` | Beginner | Yes |
| Potentiometer → LED PWM | `pot` | Beginner | Yes |
| Pot → PWM (JS sketch) | `potjs` | Beginner | Yes |
| LED fade (LEDC) | `fade` | Intermediate | Yes |
| I2C OLED + BME280 + MPU6050 | `i2c` | Intermediate |  |
| SPI TFT + MCP3008 + SD (FAT16 image) | `spi` | Intermediate |  |
| RC charging (scope) | `rc` | Intermediate |  |
| Transistor switch | `transistor` | Intermediate |  |
| Reaction-time game (OLED) | `reaction` | Intermediate |  |
| OLED weather station (BME280) | `weather` | Intermediate |  |
| Electronic dice (OLED + shake) | `dice` | Intermediate |  |
| OLED stopwatch with laps | `stopwatch` | Intermediate |  |
| Morse code transceiver | `morse` | Intermediate | Yes |
| Pong vs the ESP32 (OLED + pot) | `pong` | Intermediate |  |
| Bubble spirit level (MPU6050) | `level` | Intermediate |  |
| Servo knob + radar sweep | `servo` | Intermediate |  |
| NeoPixel ring light show | `neoring` | Intermediate |  |
| 16×2 LCD clock + menu | `lcdclock` | Intermediate |  |
| LED + resistor (9 V battery) | `b_led` | Intermediate |  |
| Potentiometer LED dimmer | `b_dimmer` | Intermediate |  |
| Coin-cell LED (no resistor) | `b_coin` | Intermediate |  |
| Wi-Fi/IR TV Remote | `remote` | Advanced |  |
| Traffic light + pedestrian button | `traffic` | Advanced | Yes |
| Simon memory game | `simon` | Advanced | Yes |
| LED bar-graph VU meter | `vumeter` | Advanced |  |
| Snake game (OLED) | `snake` | Advanced |  |
| DHT22 thermostat (LCD) | `thermostat` | Advanced |  |
| Keypad door lock (4×4 keypad + LCD + servo) | `keylock` | Advanced |  |
| Series vs parallel LEDs | `b_series` | Advanced |  |
| Pushbutton lamp + switched motor | `b_lamp` | Advanced |  |
| Transistor night-light (LDR + button) | `b_night` | Advanced |  |
| RC delay LED fade-off | `b_rcfade` | Advanced |  |
| Two-transistor LED flasher (no 555) | `b_blink` | Advanced |  |
| Voltage divider + multimeter | `b_divider` | Advanced |  |
| Sensor panel: joystick, LDR, PIR, HC-SR04, soil (JS) | `sensorsjs` | Advanced |  |
| TM1637 counter + MAX7219 heart (JS) | `displaysjs` | Advanced |  |
| 555 timer LED blinker (no ESP32) | `ic_555blink` | Advanced |  |
| Op-amp test bench (LM358) | `b_opamp` | Advanced |  |
| Op-amp booster with diode clipping | `b_clip` | Advanced |  |
| 74HC595 8-LED chaser (shiftOut) | `ic_595chaser` | Advanced |  |
| Relay + L298N motor + 28BYJ-48 stepper | `act_motion` | Advanced |  |
| Regulated supply + solenoid (fuse, 1N4007, 7805, AMS1117, TIP120) | `b_power` | Advanced |  |

Examples whose ids start with `b_`, and the 555 blinker, are battery or bench circuits that teach electronics without code. A circuit with no sketch uses **Circuit only** mode.

## Pico examples

| Example | Id | Guest |
| --- | --- | --- |
| Pico Blink | `pico-blink` | Yes |
| Pico button + LED | `pico-button` | Yes |
| Pico analog pot | `pico-pot` | Yes |

Pico examples run as JavaScript in the browser.

## Missions

Click **Missions** in the canvas toolbar. Choose the board tab, then a mission. Each mission creates a new project in My Projects with its sketch already written.

| Mission (ESP32 DevKit) | Level | Goal |
| --- | --- | --- |
| Blink an external LED | Easy | GPIO2 blinks an LED through 220 Ω |
| Button to LED | Easy | A press on GPIO2 lights the LED on GPIO13 |
| Pot dimmer | Medium | A potentiometer on GPIO34 sets PWM brightness on GPIO25 |
| Serial hello | Easy | The sketch prints one line on the serial port |
| Buzzer beep | Medium | GPIO4 beeps an active buzzer |

The mission panel lists numbered steps. Each step says which part goes in which breadboard hole. Below the steps:

| Button | Effect |
| --- | --- |
| Wire it for me | Completes the current step for you. It does not replace your code. |
| Run | Runs the project |
| Edit code | Opens the sketch in the Code tab |
| All missions | Returns to the mission list |
| Start over | Clears the build and returns to step 1 |

**What the code does** explains the sketch line by line. Closing the panel keeps your step and your edits.

[screenshot: fig-20.jpg | Missions panel | The Missions panel with the Blink an external LED mission open.]

## Two examples to try after you sign in

### Signed-in example: OLED weather station

Open **Examples** and choose **OLED weather station (BME280)**. The circuit has the DevKit, an SSD1306 OLED and a BME280 sensor on the same I2C bus, plus a PAGE pushbutton.

1. Press **Run**. The first build takes about half a minute, then the status pill shows Running · QEMU.
2. The OLED shows temperature, humidity, pressure and a comfort line. The Serial tab prints one line a second, such as `T=23.5 C RH=45 % P=1013.2 hPa → Steady`.
3. Click the BME280. An **Environment** card opens with Temperature, Humidity and Pressure sliders. The Inspector shows the sensor's I2C address (0x76) and a running transaction count.
4. Drag a slider and watch the OLED, the serial line and the forecast follow.
5. Press the PAGE button, or the **n** key, to switch between the overview and the history graphs.

[screenshot: fig-32.jpg | Weather station running | The weather station running on the emulator, with live readings on the OLED and in the Serial tab.]

[screenshot: fig-33.jpg | BME280 environment sliders | The BME280 selected: the Environment card and the Inspector both set what the sensor reports.]

### Signed-in example: keypad door lock

Choose **Keypad door lock (4×4 keypad + LCD + servo)**. A real Keypad.h sketch scans the membrane keypad on eight GPIOs, shows prompts on a 16×2 I2C LCD and moves a servo bolt. A red LED means locked and a green LED means open.

1. Press **Run** and wait for Running · QEMU. The LCD shows "Enter PIN, #=OK".
2. Enter the demo PIN shown on the canvas note, then **#**. Click the keys or type them on your keyboard.
3. The servo swings the bolt open and the green LED lights. **\*** clears the entry and **A** locks again.

Press each key firmly for a moment. A very short press can be missed.

[screenshot: fig-34.jpg | Keypad door lock running | The keypad door lock running, with typed digits shown as stars on the LCD.]
