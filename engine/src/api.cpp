// C API exported by engine.wasm: the only surface hosts (AudioWorklet, wasmtime) talk to.
#include <memory>
#include <string>

#include "catalog.h"
#include "engine.h"

#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>
#define PIEZO_EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define PIEZO_EXPORT extern "C"
#endif

namespace {
std::unique_ptr<piezo::Engine> g_engine;
std::string g_catalog_json;
}  // namespace

using piezo::Event;
using piezo::EventType;

// Creates a fresh engine with an empty patch. Can be called again to start over.
PIEZO_EXPORT int piezo_init(float sample_rate) {
  if (!(sample_rate >= 8000.0f && sample_rate <= 192000.0f)) return piezo::kErrInvalidArgument;
  const std::vector<piezo::ModuleType>* types = piezo::catalog();
  if (types == nullptr) return piezo::kErrCatalog;
  g_catalog_json = piezo::catalog_json(*types);
  g_engine = std::make_unique<piezo::Engine>(*types, sample_rate);
  return piezo::kOk;
}

// NUL-terminated UTF-8 JSON; module type indices are positions in "modules".
PIEZO_EXPORT const char* piezo_catalog_json() { return g_catalog_json.c_str(); }

PIEZO_EXPORT int piezo_add_module(int type) {
  return g_engine ? g_engine->add_module(type) : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_connect(int src, int output, int dst, int input) {
  return g_engine ? g_engine->connect(src, output, dst, input) : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_remove_module(int module) {
  return g_engine ? g_engine->remove_module(module) : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_disconnect(int src, int output, int dst, int input) {
  return g_engine ? g_engine->disconnect(src, output, dst, input) : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_connect_param(int src, int output, int dst, int param, float amount) {
  return g_engine ? g_engine->connect_param(src, output, dst, param, amount)
                  : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_disconnect_param(int src, int output, int dst, int param) {
  return g_engine ? g_engine->disconnect_param(src, output, dst, param) : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_set_amount(int src, int output, int dst, int param, float amount) {
  return g_engine ? g_engine->set_amount(src, output, dst, param, amount)
                  : piezo::kErrNotInitialized;
}

// Listening only (engine.h): a muted cable carries silence from the next commit; a probe plays
// one output in place of the output modules, module -1 to stop.
PIEZO_EXPORT int piezo_set_muted(int src, int output, int dst, int input, int param, int muted) {
  return g_engine ? g_engine->set_muted(src, output, dst, input, param != 0, muted != 0)
                  : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_set_probe(int module, int output) {
  return g_engine ? g_engine->set_probe(module, output) : piezo::kErrNotInitialized;
}

// Voices a module runs with in the committed patch: how many a cable from it carries.
PIEZO_EXPORT int piezo_channels(int module) {
  return g_engine ? g_engine->channels(module) : piezo::kErrNotInitialized;
}

// The last internal block of a module's output: kBlock samples per voice, voices back to back.
// For hosts that show a signal (a scope, a meter) and for tests; 0 when there is none.
PIEZO_EXPORT const float* piezo_module_output(int module, int output) {
  return g_engine ? g_engine->module_output(module, output) : nullptr;
}

// What a display module shows (its type's display_size floats), for the page to draw; 0 for
// any other module.
PIEZO_EXPORT const float* piezo_display(int module) {
  return g_engine ? g_engine->display(module) : nullptr;
}

// The analysis of the output for the page's screensaver: on or off, and its floats, laid out
// as Analysis::Field says (piezo_analysis_size of them).
PIEZO_EXPORT int piezo_set_analysis(int on) {
  if (!g_engine) return piezo::kErrNotInitialized;
  g_engine->set_analysis(on != 0);
  return piezo::kOk;
}

PIEZO_EXPORT const float* piezo_analysis() { return g_engine ? g_engine->analysis() : nullptr; }

PIEZO_EXPORT int piezo_analysis_size() { return piezo::Analysis::kSize; }

// The engine's internal block, the grid of parameter changes and of piezo_module_output.
PIEZO_EXPORT int piezo_block() { return piezo::kBlock; }

PIEZO_EXPORT int piezo_set_rank(int module, int rank) {
  return g_engine ? g_engine->set_rank(module, rank) : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_commit() {
  return g_engine ? g_engine->commit() : piezo::kErrNotInitialized;
}

PIEZO_EXPORT int piezo_note_on(double time, int note, float velocity) {
  if (!g_engine) return piezo::kErrNotInitialized;
  return g_engine->push({time, EventType::kNoteOn, 0, note, velocity});
}

PIEZO_EXPORT int piezo_note_off(double time, int note) {
  if (!g_engine) return piezo::kErrNotInitialized;
  return g_engine->push({time, EventType::kNoteOff, 0, note, 0});
}

PIEZO_EXPORT int piezo_set_param(double time, int module, int param, float value) {
  if (!g_engine) return piezo::kErrNotInitialized;
  return g_engine->push({time, EventType::kSetParam, module, param, value});
}

PIEZO_EXPORT double piezo_now() { return g_engine ? g_engine->now() : 0.0; }

PIEZO_EXPORT int piezo_render(int frames) {
  return g_engine ? g_engine->render(frames) : piezo::kErrNotInitialized;
}

PIEZO_EXPORT const float* piezo_output(int channel) {
  return g_engine ? g_engine->output(channel) : nullptr;
}

PIEZO_EXPORT int piezo_dropped_events() { return g_engine ? g_engine->dropped_events() : 0; }

PIEZO_EXPORT int piezo_max_render_frames() { return piezo::Engine::kMaxRenderFrames; }
