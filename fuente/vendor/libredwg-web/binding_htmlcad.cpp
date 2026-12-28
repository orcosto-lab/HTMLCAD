// HTMLCAD: acceso a los bits sin decodificar de objetos de clase desconocida
// (p. ej. AECC_POINT_NODE de Civil 3D, donde se guardan los puntos COGO).
#include "binding_common.h"

emscripten::val dwg_object_get_unknown_bits_wrapper(Dwg_Object_Ptr obj_ptr) {
  Dwg_Object* obj = reinterpret_cast<Dwg_Object*>(obj_ptr);
  emscripten::val r = emscripten::val::object();
  if (!obj || !obj->unknown_bits || obj->num_unknown_bits == 0) {
    r.set("numbits", 0);
    r.set("data", emscripten::val::null());
    return r;
  }
  size_t n = (obj->num_unknown_bits + 7) / 8;
  r.set("numbits", obj->num_unknown_bits);
  r.set("data", dwg_ptr_to_unsigned_char_array(obj->unknown_bits, n));
  return r;
}

EMSCRIPTEN_BINDINGS(htmlcad_extra) {
  DEFINE_FUNC(dwg_object_get_unknown_bits);
}
