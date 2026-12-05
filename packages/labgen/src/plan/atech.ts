/**
 * Atech modules and boards, copied from the Atech SDK (atech 1.0.0a16): modules from `atech list-modules --json`
 * (robot_arm left out: it needs a separate arm and power supply), boards from atech/catalog/data/boards/*.yaml.
 * Browser-safe data: the server prompt, the plan checks, the port assignment and the Creator all read it.
 */
import type { InputKind } from '@together/labspec';

export interface AtechModule {
  id: string;
  name: string;
  category: string;
  /** Board ports the module occupies: a 2-port module needs an adjacent pair. */
  ports: 1 | 2;
  /** First sentence of the SDK description. */
  about: string;
  /** The LabSpec input this module measures, when a lab can read it as its live input. */
  senses?: InputKind;
}

export const ATECH_MODULES = [
  { id: 'aht20', name: 'AHT20 Temperature & Humidity Sensor', category: 'sensor', ports: 1, about: 'AHT20 integrated temperature + humidity sensor over I2C (address 0x38).', senses: 'temperature' },
  { id: 'button', name: 'Button', category: 'input', ports: 1, about: 'Single digital button input with edge detection.' },
  { id: 'camera', name: 'Camera (OV5640, JPEG over SPI)', category: 'camera', ports: 2, about: 'An OV5640 camera with its own ESP32-S3 co-processor: the module drives the sensor and JPEG-encodes every frame on board, then hands the compressed bytes to this board over a 4-wire SPI link (10 MHz, board is master).' },
  { id: 'dc_motor', name: 'DC Motor', category: 'motor', ports: 1, about: 'H-bridge DC motor driver.' },
  { id: 'distance_sensor', name: 'Distance Sensor (VL53L5CX 8x8 ToF)', category: 'distance', ports: 1, about: 'ST VL53L5CX multi-zone Time-of-Flight distance sensor.', senses: 'distance' },
  { id: 'icm40608', name: '6-Axis IMU (ICM-40608 / LSM6DSOX)', category: 'sensor', ports: 1, about: '6-axis inertial measurement unit: 3-axis accelerometer (±2g), 3-axis gyroscope (±250°/s), and on-die temperature.', senses: 'tilt' },
  { id: 'micro_sd_card', name: 'microSD Card (SPI)', category: 'storage', ports: 2, about: 'Removable microSD storage, FAT16/FAT32 (exFAT is not supported: a 64 GB+ card from the factory is usually exFAT and will not mount until reformatted).' },
  { id: 'microphone', name: 'I2S MEMS Microphone (ICS-43434)', category: 'audio', ports: 2, about: 'I2S MEMS microphone (ICS-43434) for sound-level detection and audio capture.', senses: 'sound' },
  { id: 'neopixel', name: 'NeoPixel 3x3 Grid', category: 'led', ports: 1, about: '3x3 grid of WS2812B / SK6812 LEDs.' },
  { id: 'rotary_encoder', name: 'Rotary Encoder Knob', category: 'input', ports: 2, about: '18-step quadrature rotary encoder with a push-button switch and a 12-LED NeoPixel indicator ring.' },
  { id: 'scd40_air_quality', name: 'SCD40 Air Quality Sensor (CO2)', category: 'sensor', ports: 1, about: 'Sensirion SCD40 NDIR CO2 sensor over I2C (address 0x62) — true CO2 measurement (400-2000 ppm typical), with temperature and humidity returned as calibration byproducts.', senses: 'co2' },
  { id: 'soil_sensor', name: 'Soil Moisture Sensor (two-prong probe, I2C)', category: 'sensor', ports: 1, about: 'A two-prong soil probe on a 70 mm blade.' },
  { id: 'speaker', name: 'I2S Speaker (MAX98357A)', category: 'audio', ports: 2, about: '3W Class-D I2S audio amplifier (MAX98357A) for tones, chords, and full melodies.' },
  { id: 'st7735_tft', name: 'ST7735 TFT Color Display (160x80)', category: 'display', ports: 2, about: '160x80 pixel colour TFT (ST7735 controller, SPI).' },
  { id: 'st7789_tft', name: 'ST7789 TFT Color Display (320x240), the Big Screen', category: 'display', ports: 2, about: '2.0 inch 320x240 IPS colour TFT (ST7789 controller, SPI).' },
  { id: 'stepper_motor', name: 'Stepper Motor Driver (NEMA 17 / TMC2209)', category: 'motor', ports: 2, about: 'Bipolar stepper motor driver (TMC2209) for NEMA 17 motors.' },
] as const satisfies readonly AtechModule[];

