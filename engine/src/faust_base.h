// Minimal Faust architecture: the base classes the generated module code expects.
#pragma once

#ifndef FAUSTFLOAT
#define FAUSTFLOAT float
#endif

struct Soundfile;

class Meta {
 public:
  virtual ~Meta() = default;
  virtual void declare(const char* key, const char* value) = 0;
};

class UI {
 public:
  virtual ~UI() = default;
  virtual void openTabBox(const char*) {}
  virtual void openHorizontalBox(const char*) {}
  virtual void openVerticalBox(const char*) {}
  virtual void closeBox() {}
  virtual void addButton(const char*, FAUSTFLOAT*) {}
  virtual void addCheckButton(const char*, FAUSTFLOAT*) {}
  virtual void addVerticalSlider(const char*, FAUSTFLOAT*, FAUSTFLOAT, FAUSTFLOAT, FAUSTFLOAT,
                                 FAUSTFLOAT) {}
  virtual void addHorizontalSlider(const char*, FAUSTFLOAT*, FAUSTFLOAT, FAUSTFLOAT, FAUSTFLOAT,
                                   FAUSTFLOAT) {}
  virtual void addNumEntry(const char*, FAUSTFLOAT*, FAUSTFLOAT, FAUSTFLOAT, FAUSTFLOAT,
                           FAUSTFLOAT) {}
  virtual void addHorizontalBargraph(const char*, FAUSTFLOAT*, FAUSTFLOAT, FAUSTFLOAT) {}
  virtual void addVerticalBargraph(const char*, FAUSTFLOAT*, FAUSTFLOAT, FAUSTFLOAT) {}
  virtual void addSoundfile(const char*, const char*, Soundfile**) {}
  virtual void declare(FAUSTFLOAT*, const char*, const char*) {}
};

class dsp {
 public:
  virtual ~dsp() = default;
};
