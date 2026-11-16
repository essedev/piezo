// Adapts a Faust-generated class to a rack module and describes its type from its metadata.
#pragma once

#include <algorithm>
#include <cstdlib>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "faust_base.h"
#include "module.h"

namespace piezo {

namespace faust_detail {

struct Zone {
  FAUSTFLOAT* zone;
  ParamSpec spec;
};

// Collects the parameters in declaration order, with the metadata declared before each one.
class ParamCollector final : public UI {
 public:
  std::vector<Zone> zones;

  void declare(FAUSTFLOAT* zone, const char* key, const char* value) override {
    pending_.push_back({zone, key, value});
  }
  void addHorizontalSlider(const char* id, FAUSTFLOAT* zone, FAUSTFLOAT init, FAUSTFLOAT min,
                           FAUSTFLOAT max, FAUSTFLOAT step) override {
    add(id, zone, init, min, max, step);
  }
  void addVerticalSlider(const char* id, FAUSTFLOAT* zone, FAUSTFLOAT init, FAUSTFLOAT min,
                         FAUSTFLOAT max, FAUSTFLOAT step) override {
    add(id, zone, init, min, max, step);
  }
  void addNumEntry(const char* id, FAUSTFLOAT* zone, FAUSTFLOAT init, FAUSTFLOAT min,
                   FAUSTFLOAT max, FAUSTFLOAT step) override {
    add(id, zone, init, min, max, step);
  }
  void addCheckButton(const char* id, FAUSTFLOAT* zone) override { add(id, zone, 0, 0, 1, 1); }

 private:
  struct Pending {
    FAUSTFLOAT* zone;
    std::string key;
    std::string value;
  };
  std::vector<Pending> pending_;

  void add(const char* id, FAUSTFLOAT* zone, float init, float min, float max, float step) {
    ParamSpec spec{id, id, "", min, max, init, step, false};
    for (const Pending& p : pending_) {
      if (p.zone != zone) continue;
      if (p.key == "label") spec.label = p.value;
      if (p.key == "unit") spec.unit = p.value;
      if (p.key == "scale") spec.log_scale = p.value == "log";
    }
    zones.push_back({zone, std::move(spec)});
  }
};

class MetaCollector final : public Meta {
 public:
  std::string name, label, kind, jargon, family, behavior, columns, inputs, outputs;

  void declare(const char* key, const char* value) override {
    std::string k = key;
    if (k == "name") name = value;
    if (k == "piezo_label") label = value;
    if (k == "piezo_kind") kind = value;
    if (k == "piezo_jargon") jargon = value;
    if (k == "piezo_family") family = value;
    if (k == "piezo_behavior") behavior = value;
    if (k == "piezo_columns") columns = value;
    if (k == "piezo_inputs") inputs = value;
    if (k == "piezo_outputs") outputs = value;
  }
};

inline std::optional<Signal> parse_signal(const std::string& text) {
  if (text == "audio") return Signal::kAudio;
  if (text == "control") return Signal::kControl;
  if (text == "gate") return Signal::kGate;
  return std::nullopt;
}

// Parses "id=Label:signal,id=Label:signal" into ports; empty if an item lacks its label or
// its signal, or names an unknown signal: every port must say what it carries.
inline std::optional<std::vector<PortSpec>> parse_ports(const std::string& text) {
  std::vector<PortSpec> ports;
  size_t start = 0;
  while (start < text.size()) {
    size_t end = text.find(',', start);
    if (end == std::string::npos) end = text.size();
    std::string item = text.substr(start, end - start);
    size_t eq = item.find('=');
    size_t colon = item.rfind(':');
    if (eq == std::string::npos || colon == std::string::npos || colon < eq) return std::nullopt;
    std::optional<Signal> signal = parse_signal(item.substr(colon + 1));
    if (!signal) return std::nullopt;
    ports.push_back({item.substr(0, eq), item.substr(eq + 1, colon - eq - 1), *signal});
    start = end + 1;
  }
  return ports;
}

}  // namespace faust_detail

template <class Dsp>
class FaustModule final : public Module {
 public:
  void init(float sample_rate) override {
    dsp_.init(static_cast<int>(sample_rate));
    faust_detail::ParamCollector collector;
    dsp_.buildUserInterface(&collector);
    zones_ = std::move(collector.zones);
  }

  void set_param(int index, float value) override {
    if (index < 0 || index >= static_cast<int>(zones_.size())) return;
    const ParamSpec& spec = zones_[index].spec;
    *zones_[index].zone = std::clamp(value, spec.min, spec.max);
  }

  void process(const float* const* in, float* const* out) override {
    // Faust reads inputs only; the generated signature is just not const-correct.
    dsp_.compute(kBlock, const_cast<FAUSTFLOAT**>(in), const_cast<FAUSTFLOAT**>(out));
  }

 private:
  Dsp dsp_;
  std::vector<faust_detail::Zone> zones_;
};

// Builds the type from the Faust metadata; empty if the declared ports do not match the DSP
// or do not say what signal they carry.
template <class Dsp>
std::optional<ModuleType> describe_faust() {
  Dsp probe;
  faust_detail::MetaCollector meta;
  probe.metadata(&meta);
  faust_detail::ParamCollector params;
  probe.buildUserInterface(&params);

  ModuleType type;
  type.id = meta.name;
  type.label = meta.label.empty() ? meta.name : meta.label;
  type.kind = meta.kind;
  type.jargon = meta.jargon;
  type.family = meta.family;
  type.behavior = meta.behavior;
  type.columns = meta.columns.empty() ? 0 : std::atoi(meta.columns.c_str());
  std::optional<std::vector<PortSpec>> inputs = faust_detail::parse_ports(meta.inputs);
  std::optional<std::vector<PortSpec>> outputs = faust_detail::parse_ports(meta.outputs);
  if (!inputs || !outputs) return std::nullopt;
  type.inputs = std::move(*inputs);
  type.outputs = std::move(*outputs);
  for (const faust_detail::Zone& z : params.zones) type.params.push_back(z.spec);
  type.create = []() -> std::unique_ptr<Module> { return std::make_unique<FaustModule<Dsp>>(); };

  if (static_cast<int>(type.inputs.size()) != probe.getNumInputs() ||
      static_cast<int>(type.outputs.size()) != probe.getNumOutputs() || type.id.empty()) {
    return std::nullopt;
  }
  return type;
}

}  // namespace piezo
