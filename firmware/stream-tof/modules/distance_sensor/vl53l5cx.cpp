/**
 * @file vl53l5cx.cpp
 * @brief VL53L5CX Multi-Resolution ToF Distance Sensor implementation for Athera
 *
 * TOGETHER Science streaming variant of the bundled Atech driver (see the
 * header). A background FreeRTOS task polls the sensor and caches the latest
 * frame (distance + target status per zone, a frame counter and the capture
 * time). Public methods return cached values for non-blocking access. The grid
 * resolution can be changed at runtime via setGridMode(); the reconfiguration
 * is performed by the ranging task itself so the sensor is only ever touched
 * from one context (no I2C race).
 */

#include "vl53l5cx.h"

static const uint8_t STATUS_VALID = 5;
static const uint8_t STATUS_NO_TARGET = 255;

static void rangeTaskTrampoline(void* param) {
    ((VL53L5CX_Sensor*)param)->_rangeTaskLoop();
}

VL53L5CX_Sensor::VL53L5CX_Sensor(TwoWire& wirePort, GridMode mode)
    : _wire(wirePort)
    , _rangeTask(nullptr)
    , _pendingMode(mode)
    , _reconfigure(false)
    , _dataReady(false)
    , _frame(0)
    , _frameMs(0)
    , _mux(portMUX_INITIALIZER_UNLOCKED)
{
    _configureForMode(mode);
    memset((void*)_distances, 0, sizeof(_distances));
    memset((void*)_status, STATUS_NO_TARGET, sizeof(_status));
}

void VL53L5CX_Sensor::_configureForMode(GridMode mode) {
    _mode = mode;
    _zoneCount = (int)mode;  // enum value == logical zone count
    switch (mode) {
        case GRID_SINGLE: _width = 1; break;
        case GRID_2X2:    _width = 2; break;
        case GRID_4X4:    _width = 4; break;
        case GRID_8X8:    _width = 8; break;
    }
    // Only the full 8x8 grid needs the native 64-zone hardware mode (15 Hz is
    // the sensor's maximum there). Every coarser grid runs on the faster 16-zone
    // (4x4) hardware mode and is down-sampled in software, so it ranges at 30 Hz.
    // The task polls data-ready every 5 ms in both, so a frame waits at most
    // ~5 ms in the sensor before it is read.
    if (mode == GRID_8X8) {
        _hwResolution = 64;
        _hwWidth = 8;
        _rangingHz = 15;
    } else {
        _hwResolution = 16;
        _hwWidth = 4;
        _rangingHz = 30;
    }
    _pollDelayMs = 5;
}

void VL53L5CX_Sensor::_applyMode(GridMode mode) {
    _sensor.stopRanging();
    portENTER_CRITICAL(&_mux);
    _configureForMode(mode);
    memset((void*)_distances, 0, sizeof(_distances));
    memset((void*)_status, STATUS_NO_TARGET, sizeof(_status));
    _dataReady = false;
    portEXIT_CRITICAL(&_mux);
    _sensor.setResolution(_hwResolution);
    _sensor.setRangingFrequency(_rangingHz);
    _sensor.setRangingMode(SF_VL53L5CX_RANGING_MODE::CONTINUOUS);
    _sensor.startRanging();
}

bool VL53L5CX_Sensor::begin() {
    // The Wire bus has already been initialized by codegen for this port —
    // do NOT call _wire.begin() here, that would re-pinmux the bus and break
    // any other I2C device sharing this peripheral.
    Serial.println("Initializing VL53L5CX (this takes a few seconds)...");

    if (!_sensor.begin(0x29, _wire)) {
        Serial.println("VL53L5CX not found!");
        return false;
    }

    _sensor.setResolution(_hwResolution);
    _sensor.setRangingFrequency(_rangingHz);
    _sensor.setRangingMode(SF_VL53L5CX_RANGING_MODE::CONTINUOUS);
    _sensor.startRanging();

    // Start background ranging task on Core 0
    xTaskCreatePinnedToCore(
        rangeTaskTrampoline,
        "VL53L5CX",
        4096,      // Needs more stack for the SparkFun library
        this,
        1,
        &_rangeTask,
        0
    );

    Serial.println("VL53L5CX initialized");
    return true;
}

void VL53L5CX_Sensor::setGridMode(GridMode mode) {
    // Hand the change off to the ranging task — it owns all sensor access, so
    // reconfiguring there avoids racing an in-flight I2C transaction.
    _pendingMode = mode;
    _reconfigure = true;
}

