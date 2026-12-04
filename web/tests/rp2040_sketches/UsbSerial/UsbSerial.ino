// Test firmware for the RP2040 emulator: the USB serial port, both ways.
// It builds with either of the core's USB stacks; the Adafruit one needs its header named.
#ifdef USE_TINYUSB
#include <Adafruit_TinyUSB.h>
#endif
int n = 0;
unsigned long last = 0;
void setup() {
  Serial.begin(115200);
  while (!Serial) delay(1);          // waits for a host to open the port
  Serial.println("usb serial is open");
}
void loop() {
  while (Serial.available()) {
    int c = Serial.read();
    Serial.print("got ");
    Serial.println((char)c);
  }
  if (millis() - last >= 100) {
    last = millis();
    Serial.print("tick ");
    Serial.println(++n);
  }
}
