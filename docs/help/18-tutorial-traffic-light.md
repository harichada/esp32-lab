# Tutorial 3 (complex): traffic light with pedestrian crossing

This project runs real Arduino C++ firmware in QEMU. It drives five LEDs and a buzzer from a state machine and reads a pushbutton with an internal pull-up. It has 15 components and uses only guest parts.

## Parts

| Qty | Part |
| --- | --- |
| 1 | ESP32 DevKit V1 |
| 2 | LED, red |
| 1 | LED, yellow |
| 2 | LED, green |
| 5 | Resistor, 220 Ω |
| 1 | Resistor, 100 Ω |
| 1 | Pushbutton 6 mm |
| 1 | Buzzer (active) |
| 7 | Ground symbols (or one ground rail) |
| 3 | Text labels (optional) |

## Connections

Each LED has its own 220 Ω resistor between the GPIO and the anode. Each cathode goes to ground.

| DevKit pin | Goes to | Role |
| --- | --- | --- |
| D27 | 220 Ω → red LED → GND | Cars: red |
| D26 | 220 Ω → yellow LED → GND | Cars: yellow |
| D25 | 220 Ω → green LED → GND | Cars: green |
| D33 | 220 Ω → green LED → GND | Pedestrian: WALK |
| D32 | 220 Ω → red LED → GND | Pedestrian: DON'T WALK |
| D14 | Pushbutton → GND | Request button, `INPUT_PULLUP`, hotkey w |
| D4 | 100 Ω → buzzer → GND | Crossing beeper |

## Option A: start from the example

1. Open **Examples** and choose **Traffic light + pedestrian button**, or go to `?ex=traffic#workbench`.
2. Click **Make a copy**. The project is now yours and saved locally.
3. Click **Run**. The status reads Compiling, then Running · QEMU. The first build takes several seconds.
4. Press and hold the **w** key, or hold the mouse on the WALK button, for about a second.
5. Watch the lights and the Serial tab.

## Option B: build it from a blank project

1. On the Workbench start page click **New blank project**.
2. From the Parts panel add five LEDs, six resistors, a pushbutton and a buzzer. Place the **Ground** symbol wherever a part needs a return path.
3. Select each LED and set its colour in the Inspector. Set one resistor to 100 Ω for the buzzer.
4. Wire each row of the connections table. Choose a wire colour per signal from the list beside **Wire** to keep the drawing readable.
5. Add **Text label** parts such as "CARS" and "PEDESTRIAN" to document the layout.
6. Open the **Code** tab, set **Run as** to Arduino C++ (ESP32), and paste the sketch below.
7. Click **Run**.

[screenshot: fig-24.jpg | Traffic light circuit | The traffic-light circuit in 2D view.]

## The sketch