int16_t VL53L5CX_Sensor::getDistance(int zone) {
    if (zone < 0 || zone >= _zoneCount) return -1;
    return _distances[zone];
}

void VL53L5CX_Sensor::getDistanceGrid(int16_t* buffer) {
    portENTER_CRITICAL(&_mux);
    memcpy(buffer, (const void*)_distances, sizeof(int16_t) * _zoneCount);
    portEXIT_CRITICAL(&_mux);
}

int VL53L5CX_Sensor::copyFrame(int16_t* dist, uint8_t* status, uint32_t* frame, uint32_t* ms) {
    portENTER_CRITICAL(&_mux);
    int n = _dataReady ? _zoneCount : 0;
    if (n) {
        memcpy(dist, (const void*)_distances, sizeof(int16_t) * n);
        memcpy(status, (const void*)_status, n);
    }
    *frame = _frame;
    *ms = _frameMs;
    portEXIT_CRITICAL(&_mux);
    return n;
}

bool VL53L5CX_Sensor::isReady() {
    return _dataReady;
}

int16_t VL53L5CX_Sensor::getMinDistance() {
    int16_t minDist = 32767;
    for (int i = 0; i < _zoneCount; i++) {
        if (_distances[i] > 0 && _distances[i] < minDist) {
            minDist = _distances[i];
        }
    }
    return minDist;
}

int16_t VL53L5CX_Sensor::getMaxDistance() {
    int16_t maxDist = 0;
    for (int i = 0; i < _zoneCount; i++) {
        if (_distances[i] > maxDist) {
            maxDist = _distances[i];
        }
    }
    return maxDist;
}

// Copy the raw hardware grid (_hwWidth x _hwWidth) into the logical grid
// (_width x _width). For native modes (8x8, 4x4) this is a straight copy of
// distance and status. For the coarser modes each logical zone reports the
// CLOSEST valid object in its block.
void VL53L5CX_Sensor::_updateGrid(const int16_t* raw, const uint8_t* rawStatus, uint32_t nowMs) {
    int16_t dist[MAX_ZONES];
    uint8_t status[MAX_ZONES];

    if (_width == _hwWidth) {
        for (int i = 0; i < _zoneCount; i++) {
            dist[i] = raw[i];
            status[i] = rawStatus[i];
        }
    } else {
        const int block = _hwWidth / _width;  // 4->2x2: block=2; 4->1x1: block=4
        for (int ly = 0; ly < _width; ly++) {
            for (int lx = 0; lx < _width; lx++) {
                int16_t best = 32767;
                for (int dy = 0; dy < block; dy++) {
                    for (int dx = 0; dx < block; dx++) {
                        int idx = (ly * block + dy) * _hwWidth + (lx * block + dx);
                        int16_t d = raw[idx];
                        uint8_t s = rawStatus[idx];
                        if ((s == 5 || s == 9) && d > 0 && d < best) best = d;
                    }
                }
                int z = ly * _width + lx;
                dist[z] = (best == 32767) ? 0 : best;
                status[z] = (best == 32767) ? STATUS_NO_TARGET : STATUS_VALID;
            }
        }
    }

    portENTER_CRITICAL(&_mux);
    for (int i = 0; i < _zoneCount; i++) {
        _distances[i] = dist[i];
        _status[i] = status[i];
    }
    _frame = _frame + 1;
    _frameMs = nowMs;
    _dataReady = true;
    portEXIT_CRITICAL(&_mux);
}

// ========== Background task ==========

void VL53L5CX_Sensor::_rangeTaskLoop() {
    VL53L5CX_ResultsData results;
    uint8_t rawStatus[MAX_ZONES];

    while (true) {
        // Apply any pending resolution change here, where we're the only
        // context touching the sensor.
        if (_reconfigure) {
            _applyMode(_pendingMode);
            _reconfigure = false;
        }

        if (_sensor.isDataReady()) {
            uint32_t nowMs = millis();
            if (_sensor.getRangingData(&results)) {
                // A zone with no detected target keeps a stale distance in the
                // results: mark it explicitly so the host never reads it as a range.
                for (int i = 0; i < _hwResolution; i++) {
                    rawStatus[i] = results.nb_target_detected[i] ? results.target_status[i] : STATUS_NO_TARGET;
                }
                _updateGrid(results.distance_mm, rawStatus, nowMs);
            }
        }
        vTaskDelay(pdMS_TO_TICKS(_pollDelayMs));
    }
}
