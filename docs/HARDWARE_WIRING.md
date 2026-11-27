# MediGuard – Hardware Wiring Guide (Verified Components)

## Verified Components
1. **MCU**: ESP32-WROOM-32 DevKit V1 (30-pin, CH340C USB-C)
2. **Display**: 16×2 LCD + `HW-61` I2C Backpack (`PCF8574T`, I2C address `0x27`, 5V logic with 4.7kΩ pull-ups)
3. **Level Shifter**: 4-Channel Bidirectional Logic Level Converter (`3.3V ↔ 5V`)
4. **Transistor**: `2N2222A` NPN (TO-92 package)
5. **Resistor**: `1 kΩ` (1 piece)
6. **Diode**: `1N4007` flyback protection diode (1 piece)
7. **Buzzer**: Existing 2-wire `HXD` buzzer (Red = `+`, Yellow = `-`)

> **Important Pre-Check (LCD + I2C Module):**
> In your photos, the 16×2 LCD and the `HW-61` (`PCF8574T`) I2C backpack are currently separate.
> Before wiring, the 16 header pins of the `HW-61` module must be soldered to pins `1–16` on the back of the 16×2 LCD (aligning `HW-61` `GND/VCC/SDA/SCL` + potentiometer side with LCD pin `1` (`VSS`), and the `LED` jumper side with LCD pin `16` (`K`)). Loose jumper pressure is unreliable for I2C.

---

## 1. Common Ground & Power Rails (Breadboard)
- Connect ESP32 **`GND`** → Breadboard **Blue (`-`) Rail**.
- Connect ESP32 **`3V3`** → Breadboard **3.3V** (or directly to Level Converter `LV`).
- Connect ESP32 **`VIN`** (5V from USB-C) → Breadboard **Red (`+`) 5V Rail**.

---

## 2. 16×2 I2C LCD Wiring (via 4-Channel Logic Level Converter)

| From | Signal | To |
| :--- | :--- | :--- |
| ESP32 `3V3` | 3.3V Reference | Level Converter `LV` |
| Breadboard `GND` | Ground | Level Converter `GND` (LV side) |
| ESP32 `D21` (GPIO 21) | I2C SDA (3.3V) | Level Converter `LV1` |
| ESP32 `D22` (GPIO 22) | I2C SCL (3.3V) | Level Converter `LV2` |
| Breadboard `5V` (`VIN`) | 5V Reference | Level Converter `HV` |
| Breadboard `GND` | Common Ground | Level Converter `GND` (HV side) |
| Level Converter `HV1` | I2C SDA (5V) | LCD I2C `SDA` |
| Level Converter `HV2` | I2C SCL (5V) | LCD I2C `SCL` |
| Breadboard `5V` (`VIN`) | LCD Power | LCD I2C `VCC` |
| Breadboard `GND` | LCD Ground | LCD I2C `GND` |

---

## 3. Buzzer Driver Circuit (`2N2222A` NPN Transistor)

### `2N2222A` Pinout (Flat printed face toward you, legs pointing down)
- **Left Pin (1)**: **Emitter (E)**
- **Middle Pin (2)**: **Base (B)**
- **Right Pin (3)**: **Collector (C)**

### Connections
| Component / Pin | Connects To |
| :--- | :--- |
| ESP32 **`D25`** (GPIO 25) | One side of **`1 kΩ`** resistor |
| Other side of **`1 kΩ`** resistor | `2N2222A` **Middle Pin (Base)** |
| `2N2222A` **Left Pin (Emitter)** | Breadboard **`GND`** |
| `2N2222A` **Right Pin (Collector)** | **Buzzer Yellow Wire (`-`)** |
| Breadboard **`5V`** (`VIN`) | **Buzzer Red Wire (`+`)** |
| **`1N4007` Diode** (Silver/White band = Cathode) | **Cathode (silver band)** → **Buzzer Red (`+` / 5V)**; **Anode (black side)** → **Buzzer Yellow (`-` / Collector)** |

---

## 4. Quick Safety Checklist Before Plugging USB-C
1. Verify `2N2222A` flat side faces you: Left = GND, Middle = 1kΩ resistor, Right = Buzzer Yellow (`-`).
2. Verify `1N4007` silver band is on the `5V` (Red wire) side — **never** reversed across 5V to GND.
3. Verify `3V3` goes ONLY to `LV` (never `5V` directly into ESP32 `3V3` or `D21`/`D22`/`D25`).
4. Double-check Common Ground connects ESP32 `GND`, Level Converter `GND`, LCD `GND`, and `2N2222A` Emitter.
