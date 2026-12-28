// Curvas de nivel de una superficie (MDT o TIN): cuadro de equidistancia y maestras, cálculo en el trabajador y
// archivo nuevo con las curvas.
import { calcularCurvas } from './lector.js';
import { equidistanciaSugerida } from '../nucleo/curvas.js';
import { Capa, nuevoArchivo } from '../nucleo/modelo.js';
import { fmt } from '../nucleo/texto.js';
import { avisar, dialogo, esc, guardarPref, leerPref, miles } from '../ui/comun.js';
import { añadirArchivo } from './archivos.js';

export async function pedirCurvas(ent, i) {
  const capa = ent.a.capas[i], sup = capa.malla ? { malla: capa.malla } : { tin: capa.tin };
  let zmin = Infinity, zmax = -Infinity;
  const zs = capa.malla ? capa.malla.z : capa.tin.xyz, paso = capa.malla ? 1 : 3;
  for (let k = capa.malla ? 0 : 2; k < zs.length; k += paso) { const z = zs[k]; if (z === z) { if (z < zmin) zmin = z; if (z > zmax) zmax = z; } }
  // la equidistancia de la vez anterior, salvo que con este relieve salgan demasiadas curvas
  const eqAnt = leerPref('curvasEq', 0), eq0 = eqAnt > 0 && (zmax - zmin) / eqAnt <= 200 ? eqAnt : equidistanciaSugerida(zmin, zmax);
  const d = dialogo(`<h2>Curvas de nivel · ${esc(capa.nombre)}</h2>
    <p class="nota">Cotas de ${fmt(zmin, 2)} a ${fmt(zmax, 2)} m${capa.malla ? `; se calculan con la malla completa (${miles(capa.malla.nc)} × ${miles(capa.malla.nr)} celdas)` : ''}.</p>
    <div class="rejilla">
      <label>Equidistancia (m) <input id="cvEq" type="number" min="0.01" step="any" value="${eq0}" style="width:7em"></label>
      <label>Curva maestra cada <input id="cvMa" type="number" min="1" step="1" value="${leerPref('curvasMa', 5)}" style="width:5em"> curvas</label>
    </div>
    <p class="nota" id="cvNum"></p><p class="nota error" id="cvErr"></p>
    <div class="botones"><button data-cerrar>Cancelar</button><button class="principal" id="cvOk">Generar</button></div>`);
  const s = (q) => d.querySelector(q);
  const contar = () => { const e = +s('#cvEq').value; s('#cvNum').textContent = e > 0 ? `Unas ${miles(Math.max(0, Math.floor(zmax / e) - Math.ceil(zmin / e) + 1))} curvas.` : ''; };
  s('#cvEq').oninput = contar; contar();
  s('#cvOk').onclick = async () => {
    const eq = +s('#cvEq').value, ma = Math.max(1, Math.round(+s('#cvMa').value || 5));
    if (!(eq > 0)) { s('#cvErr').textContent = 'La equidistancia tiene que ser mayor que 0.'; return; }
    const boton = s('#cvOk');
    if (boton.disabled) return;
    boton.disabled = true; boton.textContent = 'Calculando…'; s('#cvErr').textContent = '';
    try {
      const t0 = performance.now();
      const r = await calcularCurvas(sup, { equidistancia: eq, maestra: ma });
      if (!d.open) return; // se cerró el cuadro mientras se calculaba
      const maestras = new Capa('Curvas maestras', '#6d3b1f'), normales = new Capa('Curvas', '#b07a4f');
      let n = 0;
      for (const nv of r.niveles) for (const l of nv.lineas) { (nv.maestra ? maestras : normales).linea(l.xyz, l.cerrada, { cota: fmt(nv.cota, 3), tipo: nv.maestra ? 'maestra' : 'normal' }); n++; }
      if (!n) { s('#cvErr').textContent = 'Con esa equidistancia no sale ninguna curva.'; boton.disabled = false; boton.textContent = 'Generar'; return; }
      guardarPref('curvasEq', eq); guardarPref('curvasMa', ma);
      d.close();
      const base = ent.a.nombre.replace(/\.[^.]*$/, '');
      const capas = [maestras, normales].filter((c) => !c.vacia).map((c) => c.cerrar());
      añadirArchivo(nuevoArchivo(`Curvas de ${base} (${fmt(eq, 2)} m)`, 'Curvas de nivel', ent.a.crs, capas, [], { equidistancia: eq }));
      avisar(`${miles(n)} curvas de nivel cada ${fmt(eq, 2)} m (maestras cada ${ma}) en ${Math.round(performance.now() - t0)} ms. Se pueden exportar a DXF, Shapefile o LandXML.`, '', 6000);
    } catch (e) { s('#cvErr').textContent = e.message || String(e); boton.disabled = false; boton.textContent = 'Generar'; }
  };
}
