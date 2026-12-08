# Tutorial 1 (basic): blink an external LED

This tutorial builds the simplest useful circuit: GPIO2 drives an LED through a 220 Ω resistor. It takes about five minutes and uses only guest parts.

## Parts

| Qty | Part |
| --- | --- |
| 1 | Breadboard 830 |
| 1 | ESP32 DevKit V1 |
| 1 | Resistor, 220 Ω |
| 1 | LED, red |
| 3 | Wires |

## Connections

| From | To | Why |
| --- | --- | --- |
| DevKit D2 | Resistor pin 1 | GPIO2 supplies about 3.3 V when HIGH |
| Resistor pin 2 | LED anode (A) | The resistor limits the current |
| LED cathode (C) | DevKit GND | Completes the circuit |

## Steps

1. Open **Workbench**, click **Missions**, and choose **Blink an external LED**. A new project opens with the sketch ready and an empty canvas.
2. Close the mission panel, or keep it open to follow its hole-by-hole instructions.
3. Click **Search parts**. Click **Breadboard 830**, then **ESP32 DevKit V1**. The DevKit seats itself at the left end of the breadboard with USB to the left.
4. Type `resistor` in the search box and click **Resistor**. Type `LED` and click **LED**. Both land in free holes to the right of the DevKit.
5. Close the Parts panel. Press Shift+F to fit the circuit to the view.
6. Click the DevKit pin labelled **D2** on the bottom header, then click the left leg of the resistor. A wire appears.
7. Click the right leg of the resistor, then the LED anode.
8. Click the LED cathode, then the DevKit **GND** pin next to 3V3.
9. Click **Run**, or press Ctrl+Enter.

[screenshot: fig-21.jpg | Tutorial 1: parts placed | Breadboard, DevKit, resistor and LED placed, before wiring.]

## The sketch

The mission supplies this JavaScript sketch. It runs in the browser, so it starts at once.

```javascript
// External LED on GPIO2 (DevKit pin D2, hole i5).
// The 220 ohm resistor is in series. HIGH is about 3.3 V.
function setup() {
  pinMode(2, OUTPUT);
}
function loop() {
  digitalWrite(2, HIGH);
  delay(300);
  digitalWrite(2, LOW);
  delay(300);
}
```

To run the same circuit on real firmware, set **Run as** to Arduino C++ (ESP32) and use this sketch:

```cpp
void setup() {
  pinMode(2, OUTPUT);
}
void loop() {
  digitalWrite(2, HIGH);
  delay(300);
  digitalWrite(2, LOW);
  delay(300);
}
```

## What you should see

- The status badge reads Running · JS (or Running · QEMU for C++).
- The external LED and the blue on-board LED blink together, because both sit on GPIO2.
- Wires carrying current animate when the current-flow toggle is on.

[screenshot: fig-22.jpg | Tutorial 1: running | The finished circuit running, LED lit.]

## Go further

- Select the LED and click **Probe on scope**, then open the Scope tab to see the 300 ms square wave.
- Switch to **Sch** to see the schematic.
- Select the resistor and change its resistance in the Inspector. A larger value dims the LED.
- Keep a resistor in series with every LED. The lab burns out an LED that is driven above twice its current rating, and the Inspector lists the warning. **Reset simulation state** repairs it.