export type ModuleId = (typeof ATECH_MODULES)[number]['id'];
export const MODULE_IDS = ATECH_MODULES.map((m) => m.id) as [ModuleId, ...ModuleId[]];
const BY_ID = new Map<string, AtechModule>(ATECH_MODULES.map((m) => [m.id, m]));
export const moduleById = (id: string): AtechModule | undefined => BY_ID.get(id);

export interface BoardDef {
  id: string;
  name: string;
  /** Ports that can host a module, in the board's own order. */
  ports: readonly string[];
  /** Ports on the layout that cannot host a module, with the label the layout shows for them. */
  reserved: readonly { port: string; label: string }[];
  /** Physical layout as in the SDK: slot numbers, "" for a gap, a reserved port's label. */
  layout: readonly (readonly string[])[];
  /** Pairs a 2-port module may span. */
  pairs: readonly (readonly [string, string])[];
}

export const BOARDS = [
  {
    id: '14port',
    name: 'Atech 14-Port Board',
    ports: ['port_1', 'port_2', 'port_3', 'port_4', 'port_5', 'port_6', 'port_7', 'port_9', 'port_10', 'port_11', 'port_13', 'port_14'],
    reserved: [{ port: 'port_8', label: 'USB-C' }, { port: 'port_12', label: 'Restart' }],
    layout: [['9', '10', '11', 'Restart', '13', '14'], ['7', '', '', '', '', 'USB-C'], ['1', '2', '3', '4', '5', '6']],
    pairs: [['port_1', 'port_2'], ['port_2', 'port_3'], ['port_3', 'port_4'], ['port_4', 'port_5'], ['port_5', 'port_6'], ['port_9', 'port_10'], ['port_10', 'port_11'], ['port_13', 'port_14']],
  },
  {
    id: '10port',
    name: 'Atech 10-Port Double-Sided Medium Board',
    ports: ['port_1', 'port_2', 'port_3', 'port_4', 'port_5', 'port_6', 'port_7', 'port_8', 'port_9'],
    reserved: [{ port: 'port_10', label: 'USB-C' }],
    layout: [['1', '2', '3', '4', '5', '6'], ['7', '8', '9', 'USB-C']],
    pairs: [['port_1', 'port_2'], ['port_2', 'port_3'], ['port_4', 'port_5'], ['port_5', 'port_6'], ['port_7', 'port_8']],
  },
  {
    id: '8port',
    name: 'Atech 8-Port Double-Sided Square Small Board',
    ports: ['port_1', 'port_2', 'port_3', 'port_4', 'port_5', 'port_6', 'port_7'],
    reserved: [{ port: 'port_8', label: 'USB-C' }],
    layout: [['1', '2'], ['3', '4'], ['6', '5'], ['USB-C', '7']],
    pairs: [['port_1', 'port_2'], ['port_3', 'port_4'], ['port_5', 'port_6']],
  },
  {
    id: '4port',
    name: 'Atech 4-Port Tiny Double-Sided Board',
    ports: ['port_1', 'port_2', 'port_3'],
    reserved: [{ port: 'port_4', label: 'USB-C' }],
    layout: [['1', '2'], ['3'], ['USB-C']],
    pairs: [['port_1', 'port_2']],
  },
] as const satisfies readonly BoardDef[];

export type BoardId = (typeof BOARDS)[number]['id'];
export const BOARD_IDS = BOARDS.map((b) => b.id) as [BoardId, ...BoardId[]];
/** The board a plan uses when it names none: the largest, the classroom kit's board. */
export const DEFAULT_BOARD: BoardId = '14port';
export const boardById = (id: string): BoardDef | undefined => (BOARDS as readonly BoardDef[]).find((b) => b.id === id);
