// Improved Arduino sketch with proper key naming and error handling

const int UPDATE_INTERVAL = 100; // 10 Hz
const long BAUD_RATE = 115200;
const int NUM_SENSORS = 30;

unsigned long lastUpdate = 0;

void setup() {
  Serial.begin(BAUD_RATE);
  
  // Wait for serial port to connect
  while (!Serial) {
    delay(10);
  }
  
  delay(2000);  // Allow USB to stabilize
  
  // Seed random with analog noise
  randomSeed(analogRead(A0) + analogRead(A1) + analogRead(A2));
  
  // Send ready status with proper key format
  Serial.println("{\"status\":\"ready\",\"sensors\":30,\"rate\":10}");
  Serial.flush();
}

void loop() {
  unsigned long currentTime = millis();
  
  // Non-blocking delay using millis()
  if (currentTime - lastUpdate >= UPDATE_INTERVAL) {
    lastUpdate = currentTime;
    
    sendSensorData();
  }
}

void sendSensorData() {
  // Build JSON string with correct key format (sensor_1 instead of s1)
  String jsonData = "{";
  
  for (int i = 1; i <= NUM_SENSORS; i++) {
    jsonData += "\"sensor_" + String(i) + "\":";
    jsonData += String(random(0, 101));
    
    if (i < NUM_SENSORS) {
      jsonData += ",";
    }
  }
  
  jsonData += "}";
  
  // Send data
  Serial.println(jsonData);
  Serial.flush();
  
  // Check for incoming commands (optional enhancement)
  if (Serial.available() > 0) {
    handleSerialCommand();
  }
}

void handleSerialCommand() {
  String command = Serial.readStringUntil('\n');
  command.trim();
  
  if (command == "PING") {
    Serial.println("{\"status\":\"pong\"}");
  } else if (command == "RESET") {
    Serial.println("{\"status\":\"reset\"}");
    randomSeed(analogRead(A0) + analogRead(A1));
  }
  
  Serial.flush();
}