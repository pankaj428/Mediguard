#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <WiFiManager.h>
#include <Preferences.h>
#include <ESPmDNS.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <ArduinoJson.h>
#include "config.h"

// Pin definitions matching verified 30-pin ESP32-WROOM-32 DevKit
static const int PIN_I2C_SDA = 21;   // D21 -> Level Shifter LV1 -> LCD SDA
static const int PIN_I2C_SCL = 22;   // D22 -> Level Shifter LV2 -> LCD SCL
static const int PIN_BUZZER  = 25;   // D25 -> 1k resistor -> 2N2222A Base
static const int PIN_BOOT_BTN = 0;   // Short tap = Next Slide, Hold 3s = Wi-Fi Setup

static const int MAX_SLIDES = 25;

struct LcdSlide {
  String line1;
  String line2;
  uint8_t beeps; // 0 = silent, 2 = expiring <=7d, 3 = expired
};

uint8_t lcdI2cAddr = LCD_I2C_ADDR;
uint8_t lcdBacklightMask = 0x08;
bool lcdReady = false;
Preferences prefs;

LcdSlide slides[MAX_SLIDES];
int slideCount = 0;
int currentSlideIdx = 0;

long lastCommandId = 0;
long lastWifiCmdId = 0;
bool hasUrgentAlert = false;
uint8_t urgentBeeps = 2;
String urgentLine1 = "MEDIGUARD ALERT";
String urgentLine2 = "NO EXPIRING MEDS";
bool buzzerMuted = false;
bool lcdBacklightOn = true;
unsigned long cycleIntervalMs = 4000;

String customServerUrl = "";
String resolvedBaseUrl = API_BASE_URL;

unsigned long lastPollMs = 0;
unsigned long lastLcdUpdateMs = 0;
unsigned long lcdOverrideUntilMs = 0;
unsigned long lastReconnectAttemptMs = 0;
unsigned long bootPressStartMs = 0;
bool bootHandledLongPress = false;
bool wasWifiDisconnected = false;
bool apiHealthy = true;
uint8_t consecutiveApiFailures = 0;
bool useMdnsNext = false;
bool mdnsStarted = false;

// Non-blocking buzzer state machine
int beepStepsRemaining = 0;
bool buzzerOnState = false;
unsigned long lastBeepToggleMs = 0;
unsigned long beepOnDurationMs = 140;
unsigned long beepOffDurationMs = 100;

static const uint8_t LCD_BIT_RS = 0x01;
static const uint8_t LCD_BIT_RW = 0x02;
static const uint8_t LCD_BIT_EN = 0x04;
static const uint8_t LCD_BIT_BL = 0x08;

void lcdExpanderWrite(uint8_t data) {
  Wire.beginTransmission(lcdI2cAddr);
  Wire.write(data | lcdBacklightMask);
  Wire.endTransmission();
}

void lcdWrite4Bits(uint8_t nibbleWithMode) {
  lcdExpanderWrite(nibbleWithMode);
  delayMicroseconds(10);
  lcdExpanderWrite(nibbleWithMode | LCD_BIT_EN);
  delayMicroseconds(50);
  lcdExpanderWrite(nibbleWithMode & ~LCD_BIT_EN);
  delayMicroseconds(100);
}

void lcdSendByte(uint8_t value, uint8_t mode) {
  lcdWrite4Bits((value & 0xF0) | mode);
  lcdWrite4Bits(((value << 4) & 0xF0) | mode);
}

void lcdCommand(uint8_t cmd) {
  lcdSendByte(cmd, 0);
  if (cmd == 0x01 || cmd == 0x02) {
    delay(3);
  }
}

