// Stand-ins for the parts this board does not carry: every call does nothing and every reading is "none".
struct LabNoButton {
  bool wasPressed() { return false; }
  bool isPressed() { return false; }
};
struct LabNoKnob : LabNoButton {
  long getPosition() { return 0; }
  template <class... A> void setRingColor(A...) {}
};
struct LabNoScreen {
  template <class... A> void fillRect(A...) {}
  template <class... A> void drawLine(A...) {}
  template <class... A> void fillTriangle(A...) {}
  template <class... A> void fillCircle(A...) {}
  template <class... A> void drawCircle(A...) {}
  template <class... A> void drawRoundRect(A...) {}
  template <class... A> void displayText(A...) {}
  void display() {}
};
struct VL53L5CX_Sensor {
  enum Grid { GRID_4X4, GRID_8X8 };
  float getMinDistance() { return 0; }
  int zoneCount() { return 0; }
  bool isReady() { return false; }
  template <class... A> void getDistanceGrid(A...) {}
  void setGridMode(Grid) {}
};
static LabNoKnob knob;
static LabNoScreen scr;
static VL53L5CX_Sensor dist;
static LabNoButton b2;
static const bool dist_ok = false;
static void lab_button_light(LabNoButton &, int, int, int) {}
