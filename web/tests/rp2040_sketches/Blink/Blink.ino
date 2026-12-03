// Test firmware for the RP2040 emulator: the LED and the first serial port.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial1.begin(115200);
  Serial1.println("hello from the pico");
}
int n = 0;
void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(250);
  digitalWrite(LED_BUILTIN, LOW);
  delay(250);
  Serial1.print("blink ");
  Serial1.println(++n);
}
