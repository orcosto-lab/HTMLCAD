// ZIP mínimo: escritura (de NoteCAD) y lectura, con la compresión nativa del navegador (deflate-raw).

const TABLA = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = TABLA[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

const pasar = async (u8, flujo) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(flujo)).arrayBuffer());

/** files: [{ nombre, datos: Uint8Array }] → Uint8Array con el ZIP */
export async function crearZip(files) {
  const enc = new TextEncoder(), partes = [], central = [];
  let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.nombre), crc = crc32(f.datos), tam = f.datos.length;
    let dz = null;
    try { dz = await pasar(f.datos, new CompressionStream('deflate-raw')); } catch { dz = null; }
    const datos = dz && dz.length < tam ? dz : f.datos, metodo = datos === f.datos ? 0 : 8;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, metodo, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, datos.length, true);
    lh.setUint32(22, tam, true); lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
    partes.push(new Uint8Array(lh.buffer), nm, datos);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, metodo, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, datos.length, true); ch.setUint32(24, tam, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), nm);
    off += 30 + nm.length + datos.length;
  }
  const tc = central.reduce((a, b) => a + b.length, 0), fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, files.length, true); fin.setUint16(10, files.length, true);
  fin.setUint32(12, tc, true); fin.setUint32(16, off, true);
  return new Uint8Array(await new Blob([...partes, ...central, new Uint8Array(fin.buffer)]).arrayBuffer());
}

/** Lee un ZIP: devuelve [{ nombre, leer: () => Promise<Uint8Array> }] (sin ZIP64 ni cifrado). */
export function leerZip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('no es un ZIP válido (no se encuentra el directorio central)');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder('utf-8'), dec437 = new TextDecoder('windows-1252');
  const out = [];
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP dañado (directorio central)');
    const flags = dv.getUint16(p + 8, true), metodo = dv.getUint16(p + 10, true), comp = dv.getUint32(p + 20, true);
    const ln = dv.getUint16(p + 28, true), lx = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), loc = dv.getUint32(p + 42, true);
    const nombre = (flags & 0x800 ? dec : dec437).decode(u8.subarray(p + 46, p + 46 + ln));
    p += 46 + ln + lx + lc;
    out.push({
      nombre,
      async leer() {
        if (flags & 1) throw new Error(`«${nombre}» está cifrado`);
        const ini = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true), datos = u8.subarray(ini, ini + comp);
        if (metodo === 0) return datos.slice();
        if (metodo === 8) return pasar(datos, new DecompressionStream('deflate-raw'));
        throw new Error(`«${nombre}» usa un método de compresión no admitido (${metodo})`);
      },
    });
  }
  return out;
}

export const esZip = (u8) => u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4B && u8[2] === 3 && u8[3] === 4;
