# Tutorial 2 (intermediate): potentiometer dimmer

This tutorial adds an analog input and a PWM output. A potentiometer on GPIO34 sets the brightness of an LED on GPIO25, and the reading is printed to the Serial tab. It uses only guest parts.

## Parts

| Qty | Part |
| --- | --- |
| 1 | Breadboard 830 |
| 1 | ESP32 DevKit V1 |
| 1 | Potentiometer, 10 kΩ |
| 1 | Resistor, 220 Ω |
| 1 | LED |
| 6 | Wires |

## Connections

| From | To | Why |
| --- | --- | --- |
| DevKit 3V3 | Pot pin 1 | One end of the track at 3.3 V |
| Pot pin 2 | DevKit GND (top header) | The other end at 0 V |
| Pot wiper (W) | DevKit D34 | GPIO34 is ADC1 channel 6 and input only, which suits a sensor |
| DevKit D25 | Resistor pin 1 | GPIO25 is the PWM output |
| Resistor pin 2 | LED anode (A) | Current limit |
| LED cathode (C) | DevKit GND (bottom header) | Return path |

## Steps

1. Click **Missions** and choose **Pot dimmer**. A new project opens with the sketch ready.
2. Click **Wire it for me** once to seat the breadboard and DevKit, or add them from the Parts panel.
3. From the Parts panel add **Potentiometer**, **Resistor** and **LED**. They land in a row to the right of the DevKit.
4. Wire the six connections in the table. Click the first pin, then the second, for each one.
5. Press Esc to deselect, then click **Run**.
6. Click the potentiometer. In the Inspector, drag the **Wiper** slider.
7. Open the **Serial** tab to watch the reading change.

The mission panel also gives exact holes if you prefer to follow them: pot pins in j28, j29 and j30, resistor from j36 to j40, LED anode in i40 and cathode in i41. Column 40 then joins the resistor to the LED without a wire.

## The sketch

The mission's sketch does three things, explained in its **What the code does** panel:

- `analogRead(34)` reads the wiper, from 0 up to 4095;
- `analogWrite(25, raw >> 4)` shifts the reading down to 0–255 and drives GPIO25 as PWM;
- `Serial.println(raw)` prints the reading.

An Arduino C++ sketch with the same behaviour:

```cpp
void setup() {
  Serial.begin(115200);
}
void loop() {
  int raw = analogRead(34);     // 0..4095
  analogWrite(25, raw >> 4);    // 0..255 PWM duty
  Serial.println(raw);
  delay(100);
}
```

## What you should see

- With the wiper at mid-travel the Inspector shows about 1.65 V on W, and the Serial tab prints a value near 1870.
- Moving the slider towards the grounded end drops the voltage and the reading.
- The LED brightness follows the reading.

Which end of the slider is "bright" depends on which pot pin you tied to 3V3. Swap the two outer wires to reverse it.

[screenshot: fig-23.jpg | Pot dimmer running | The pot dimmer running: wiper slider in the Inspector and readings in the Serial tab.]

## Go further

- Probe D25 on the scope. PWM is applied as an average drive, so the trace shows the average level and not individual pulses.
- Open the **Parts list** tab to get a shopping list for the real build.
- Try the **LED fade (LEDC)** example to see hardware PWM fades without a pot.