void lcdInitClean(uint8_t addr) {
  lcdI2cAddr = addr;
  lcdBacklightMask = LCD_BIT_BL;
  delay(80);
  lcdExpanderWrite(0x00);
  delay(50);

  // Full HD44780 4-bit software reset sequence
  lcdWrite4Bits(0x30);
  delay(5);
  lcdWrite4Bits(0x30);
  delay(5);
  lcdWrite4Bits(0x30);
  delay(1);
  lcdWrite4Bits(0x20);
  delay(1);

  lcdCommand(0x28); // 4-bit, 2 lines, 5x8 font
  lcdCommand(0x08); // Display off
  lcdCommand(0x01); // Clear display
  lcdCommand(0x06); // Entry mode: increment left-to-right
  lcdCommand(0x0C); // Display ON, cursor OFF, blink OFF
  lcdReady = true;
}

void showLcdLines(const String& line1, const String& line2) {
  if (!lcdReady) return;
  char buf1[17];
  char buf2[17];
  snprintf(buf1, sizeof(buf1), "%-16.16s", line1.c_str());
  snprintf(buf2, sizeof(buf2), "%-16.16s", line2.c_str());

  lcdCommand(0x80); // Row 0, Col 0
  for (int i = 0; i < 16; i++) {
    lcdSendByte((uint8_t)buf1[i], LCD_BIT_RS);
  }
  lcdCommand(0xC0); // Row 1, Col 0
  for (int i = 0; i < 16; i++) {
    lcdSendByte((uint8_t)buf2[i], LCD_BIT_RS);
  }
}

void applyLcdBacklight(bool enabled) {
  lcdBacklightMask = enabled ? LCD_BIT_BL : 0x00;
  if (!lcdReady) return;
  lcdExpanderWrite(0x00);
}

uint8_t detectLcdI2cAddress() {
  uint8_t foundAddr = LCD_I2C_ADDR;
  bool foundAny = false;
  for (uint8_t addr = 0x20; addr <= 0x3F; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("I2C device found at 0x%02X\n", addr);
      foundAddr = addr;
      foundAny = true;
      break;
    }
  }
  if (!foundAny) {
    Serial.println("WARNING: No I2C LCD detected on SDA(D21)/SCL(D22)!");
  }
  return foundAddr;
}

void setBuzzerOutput(bool on) {
  if (BUZZER_IS_ACTIVE) {
    digitalWrite(PIN_BUZZER, on ? HIGH : LOW);
  } else {
    if (on) {
      tone(PIN_BUZZER, 2200);
    } else {
      noTone(PIN_BUZZER);
    }
  }
}

void startBuzzerPattern(int beeps, unsigned long onMs, unsigned long offMs, bool ignoreMute = false) {
  if (beeps <= 0) return;
  if (buzzerMuted && !ignoreMute) return;
  beepStepsRemaining = beeps * 2;
  beepOnDurationMs = onMs;
  beepOffDurationMs = offMs;
  buzzerOnState = false;
  lastBeepToggleMs = 0;
}

void stopBuzzer() {
  beepStepsRemaining = 0;
  buzzerOnState = false;
  setBuzzerOutput(false);
}

void updateBuzzer() {
  if (beepStepsRemaining <= 0) {
    if (buzzerOnState) {
      buzzerOnState = false;
      setBuzzerOutput(false);
    }
    return;
  }

  unsigned long now = millis();
  unsigned long waitMs = buzzerOnState ? beepOnDurationMs : beepOffDurationMs;
  if (lastBeepToggleMs == 0 || (now - lastBeepToggleMs >= waitMs)) {
    buzzerOnState = !buzzerOnState;
    setBuzzerOutput(buzzerOnState);
    lastBeepToggleMs = now;
    beepStepsRemaining--;
  }
}

