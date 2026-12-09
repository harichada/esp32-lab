# Workbench tour

A quick tour of every bar, panel and tab in the Workbench. The other pages go deeper: [Building circuits](03-building-circuits.md), [Writing and running code](04-writing-and-running-code.md), [Serial monitor and debugging](05-serial-monitor-and-debugging.md) and [Oscilloscope (Scope)](11-oscilloscope.md).

The Workbench is where you build and run circuits. It has a start page, a project bar, a canvas toolbar, the canvas, side panels and a bottom dock of tabs.

## Start page

With no project open, the Workbench shows **Start a circuit**.

| Control | Effect |
| --- | --- |
| Board cards | Pick ESP32 DevKit or Raspberry Pi Pico. The page then lists only that board's examples. |
| Open Blink | Opens the starter sketch for the chosen board |
| New blank project | Creates an empty project with a breadboard and the board already seated |
| Change board | Returns to the board cards |
| Open editor | Goes straight to the editor |
| Compare / Learn this board / Quiz | Jump to the other modes |
| Example list | Every example, grouped as Start, Beginner, Intermediate and Advanced |

[screenshot: fig-11.jpg | Workbench start page | The Workbench start page.]

## Project bar

The project bar shows the project name on the left and these controls on the right.

| Control | Effect |
| --- | --- |
| Stop | Stops the simulation |
| Restart simulation | Stops and runs again in one step |
| Reset simulation state | Clears simulation state and repairs burned-out parts |
| Boards | Opens the board chooser |
| Projects (folder) | Opens My Projects: open, rename, duplicate, delete, export and import |
| Save | Saves to My Projects in this browser (Ctrl+S). On an example it makes a copy. |
| Download | Downloads the project as a JSON file |
| Import | Loads a project JSON or a `diagram.json` file |
| More | Keyboard shortcuts, Help, and Interface (switches between the two layouts of the site) |
| Sign in | Opens the sign-in window |
| Status dot | Green when the build backend is connected (arduino-cli and QEMU ready) |

On narrow windows some of these buttons move into the **More** menu.

A line under the toolbar shows the project's state: "My project" with the last save time, or "Example … read-only" with a **Make a copy** button.

## Canvas toolbar

| Control | Effect |
| --- | --- |
| Search parts | Opens the Parts library and its search box |
| Missions | Opens the guided missions panel (see [Examples and missions](15-examples-and-missions.md)) |
| Undo / Redo | Ctrl+Z / Ctrl+Y |
| Delete | Deletes the selected part or wire |
| Wire + colour list | Wire tool. Choose auto, green, red, black, blue, yellow, orange, white, purple, gray or brown for new wires. |
| 90° | Keeps wires at right angles |
| Current-flow toggle | Animates current along wires while the circuit runs |
| 2D / Sch / 3D / Breadboard | Switches the view |
| Inspector | Shows or hides the Inspector panel |
| − / % / + | Zoom out, zoom level, zoom in |
| Fit | Fits the circuit to the view (Shift+F) |
| Minimap | Shows or hides the minimap |

[screenshot: fig-12.jpg | Blank editor | The editor with a new blank ESP32 project.]

## Views

| View | What it shows | Editable |
| --- | --- | --- |
| 2D | The breadboard and parts as they look in real life. This is where you build. | Yes |
| Sch | An automatic schematic with standard symbols. **Tidy** re-lays it out. F mirrors a symbol in the drawing only. | View only |
| 3D | A 3D bench with the breadboard, board, parts and jumper wires. Camera buttons: 3/4, Top, Front, Fit all. **Probe** attaches a scope probe. | View only |
| Breadboard | A second schematic layout that follows the breadboard placement | View only |

[screenshot: fig-13.jpg | Schematic view | Schematic view of the Blink circuit.]

[screenshot: fig-14.jpg | 3D view | 3D view of the same circuit.]

## Parts panel

Click **Search parts** to open the Parts library. Type a name, a value or a category, or scroll the groups; click a group's name to fold it. Each part shows its drawing, its name and a short detail. Click a part to add it, or drag it onto the canvas. A new board seats itself on the breadboard, and small parts land in free holes.

