// Test firmware for the RP2040 emulator: a button with a pull-up, a pin interrupt, integer and
// floating-point arithmetic, time, and serial input echoed back.
volatile int presses = 0;
void onPress() { presses++; }
void setup() {
  Serial1.begin(115200);
  pinMode(14, INPUT_PULLUP);
  pinMode(15, OUTPUT);
  attachInterrupt(digitalPinToInterrupt(14), onPress, FALLING);
  volatile int a = 1000003, b = 97;
  Serial1.print("div "); Serial1.print(a / b); Serial1.print(" rem "); Serial1.println(a % b);
  volatile int c = -1000003;
  Serial1.print("sdiv "); Serial1.print(c / b); Serial1.print(" srem "); Serial1.println(c % b);
  volatile float f = 3.5f, g = 1.25f;
  Serial1.print("fmul "); Serial1.println(f * g, 4);
  Serial1.print("fdiv "); Serial1.println(f / g, 4);
  volatile double d = 2.0;
  Serial1.print("sqrt "); Serial1.println(sqrt(d), 6);
  Serial1.print("ready at "); Serial1.println(millis() < 1000 ? "boot" : "late");
}
int last = -1;
void loop() {
  digitalWrite(15, digitalRead(14));
  if (presses != last) { last = presses; Serial1.print("presses "); Serial1.println(last); }
  while (Serial1.available()) { int ch = Serial1.read(); Serial1.print("got "); Serial1.println((char)ch); }
  delay(1);
}