void resolveServerUrl(bool allowMdnsFallback = false) {
  if (customServerUrl.length() > 7) {
    if (customServerUrl.startsWith("https://") || !allowMdnsFallback) {
      resolvedBaseUrl = customServerUrl;
      return;
    }
  } else if (String(API_BASE_URL).startsWith("https://") || !allowMdnsFallback) {
    resolvedBaseUrl = API_BASE_URL;
    return;
  }

  if (strlen(API_MDNS_HOST) > 0) {
    if (!mdnsStarted) {
      mdnsStarted = MDNS.begin("mediguard-cabinet");
    }
    if (mdnsStarted) {
      IPAddress serverIp = MDNS.queryHost(API_MDNS_HOST);
      if (serverIp != IPAddress(0, 0, 0, 0)) {
        resolvedBaseUrl = "http://" + serverIp.toString() + ":" + String(API_PORT);
        Serial.println("Resolved Mac via mDNS: " + resolvedBaseUrl);
        return;
      }
    }
  }

  if (customServerUrl.length() > 7) {
    resolvedBaseUrl = customServerUrl;
  } else {
    resolvedBaseUrl = API_BASE_URL;
  }
}

bool beginHttpClient(
  HTTPClient& http,
  WiFiClient& plainClient,
  WiFiClientSecure& secureClient,
  const String& url
) {
  http.setReuse(false);
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  if (url.startsWith("https://")) {
    secureClient.setInsecure(); // Render / cloud HTTPS endpoint support
    http.setTimeout(7500);
    return http.begin(secureClient, url);
  }
  http.setTimeout(3500);
  return http.begin(plainClient, url);
}

void postDeviceEvent(const String& eventType, long alertId, const String& summary) {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  String url = resolvedBaseUrl + "/api/iot/events";
  if (!beginHttpClient(http, plainClient, secureClient, url)) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Token", DEVICE_TOKEN);

  JsonDocument doc;
  doc["eventType"] = eventType;
  if (alertId > 0) doc["alertId"] = alertId;
  if (summary.length() > 0) doc["payloadSummary"] = summary;

  String body;
  serializeJson(doc, body);
  http.POST(body);
  http.end();
}

void showSlideAt(int idx) {
  if (slideCount <= 0) return;
  int safeIdx = idx % slideCount;
  LcdSlide& s = slides[safeIdx];
  showLcdLines(s.line1, s.line2);
  if (s.beeps > 0 && !buzzerMuted) {
    startBuzzerPattern(s.beeps, 140, 100);
  }
}

void advanceSlideNow() {
  if (slideCount <= 0) return;
  currentSlideIdx = (currentSlideIdx + 1) % slideCount;
  lastLcdUpdateMs = millis();
  lcdOverrideUntilMs = 0;
  showSlideAt(currentSlideIdx);
}

void startDynamicWifiPortal(bool resetPrevious);

void handleRemoteCommand(const String& cmd, long cmdId) {
  if (cmdId <= lastCommandId || cmdId == 0) return;

  if (lastCommandId == 0 && millis() < 15000) {
    lastCommandId = cmdId;
    return;
  }
  lastCommandId = cmdId;

  Serial.printf("Executing dashboard command #%ld: %s\n", cmdId, cmd.c_str());

  if (cmd == "RING_BUZZER") {
    // Instant Alert trigger: jump to urgent medicine (or safe status) + ring buzzer
    startBuzzerPattern(hasUrgentAlert ? urgentBeeps : 2, 150, 100, true);
    showLcdLines(urgentLine1, urgentLine2);
    lcdOverrideUntilMs = millis() + (hasUrgentAlert ? 5000 : 3000);
    postDeviceEvent("BUZZER_TRIGGERED", 0, "Instant Trigger Alert");
  } else if (cmd == "NEXT_SLIDE") {
    advanceSlideNow();
    postDeviceEvent("LCD_DISPLAYED", 0, "Manual next slide");
  } else if (cmd == "RESET_WIFI") {
    startDynamicWifiPortal(true);
    // Will re-fetch on next poll
  }
}