The full catalogue is in the [Reference](19-reference.md#parts-catalogue). Parts that need an account show "Sign in free to use this part".

## Selecting, moving and editing

| To do this | Do this |
| --- | --- |
| Select a part or wire | Click it |
| Deselect, or cancel a wire | Esc |
| Move a part | Drag it |
| Rotate a part | R |
| Flip a two-lead part | F |
| Delete the selection | Delete or Backspace |
| Pan the canvas | Drag the background |
| Zoom | + and −, or the scroll wheel |

## Wiring

A wire joins two pins. A pin can be a part's leg, a board header pin or a breadboard hole.

1. Click the first pin.
2. Click empty canvas to add bends, if you want them.
3. Click the second pin. The wire appears.

Double-click a wire to add a bend later. Right-click a wire for its menu. Breadboard holes in the same column half (a–e or f–j) are joined, as on a real breadboard, so two legs in one column need no wire. The long rails at the top and bottom carry power and ground along the board.

## Inspector

Select a part to see it in the Inspector. The panel shows:

- the part's editable properties, such as resistance and power rating for a resistor, colour, forward voltage and maximum current for an LED, or the wiper slider for a potentiometer;
- **Rotate**, **Flip** and **Delete** buttons;
- a live table of each pin's voltage;
- per-pin buttons: **Probe on scope** sends that pin to an oscilloscope channel, and **Pin to telemetry strip** keeps its value on screen;
- a **Warnings** list for shorts, overloads and burned parts.

For the DevKit the Inspector also sets the power source, USB by default.

[screenshot: fig-15.jpg | Parts search and inspector | Parts panel search on the left and the Inspector on the right.]

## Bottom dock

The dock holds the working tabs. The arrow at its right edge collapses or expands it. Ctrl+1, Ctrl+2 and Ctrl+3 toggle the Parts panel, the Inspector and the dock.

| Tab | Contents |
| --- | --- |
| Code | The sketch editor, the file tabs, the **Run as** list and **Advanced** compiler definitions |
| Serial | Output from UART0 and a box to send text to the sketch. Options: time stamps, follow (auto-scroll), @NET (network lines), copy, Clear. |
| Scope | The 4-channel oscilloscope |
| Logic | The 8-channel logic analyser |
| Network | Wi-Fi, DHCP, DNS, TCP, HTTP and UDP events seen by the simulator's network bridge |
| Devices | Virtual network and IR devices, such as the mock TV used by the Wi-Fi/IR TV Remote example |
| Parts list | A bill of materials for the circuit |
| Build log | Compiler output from the last build |
| About | What is emulated, the circuit solver and shortcut notes |

## Code tab and Run as

The Code tab edits `sketch.ino` (Arduino C++) or `sketch.js` (JavaScript). The **+** button adds a file. **Run as** decides how the project runs.

| Run as | Behaviour |
| --- | --- |
| Arduino C++ (ESP32) | The sketch is compiled on the server and runs on the virtual ESP32 in QEMU. Status: Running · QEMU. |
| JavaScript (browser) | The sketch runs in the browser with `setup()` and `loop()` functions and Arduino-style calls: `pinMode`, `digitalWrite`, `digitalRead`, `analogRead`, `analogWrite`, `delay`, `Serial`. No compile step. Status: Running · JS. |
| Circuit only (no code) | No code runs. The circuit alone is simulated, for example a battery, resistor and LED. |

**Advanced** holds a Compiler definitions box for comma-separated flags, such as `SIM`. It affects Arduino C++ builds only.

[screenshot: fig-16.jpg | Code tab | The Code tab with a JavaScript sketch.]

## Oscilloscope

The Scope tab is a 4-channel mixed-signal instrument.

1. Run the circuit.
2. Select a part, then click **Probe on scope** beside a pin in the Inspector. You can also click **PROBE** in the scope and then click a pin or wire.
3. Open the Scope tab. The trace appears on the next free channel.

| Control | Effect |
| --- | --- |
| AUTOSET | Picks time and voltage scales for the signal |
| SINGLE / RUNNING | Captures one sweep, or runs continuously |
| PERSIST | Keeps old traces on screen |
| CURSORS | Adds measurement cursors |
| FFT | Shows the frequency spectrum |
| LOGIC | Shows the digital channels under the analog traces |
| CSV | Downloads the captured samples |
| CLR | Clears the capture |
| Horizontal | Time per division, 1 µs to 1 s |
| Trigger | Source channel, rising or falling edge, Auto or Normal, and level |
| Channel strips | Volts per division (10 mV to 5 V), position, and a live reading |
| Measure | Vpp, Vrms, frequency and duty for the probed signal |

[screenshot: fig-17.jpg | Oscilloscope | Oscilloscope showing the square wave on the LED anode of the Blink circuit.]

## Logic analyser

The Logic tab shows eight digital channels, D0 to D7, each mapped to a GPIO with the lists above the traces. **Decode** can interpret the channels as UART or I²C.

[screenshot: fig-18.jpg | Logic analyser | Logic analyser with GPIO2 toggling.]

## Parts list

The Parts list tab counts the physical parts in the circuit, including an estimate of jumper wires. **Copy list** copies it as text. Each row shows the part's drawing, its quantity and an **Amazon** link that opens a search for a matching part. Supplies, ground symbols, meters and probes are virtual and are not listed. Check pinout and voltage before buying.

[screenshot: fig-19.jpg | Parts list | Parts list for the Blink circuit.]
