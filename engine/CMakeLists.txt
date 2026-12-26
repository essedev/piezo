cmake_minimum_required(VERSION 3.24)
project(piezo_engine LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "The engine builds only to WebAssembly: configure with emcmake cmake")
endif()

find_program(FAUST faust REQUIRED)

# Faust modules: one engine/modules/<name>.dsp each, compiled to C++ in its own unit.
set(PIEZO_FAUST_MODULES
    osc ladder env vca clock attenuverter lfo divider quantizer coin delay reverb
    diffuser chorus moddelay pitchshift width panner mixer compressor
    svf sallenkey folder drive comb crusher
    noise pluck modal fm drum
    samplehold slew math crossfade comparator logic function
    burst gatelength router)

set(GEN_DIR ${CMAKE_CURRENT_BINARY_DIR}/gen)
file(MAKE_DIRECTORY ${GEN_DIR})
set(FAUST_SOURCES "")
set(REGISTRY "")
foreach(name IN LISTS PIEZO_FAUST_MODULES)
  set(CLASS "faust_${name}")
  add_custom_command(
    OUTPUT ${GEN_DIR}/${name}_dsp.hpp
    # -ftz 1: flush denormals in code, since WebAssembly has no CPU flush-to-zero. Not -ftz 2:
    # Faust 2.88 emits invalid C++ for it on negated recursive signals (&-x).
    COMMAND ${FAUST} -lang cpp -single -ftz 1 -cn ${CLASS}
            ${CMAKE_CURRENT_SOURCE_DIR}/modules/${name}.dsp -o ${GEN_DIR}/${name}_dsp.hpp
    DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/modules/${name}.dsp
            ${CMAKE_CURRENT_SOURCE_DIR}/modules/piezo.lib
    COMMENT "Faust: ${name}.dsp"
    VERBATIM)
  set(NAME ${name})
  configure_file(src/faust_unit.cpp.in ${GEN_DIR}/${name}_unit.cpp @ONLY)
  # Generated Faust code is not ours to keep warning-free.
  set_source_files_properties(${GEN_DIR}/${name}_unit.cpp PROPERTIES
                              OBJECT_DEPENDS ${GEN_DIR}/${name}_dsp.hpp
                              COMPILE_OPTIONS -Wno-unused-parameter)
  list(APPEND FAUST_SOURCES ${GEN_DIR}/${name}_unit.cpp ${GEN_DIR}/${name}_dsp.hpp)
  string(APPEND REGISTRY "PIEZO_FAUST_MODULE(${name})\n")
endforeach()
file(WRITE ${GEN_DIR}/faust_registry.inc.tmp "${REGISTRY}")
file(COPY_FILE ${GEN_DIR}/faust_registry.inc.tmp ${GEN_DIR}/faust_registry.inc ONLY_IF_DIFFERENT)

add_executable(engine
  src/analysis.cpp
  src/api.cpp
  src/catalog.cpp
  src/display_modules.cpp
  src/engine.cpp
  src/native_modules.cpp
  ${FAUST_SOURCES})
set_target_properties(engine PROPERTIES SUFFIX ".wasm")
target_include_directories(engine PRIVATE src ${GEN_DIR})

# Bit-identical audio everywhere: plain IEEE arithmetic, no fast-math, no relaxed SIMD.
target_compile_options(engine PRIVATE
  -O2 -Wall -Wextra -fno-exceptions -fno-rtti -fno-fast-math -fno-strict-aliasing)
target_link_options(engine PRIVATE
  -sSTANDALONE_WASM
  --no-entry
  -sALLOW_MEMORY_GROWTH=1
  -sINITIAL_MEMORY=16MB
  -sERROR_ON_UNDEFINED_SYMBOLS=1)