void handleRemoteWifiUpdate(const String& newSsid, const String& newPass, long wifiId) {
  if (wifiId <= lastWifiCmdId || wifiId == 0 || newSsid.length() == 0) return;

  if (lastWifiCmdId == 0 && millis() < 15000) {
    lastWifiCmdId = wifiId;
    return;
  }
  lastWifiCmdId = wifiId;

  Serial.println("Switching Wi-Fi from dashboard to: " + newSsid);
  showLcdLines("SWITCHING WIFI..", newSsid);

  WiFi.persistent(true);
  WiFi.disconnect(false);
  delay(200);
  WiFi.begin(newSsid.c_str(), newPass.c_str());

  unsigned long startWait = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startWait < 15000) {
    delay(250);
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("Switched to new Wi-Fi! IP: " + WiFi.localIP().toString());
    showLcdLines("WIFI UPDATED!", WiFi.localIP().toString());
    startBuzzerPattern(1, 100, 80, true);
    resolveServerUrl();
    delay(1200);
    postDeviceEvent("WIFI_RECONNECTED", 0, "Switched to " + newSsid);
  } else {
    Serial.println("New Wi-Fi failed; opening MediGuard-Setup portal.");
    startDynamicWifiPortal(true);
  }
}

void fetchAlertsFromBackend() {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  HTTPClient http;
  String url = resolvedBaseUrl + "/api/iot/alerts";
  if (!beginHttpClient(http, plainClient, secureClient, url)) {
    apiHealthy = false;
    return;
  }
  http.addHeader("X-Device-Token", DEVICE_TOKEN);

  int httpCode = http.GET();
  if (httpCode != 200) {
    Serial.printf("API error HTTP %d (%s)\n", httpCode, url.c_str());
    http.end();
    if (consecutiveApiFailures < 255) consecutiveApiFailures++;
    if (consecutiveApiFailures >= 3) {
      apiHealthy = false;
    }
    // Alternate between direct configured IP and mDNS fallback on failures
    useMdnsNext = !useMdnsNext;
    resolveServerUrl(useMdnsNext);
    return;
  }

  String payload = http.getString();
  http.end();

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload);
  if (err) {
    Serial.printf("JSON parse error: %s\n", err.c_str());
    if (consecutiveApiFailures < 255) consecutiveApiFailures++;
    if (consecutiveApiFailures >= 3) {
      apiHealthy = false;
    }
    return;
  }

  bool wasOffline = !apiHealthy;
  consecutiveApiFailures = 0;
  apiHealthy = true;
  if (wasOffline) {
    lastLcdUpdateMs = 0; // Refresh LCD immediately once API recovers
  }

  unsigned long sec = doc["cycleSeconds"] | 4;
  cycleIntervalMs = max(2000UL, sec * 1000UL);

  bool newMute = doc["buzzerMuted"] | false;
  if (newMute && !buzzerMuted) {
    stopBuzzer();
  }
  buzzerMuted = newMute;

  bool newBacklight = doc["lcdBacklight"] | true;
  if (newBacklight != lcdBacklightOn) {
    lcdBacklightOn = newBacklight;
    applyLcdBacklight(lcdBacklightOn);
    Serial.printf("LCD Backlight -> %s\n", lcdBacklightOn ? "ON" : "OFF");
  }

  hasUrgentAlert = doc["hasUrgentAlert"] | false;
  urgentBeeps = doc["urgentBeeps"] | 2;
  urgentLine1 = String((const char*)(doc["urgentLine1"] | "MEDIGUARD ALERT"));
  urgentLine2 = String((const char*)(doc["urgentLine2"] | "NO EXPIRING MEDS"));

  JsonArray slideArr = doc["slides"].as<JsonArray>();
  int count = 0;
  for (JsonObject obj : slideArr) {
    if (count >= MAX_SLIDES) break;
    slides[count].line1 = String((const char*)(obj["line1"] | "MEDIGUARD READY"));
    slides[count].line2 = String((const char*)(obj["line2"] | "ALL MEDS SAFE"));
    slides[count].beeps = obj["beeps"] | 0;
    count++;
  }
  slideCount = count;
  if (currentSlideIdx >= slideCount) {
    currentSlideIdx = 0;
  }

  long cmdId = doc["pendingCommandId"] | 0;
  String cmd = String((const char*)(doc["pendingCommand"] | ""));
  handleRemoteCommand(cmd, cmdId);

  long wifiId = doc["pendingWifiId"] | 0;
  String newSsid = String((const char*)(doc["pendingWifiSsid"] | ""));
  String newPass = String((const char*)(doc["pendingWifiPassword"] | ""));
  handleRemoteWifiUpdate(newSsid, newPass, wifiId);
}