```cpp
// Traffic light with pedestrian crossing.
// Car lights: red D27, yellow D26, green D25.  Pedestrian: WALK (green) D33, DON'T WALK (red) D32.
// Request button on D14 (to GND, internal pull-up).  Buzzer on D4 ticks while it's safe to cross.
const int CAR_R = 27, CAR_Y = 26, CAR_G = 25, PED_G = 33, PED_R = 32, BTN = 14, BUZ = 4;

enum State { CARS_GO, CARS_YELLOW, ALL_RED, WALK, WALK_FLASH, ALL_RED2, RED_YELLOW };
const char *NAMES[] = { "cars GO", "cars YELLOW", "all red", "WALK", "walk ending (flashing)", "all red", "red+yellow (get ready)" };
const unsigned long DUR[] = { 4000, 1500, 1000, 4000, 2500, 1000, 800 };   // ms per state (CARS_GO is the minimum green)

State st = CARS_GO;
unsigned long since = 0;
bool request = false;

void lights(bool r, bool y, bool g, bool pg, bool pr) {
  digitalWrite(CAR_R, r); digitalWrite(CAR_Y, y); digitalWrite(CAR_G, g);
  digitalWrite(PED_G, pg); digitalWrite(PED_R, pr);
}

void enter(State s) {
  st = s; since = millis();
  Serial.printf("[%6lu ms] %s\n", since, NAMES[s]);
  switch (s) {
    case CARS_GO:     lights(0, 0, 1, 0, 1); break;
    case CARS_YELLOW: lights(0, 1, 0, 0, 1); break;
    case ALL_RED:     lights(1, 0, 0, 0, 1); break;
    case WALK:        lights(1, 0, 0, 1, 0); request = false; break;
    case WALK_FLASH:  lights(1, 0, 0, 1, 0); break;
    case ALL_RED2:    lights(1, 0, 0, 0, 1); noTone(BUZ); break;
    case RED_YELLOW:  lights(1, 1, 0, 0, 1); break;
  }
}

void setup() {
  Serial.begin(115200);
  for (int p : { CAR_R, CAR_Y, CAR_G, PED_G, PED_R }) pinMode(p, OUTPUT);
  pinMode(BTN, INPUT_PULLUP);
  Serial.println("Traffic light ready - press the WALK button (key w)");
  enter(CARS_GO);
}

void loop() {
  unsigned long t = millis() - since;
  if (digitalRead(BTN) == LOW && !request && st <= CARS_YELLOW) {
    request = true;
    Serial.println("  pedestrian request accepted - WAIT");
    tone(BUZ, 1500, 60);
  }
  switch (st) {
    case CARS_GO:     if (request && t >= DUR[st]) enter(CARS_YELLOW); break;
    case CARS_YELLOW: if (t >= DUR[st]) enter(ALL_RED); break;
    case ALL_RED:     if (t >= DUR[st]) enter(WALK); break;
    case WALK:
      if ((t / 250) % 2 == 0) tone(BUZ, 2000); else noTone(BUZ);   // fast "tick-tock" crossing signal
      if (t >= DUR[st]) enter(WALK_FLASH);
      break;
    case WALK_FLASH: {
      bool on = (t / 300) % 2 == 0;
      digitalWrite(PED_G, on);
      if (on) tone(BUZ, 1000); else noTone(BUZ);
      if (t >= DUR[st]) enter(ALL_RED2);
      break;
    }
    case ALL_RED2:   if (t >= DUR[st]) enter(RED_YELLOW); break;
    case RED_YELLOW: if (t >= DUR[st]) enter(CARS_GO); break;
  }
  delay(10);
}
```

## How the state machine cycles

| State | Duration | Car lights | Pedestrian lights | Buzzer |
| --- | --- | --- | --- | --- |
| cars GO | At least 4.0 s, until a request | Green | DON'T WALK | Short chirp on request |
| cars YELLOW | 1.5 s | Yellow | DON'T WALK | – |
| all red | 1.0 s | Red | DON'T WALK | – |
| WALK | 4.0 s | Red | WALK | Fast tick |
| walk ending | 2.5 s | Red | WALK, flashing | Slow beep |
| all red | 1.0 s | Red | DON'T WALK | – |
| red + yellow | 0.8 s | Red and yellow | DON'T WALK | – |

## What you should see

The Serial tab first shows the ESP32 boot log, then the sketch's own lines. The output looks like this:

```text
[compiled ; starting QEMU]
[qemu] qemu started
rst:0x1 (POWERON_RESET),boot:0x12 (SPI_FAST_FLASH_BOOT)
...
Traffic light ready - press the WALK button (key w)
[   108 ms] cars GO
  pedestrian request accepted - WAIT
[ 31771 ms] cars YELLOW
[ 33272 ms] all red
[ 34272 ms] WALK
```

A quick tap may be missed. Hold the button or the key briefly.

[screenshot: fig-25.jpg | Traffic light WALK phase | WALK phase: car light red, pedestrian light green, state changes logged in the Serial tab.]

## Go further

- Open the **Logic** tab and map D0–D4 to GPIO 25, 26, 27, 32 and 33 to see the whole sequence as a timing diagram.
- Open **Build log** to read the compiler output. It names the board (`esp32:esp32:esp32doit-devkit-v1`) and the core version.
- Change the `DUR[]` values and run again to retime the junction.
- Try **Simon memory game** and **Morse code transceiver**, the other advanced projects that work without an account.
