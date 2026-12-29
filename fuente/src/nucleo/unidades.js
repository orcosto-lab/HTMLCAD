// Unidades de un dibujo, con los números que usa AutoCAD en INSUNITS.

const PIE = 0.3048;
/** Número → nombre, unidades que caben en un metro y si no son métricas. El 0 es «sin unidades»; los que faltan no se reconocen. */
export const UNIDADES = {
  1: { nombre: 'pulgadas', porMetro: 12 / PIE, imperial: true },
  2: { nombre: 'pies', porMetro: 1 / PIE, imperial: true },
  3: { nombre: 'millas', porMetro: 1 / (5280 * PIE), imperial: true },
  4: { nombre: 'milímetros', porMetro: 1000 },
  5: { nombre: 'centímetros', porMetro: 100 },
  6: { nombre: 'metros', porMetro: 1 },
  7: { nombre: 'kilómetros', porMetro: 0.001 },
  10: { nombre: 'yardas', porMetro: 1 / (3 * PIE), imperial: true },
  14: { nombre: 'decímetros', porMetro: 10 },
  21: { nombre: 'pies topográficos de EE. UU.', porMetro: 3937 / 1200, imperial: true },
};
/** El número de unas unidades leído de un archivo: 0 si no las tiene. */
export const numeroUnidades = (v) => (Number.isInteger(+v) && +v > 0 && +v < 256 ? +v : 0);
export const nombreUnidades = (n) => UNIDADES[n]?.nombre || (n ? `unidades n.º ${n} de AutoCAD` : 'sin unidades');