void startDynamicWifiPortal(bool resetPrevious) {
  WiFiManager wm;
  wm.setConnectTimeout(12);
  wm.setConfigPortalTimeout(180);

  wm.setAPCallback([](WiFiManager* mgr) {
    showLcdLines("WIFI SETUP MODE", "JOIN: MediGuard");
    Serial.println("Portal opened: Connect to Wi-Fi 'MediGuard-Setup' (192.168.4.1)");
  });

  char serverBuf[80];
  String defaultUrl = customServerUrl.length() > 7 ? customServerUrl : String(API_BASE_URL);
  strncpy(serverBuf, defaultUrl.c_str(), sizeof(serverBuf) - 1);
  serverBuf[sizeof(serverBuf) - 1] = '\0';

  WiFiManagerParameter customServerParam("server", "Backend URL (optional)", serverBuf, 80);
  wm.addParameter(&customServerParam);

  if (resetPrevious) {
    wm.resetSettings();
    showLcdLines("WIFI RESET!", "JOIN: MediGuard");
    delay(800);
  }

  bool connected = wm.autoConnect("MediGuard-Setup");
  if (connected) {
    WiFi.setSleep(false);
    WiFi.setAutoReconnect(true);
    String entered = String(customServerParam.getValue());
    entered.trim();
    if (entered.length() > 7 && entered != customServerUrl) {
      customServerUrl = entered;
      prefs.putString("api_url", customServerUrl);
    }
    Serial.println("Wi-Fi connected! IP: " + WiFi.localIP().toString());
    showLcdLines("WIFI CONNECTED!", WiFi.localIP().toString());
    resolveServerUrl();
    delay(1200);
  } else {
    Serial.println("Wi-Fi setup portal timed out; retrying in loop.");
    wasWifiDisconnected = true;
  }
}

void checkBootButton() {
  bool pressed = (digitalRead(PIN_BOOT_BTN) == LOW);
  if (pressed) {
    if (bootPressStartMs == 0) {
      bootPressStartMs = millis();
      bootHandledLongPress = false;
    } else if (!bootHandledLongPress && (millis() - bootPressStartMs >= 3000)) {
      bootHandledLongPress = true;
      startDynamicWifiPortal(true);
      fetchAlertsFromBackend();
    }
  } else {
    if (bootPressStartMs != 0 && !bootHandledLongPress && (millis() - bootPressStartMs >= 50)) {
      advanceSlideNow();
    }
    bootPressStartMs = 0;
    bootHandledLongPress = false;
  }
}

void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) {
    if (wasWifiDisconnected) {
      wasWifiDisconnected = false;
      Serial.println("Wi-Fi reconnected: " + WiFi.localIP().toString());
      resolveServerUrl();
      postDeviceEvent("WIFI_RECONNECTED", 0, WiFi.localIP().toString());
      fetchAlertsFromBackend();
    }
    return;
  }

  wasWifiDisconnected = true;
  unsigned long now = millis();
  if (now - lastReconnectAttemptMs >= 5000) {
    lastReconnectAttemptMs = now;
    Serial.println("Attempting Wi-Fi reconnect...");
    WiFi.reconnect();
  }
}

