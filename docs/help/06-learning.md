# Learning

The lab has guided ways to learn as well as free building. This page covers **Missions**, **Learn**, the quizzes, **Quiz & Assemble** and **Compare**.

## Missions

A mission is a short guided build. It gives you steps, and checks your circuit as you go.

1. In **Workbench**, click **Missions** in the toolbar. (Board cards on **Start a circuit** also offer missions.)
2. The **Missions** panel opens. Each mission shows a level (**Easy** or **Medium**), a title and a short summary.
3. Choose a mission and follow its steps, for example "Seat the DevKit" and "Place the resistor and LED".
4. While the lab looks at your work it shows **Checking the circuit…**.
5. Click **Close** to close the panel.

**Start over** asks: "Start this mission over from step 1? Your code edits stay."

ESP32 missions:

| Mission | Level | What you build |
|---|---|---|
| Blink an external LED | Easy | "GPIO2 blinks an LED through 220 Ω." |
| Button to LED | Easy | "A press on GPIO2 lights the LED on GPIO13." |
| Pot dimmer | Medium | "A potentiometer on GPIO34 sets PWM brightness on GPIO25." |
| Serial hello | Easy | "The sketch prints one line on the serial port." |
| Buzzer beep | Medium | "GPIO4 beeps an active buzzer." |

Pico missions:

| Mission | Level | What you build |
|---|---|---|
| Blink an external LED | Easy | "GP15, physical pin 20, blinks an LED. The onboard LED blinks with it." |
| Button to LED | Easy | "A button on GP15 lights the LED on GP16." |
| Light sensor | Medium | "An LDR on GP26 (ADC0, physical pin 31) lights an LED when it gets dark." |

All of these are free without an account except **Light sensor**, which uses a part that needs a free sign-in.

## Learn

**Learn** in the top bar (or **Learn this board** on a board card) teaches you about the board itself.

It has three tabs:

- **Pinout**: what each pin is and does.
- **Power**: how the board is powered.
- **What is emulated**: which parts of the board the lab imitates.

**Show pins** filters which pins are shown. **Lesson notes** opens notes for the lesson, and **Take the quiz** starts a quiz on what you read.

If the pin information is missing you see "The pin data for this board could not be loaded."

## Quiz

The **Quiz** link on a board card asks questions one at a time, shown as "Question n of m".

If you pick a wrong answer you see: "Not that one. You can still find it, and this question will not count as a first try." Keep going until you find the right one.

## Quiz & Assemble

**Quiz & Assemble** in the top bar has two modes.

### Find the part

You are asked to find a part on the 3D board.

- **Hint** gives a clue. You can use it up to 3 times.
- **Show me** shows the answer.
- **Next** moves to the next round.
- **Start over** begins again.

The screen shows your progress and result, such as "Round n of m" and "You scored …".

### Assemble & solder

You build the board in 3D from a tray of parts.

1. The lab says "The kit is in the tray. Pick the ringed part to begin." Pick the part that has a ring around it.
2. Place it on the outlined footprint on the board.
3. Heat the pad with the soldering iron for about a second.
4. Follow the on-screen messages for the next part.

There is an optional **Challenge**. When you clear the board you see "Board cleared. Every part is back in the tray."

## Compare

**Compare** in the top bar puts the ESP32 and the Pico side by side so you can see how they differ. From there you can inspect a board in 3D or click **Start Guided Mission**.

If the board information is missing you see "The board data could not be loaded."

## More detail

- Every control in Learn, Quiz & Assemble and Compare: [Learn, Quiz & Assemble and Compare in detail](14-learn-quiz-compare.md).
- The 3D board explorer: [Boards mode](13-boards-mode.md).
- Step-by-step builds: [Tutorial 1](16-tutorial-blink.md), [Tutorial 2](17-tutorial-pot-dimmer.md) and [Tutorial 3](18-tutorial-traffic-light.md).
- The mission panel buttons: [Examples and missions](15-examples-and-missions.md#missions).