void updateLcdDisplay() {
  unsigned long now = millis();
  if (now < lcdOverrideUntilMs) return;
  if (lastLcdUpdateMs != 0 && (now - lastLcdUpdateMs < cycleIntervalMs)) {
    return;
  }
  lastLcdUpdateMs = now;

  if (WiFi.status() != WL_CONNECTED) {
    showLcdLines("WIFI RECONNECT..", "HOLD BOOT=SETUP");
    return;
  }

  if (!apiHealthy) {
    showLcdLines("SERVER OFFLINE", "RETRYING API...");
    return;
  }

  if (slideCount == 0) {
    showLcdLines("MEDIGUARD READY", "NO MEDS ADDED");
    return;
  }

  showSlideAt(currentSlideIdx);
  currentSlideIdx = (currentSlideIdx + 1) % slideCount;
}

bool tryConnectWifi(const char* ssid, const char* password, unsigned long timeoutMs) {
  if (!ssid || strlen(ssid) == 0) return false;
  String ssidStr = String(ssid);
  if (ssidStr == "YOUR_HOME_WIFI_NAME" || ssidStr == "YOUR_PHONE_WIFI_NAME") {
    return false;
  }

  Serial.println("Trying Wi-Fi: " + ssidStr);
  WiFi.persistent(true);
  WiFi.disconnect(false);
  delay(200);
  WiFi.begin(ssid, password);

  unsigned long startMs = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startMs < timeoutMs) {
    delay(250);
  }
  if (WiFi.status() != WL_CONNECTED) {
    Serial.printf("Wi-Fi %s failed (status=%d)\n", ssid, WiFi.status());
    return false;
  }
  return true;
}

void setup() {
  Serial.begin(115200);
  delay(100); // Allow 5V LCD rail to stabilize after power-on

  pinMode(PIN_BOOT_BTN, INPUT_PULLUP);
  pinMode(PIN_BUZZER, OUTPUT);
  setBuzzerOutput(false);

  prefs.begin("mediguard", false);
  customServerUrl = prefs.getString("api_url", "");
  if (String(API_BASE_URL).startsWith("https://") && customServerUrl.startsWith("http://192.168.")) {
    customServerUrl = "";
    prefs.remove("api_url");
  }

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setClock(50000);
  uint8_t lcdAddr = detectLcdI2cAddress();
  lcdInitClean(lcdAddr);
  applyLcdBacklight(true);
  showLcdLines("MEDIGUARD SMART", "CONNECTING WIFI");

  WiFi.mode(WIFI_STA);
  WiFi.persistent(true);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);

  // 1. Try last saved Wi-Fi credentials (skip immediately if NVS has no saved SSID)
  WiFi.begin();
  unsigned long waitMs = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - waitMs < 6000) {
    if (WiFi.status() == WL_NO_SSID_AVAIL) break;
    delay(250);
  }

  // 2. Try primary hardcoded Wi-Fi (Home Wi-Fi)
  if (WiFi.status() != WL_CONNECTED) {
    tryConnectWifi(WIFI_SSID, WIFI_PASSWORD, 12000);
  }

  // 3. Try secondary hardcoded Wi-Fi (Phone Hotspot for exhibition)
  bool connectedSecondaryWifi = false;
  if (WiFi.status() != WL_CONNECTED) {
    connectedSecondaryWifi = tryConnectWifi(WIFI_SSID_2, WIFI_PASSWORD_2, 12000);
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("Wi-Fi connected! IP: " + WiFi.localIP().toString());
    showLcdLines("WIFI CONNECTED!", WiFi.localIP().toString());
    // Phone hotspot uses dynamic laptop IP, so resolve Mac via mDNS first when on backup Wi-Fi
    resolveServerUrl(connectedSecondaryWifi);
    delay(1200);
    fetchAlertsFromBackend();
  } else {
    WiFi.disconnect(false);
    delay(150);
    startDynamicWifiPortal(false);
    if (WiFi.status() == WL_CONNECTED) {
      fetchAlertsFromBackend();
    }
  }
}

void loop() {
  checkBootButton();
  ensureWifiConnected();
  updateBuzzer();

  unsigned long now = millis();
  if (now - lastPollMs >= POLL_INTERVAL_MS) {
    lastPollMs = now;
    fetchAlertsFromBackend();
  }

  updateLcdDisplay();
  delay(10);
}
