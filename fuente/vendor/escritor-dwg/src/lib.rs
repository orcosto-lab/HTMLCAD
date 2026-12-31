//! Escribe un DWG 2018 a partir del dibujo que prepara `fuente/src/escritores/dwg.js`.
//!
//! La página pide sitio con `reservar`, copia ahí el dibujo y llama a `escribir`; el DWG (o el texto del error) queda
//! en `salida()`. El dibujo es binario, con los números en little-endian; `texto` es u32 longitud + UTF-8:
//!
//! ```text
//! u32 versión (6), u8 unidades (INSUNITS: 6 metros), f64 altura de texto, 4 × f64 extensión (xmín, ymín, xmáx, ymáx)
//! u32 capas (la 0 no va: es siempre la primera), capas × { texto nombre, u8 color ACI (0: el RGB), u8 r, u8 g, u8 b }
//! u8 bloque PUNTO, [f64 brazo, f64 x de los textos, 3 × { f64 y, u8 visible }]         (número, cota y código)
//! u8 puntos COGO, [texto nombre, f64 altura, f64 aspa, f64 desfase en X, f64 hueco, 3 × u8 visible, u8 dibujo]
//!                                      (su estilo: número, cota y código; y si cada punto lleva guardado su dibujo)
//! hasta el final, un elemento tras otro: u8 tipo, u32 capa y
//!   1 punto:     3 × f64
//!   2 polilínea: u8 (1 cerrada, 2 con cota), u32 vértices, vértices × 3 × f64
//!   3 texto:     3 × f64, f64 altura, f64 giro (grados), texto
//!   4 bloque:    3 × f64, texto número, texto cota, texto código
//!   5 cara:      9 × f64
//!   6 COGO:      u32 número, 3 × f64 (cota NaN: sin cota), texto descripción, texto nombre
//!   7 círculo:   3 × f64 centro, f64 radio
//!   8 arco:      3 × f64 centro, f64 radio, f64 inicio, f64 fin (radianes, en sentido antihorario)
//!   9 grupo:     texto nombre, u8 regla y u32 cuántos: 1, textos (patrones de la descripción, con * y ?); 2, u32 (números de punto).
//!                Es un grupo de puntos de Civil 3D; su capa no se usa
//! ```
use acadrust::classes::aec::civil::create::{add_cogo_points, NO_ELEVATION};
use acadrust::classes::aec::civil::{add_point_group_query, set_cogo_point_names, PointQuery};
use acadrust::entities::{
    Arc, AttributeDefinition, AttributeEntity, Block, BlockEnd, Circle, EntityType, Face3D, Insert, Line, LwPolyline, Point, Polyline3D,
    Text,
};
use acadrust::tables::{BlockRecord, Layer};
use acadrust::types::{Color, DxfVersion, Handle, Vector2, Vector3};
use acadrust::{CadDocument, DwgWriter, TableEntry};
use std::cell::RefCell;

mod ajustes;
mod estilo;
mod imagen;
mod registro;

type R<T> = Result<T, String>;

const BLOQUE: &str = "PUNTO";
const ETIQUETAS: [(&str, &str); 3] = [("NUMERO", "Número"), ("COTA", "Cota"), ("CODIGO", "Código")];

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

struct Lector<'a> {
    b: &'a [u8],
    i: usize,
}

impl<'a> Lector<'a> {
    fn bytes(&mut self, n: usize) -> R<&'a [u8]> {
        let fin = self.i.checked_add(n).filter(|f| *f <= self.b.len()).ok_or("Dibujo incompleto")?;
        let r = &self.b[self.i..fin];
        self.i = fin;
        Ok(r)
    }
    fn u8(&mut self) -> R<u8> {
        Ok(self.bytes(1)?[0])
    }
    fn u32(&mut self) -> R<u32> {
        Ok(u32::from_le_bytes(self.bytes(4)?.try_into().map_err(err)?))
    }
    fn f64(&mut self) -> R<f64> {
        Ok(f64::from_le_bytes(self.bytes(8)?.try_into().map_err(err)?))
    }
    fn v3(&mut self) -> R<Vector3> {
        Ok(Vector3::new(self.f64()?, self.f64()?, self.f64()?))
    }
    fn texto(&mut self) -> R<&'a str> {
        let n = self.u32()? as usize;
        std::str::from_utf8(self.bytes(n)?).map_err(err)
    }
}

/// Medidas del bloque PUNTO y qué atributos se ven.
struct Marca {
    x: f64,
    y: [f64; 3],
    visible: [bool; 3],
}

struct Capa {
    nombre: String,
    handle: Handle,
}

fn poner(d: &mut CadDocument, mut e: EntityType, c: &Capa) -> R<Handle> {
    let comun = e.common_mut();
    comun.layer = c.nombre.clone();
    comun.layer_handle = Some(c.handle);
    d.add_entity(e).map_err(err)
}

/// Bloque PUNTO: un aspa y tres atributos a su derecha.
fn crear_bloque(d: &mut CadDocument, brazo: f64, m: &Marca, altura: f64) -> R<()> {
    let (registro, inicio, fin) = (d.allocate_handle(), d.allocate_handle(), d.allocate_handle());
    let mut r = BlockRecord::new(BLOQUE);
    r.set_handle(registro);
    r.block_entity_handle = inicio;
    r.block_end_handle = fin;
    d.block_records.add(r).map_err(err)?;
    let mut b = Block::new(BLOQUE, Vector3::ZERO);
    b.common.handle = inicio;
    let mut f = BlockEnd::new();
    f.common.handle = fin;
    let mut partes = vec![
        EntityType::Block(b),
        EntityType::BlockEnd(f),
        EntityType::Line(Line::from_coords(-brazo, -brazo, 0.0, brazo, brazo, 0.0)),
        EntityType::Line(Line::from_coords(-brazo, brazo, 0.0, brazo, -brazo, 0.0)),
    ];
    for (k, (etiqueta, pregunta)) in ETIQUETAS.iter().enumerate() {
        let mut a = AttributeDefinition::new(etiqueta.to_string(), pregunta.to_string(), String::new())
            .with_position(Vector3::new(m.x, m.y[k], 0.0))
            .with_height(altura);
        a.flags.invisible = !m.visible[k];
        partes.push(EntityType::AttributeDefinition(a));
    }
    for mut e in partes {
        e.common_mut().owner_handle = registro;
        d.add_entity(e).map_err(err)?;
    }
    Ok(())
}

fn dibujo(datos: &[u8]) -> R<Vec<u8>> {
    let mut l = Lector { b: datos, i: 0 };
    if l.u32()? != 6 {
        return Err("Versión del dibujo desconocida".into());
    }
    let mut d = CadDocument::with_version(DxfVersion::AC1032);
    d.header.measurement = 1; // sombreados y tipos de línea métricos
    d.header.insertion_units = l.u8()?.into();
    let altura = l.f64()?;
    // los puntos normales, como un aspa: el punto de un píxel de AutoCAD no se ve
    d.header.point_display_mode = 3;
    d.header.point_display_size = altura;
    let (x0, y0, x1, y1) = (l.f64()?, l.f64()?, l.f64()?, l.f64()?);
    for v in d.vports.iter_mut() {
        // vista inicial: todo el dibujo, con un poco de margen
        v.view_center = Vector2::new((x0 + x1) / 2.0, (y0 + y1) / 2.0);
        let alto = (y1 - y0).max((x1 - x0) / v.aspect_ratio.max(0.1)) * 1.1;
        v.view_height = if alto > 0.0 { alto } else { altura * 100.0 };
    }

    let cero = d.layers.get("0").ok_or("Falta la capa 0")?.handle;
    let mut capas = vec![Capa { nombre: "0".into(), handle: cero }];
    for _ in 0..l.u32()? {
        let nombre = l.texto()?.to_string();
        let (aci, r, g, b) = (l.u8()?, l.u8()?, l.u8()?, l.u8()?);
        let color = if aci > 0 { Color::Index(aci) } else { Color::Rgb { r, g, b } };
        let mut capa = Layer::with_color(nombre.as_str(), color);
        let handle = d.allocate_handle();
        capa.set_handle(handle);
        d.layers.add(capa).map_err(err)?;
        capas.push(Capa { nombre, handle });
    }

    let marca = if l.u8()? == 1 {
        let brazo = l.f64()?;
        let mut m = Marca { x: l.f64()?, y: [0.0; 3], visible: [false; 3] };
        for k in 0..3 {
            m.y[k] = l.f64()?;
            m.visible[k] = l.u8()? == 1;
        }
        crear_bloque(&mut d, brazo, &m, altura)?;
        Some(m)
    } else {
        None
    };

    let estilo = if l.u8()? == 1 {
        Some(estilo::Estilo {
            nombre: l.texto()?.to_string(),
            altura: l.f64()?,
            aspa: l.f64()?,
            desfase: l.f64()?,
            hueco: l.f64()?,
            visible: [l.u8()? == 1, l.u8()? == 1, l.u8()? == 1],
            dibujo: l.u8()? == 1,
        })
    } else {
        None
    };

    let (mut cogo, mut capa_cogo, mut nombres, mut grupos) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    while l.i < l.b.len() {
        let tipo = l.u8()?;
        let nc = l.u32()? as usize;
        let c = capas.get(nc).ok_or("Capa desconocida")?;
        let e = match tipo {
            1 => {
                let p = l.v3()?;
                EntityType::Point(Point::from_coords(p.x, p.y, p.z))
            }
            2 => {
                let (modo, n) = (l.u8()?, l.u32()?);
                let v = (0..n).map(|_| l.v3()).collect::<R<Vec<_>>>()?;
                if modo & 2 != 0 {
                    let p = Polyline3D::from_points(v);
                    EntityType::Polyline3D(if modo & 1 != 0 { p.with_closed() } else { p })
                } else {
                    let mut p = LwPolyline::from_points(v.iter().map(|p| Vector2::new(p.x, p.y)).collect());
                    p.is_closed = modo & 1 != 0;
                    EntityType::LwPolyline(p)
                }
            }
            3 => {
                let (p, h, giro) = (l.v3()?, l.f64()?, l.f64()?);
                EntityType::Text(Text::with_value(l.texto()?, p).with_height(h).with_rotation(giro.to_radians()))
            }
            4 => {
                let m = marca.as_ref().ok_or("Falta el bloque PUNTO")?;
                let p = l.v3()?;
                let mut ins = Insert::new(BLOQUE, p);
                ins.attributes.reserve_exact(ETIQUETAS.len()); // cada atributo ocupa mucho y hay tres por punto
                for (k, (etiqueta, _)) in ETIQUETAS.iter().enumerate() {
                    let mut a = AttributeEntity::simple(*etiqueta, l.texto()?).with_height(altura);
                    a.set_position(Vector3::new(p.x + m.x, p.y + m.y[k], p.z));
                    a.flags.invisible = !m.visible[k];
                    a.common.layer = c.nombre.clone();
                    a.common.layer_handle = Some(c.handle);
                    ins.attributes.push(a);
                }
                EntityType::Insert(ins)
            }
            5 => EntityType::Face3D(Face3D::triangle(l.v3()?, l.v3()?, l.v3()?)),
            6 => {
                let numero = l.u32()?;
                let mut p = l.v3()?;
                if !p.z.is_finite() {
                    p.z = NO_ELEVATION;
                }
                let (descripcion, nombre) = (l.texto()?, l.texto()?);
                cogo.push((Some(numero), p, Some(descripcion).filter(|t| !t.is_empty())));
                capa_cogo.push(nc);
                nombres.push(nombre);
                continue;
            }
            7 => EntityType::Circle(Circle::from_center_radius(l.v3()?, l.f64()?)),
            8 => EntityType::Arc(Arc::from_center_radius_angles(l.v3()?, l.f64()?, l.f64()?, l.f64()?)),
            9 => {
                let (nombre, regla, n) = (l.texto()?, l.u8()?, l.u32()?);
                grupos.push((
                    nombre,
                    match regla {
                        1 => PointQuery::RawDescription((0..n).map(|_| l.texto().map(String::from)).collect::<R<_>>()?),
                        2 => PointQuery::Numbers((0..n).map(|_| l.u32()).collect::<R<_>>()?),
                        _ => return Err("Regla de grupo desconocida".into()),
                    },
                ));
                continue;
            }
            _ => return Err("Elemento desconocido".into()),
        };
        poner(&mut d, e, c)?;
    }

    // los COGO, todos de una vez: la base de puntos se escribe una sola vez
    if !cogo.is_empty() {
        // Los ajustes son los de un dibujo métrico; en pulgadas, pies, millas o yardas no se escriben, porque no se conocen.
        // Civil 3D solo trabaja en metros o en pies: en milímetros o sin unidades van los métricos (sin comprobar en Civil 3D).
        let metrico = !matches!(d.header.insertion_units, 1 | 2 | 3 | 10 | 21);
        let estilo = estilo.as_ref().ok_or("Falta el estilo de los puntos COGO")?;
        estilo::crear(&mut d, estilo, metrico)?;
        // los grupos, antes que los puntos: así acadrust reparte los puntos una sola vez, y no una por grupo
        for (nombre, regla) in &grupos {
            add_point_group_query(&mut d, nombre, None, regla).map_err(|e| format!("grupo «{nombre}»: {e}"))?;
        }
        let handles = add_cogo_points(&mut d, &cogo, None).map_err(err)?;
        let con_nombre: Vec<_> = handles.iter().zip(&nombres).filter(|(_, n)| !n.is_empty()).map(|(h, n)| (*h, Some(*n))).collect();
        set_cogo_point_names(&mut d, &con_nombre).map_err(err)?;
        if metrico {
            ajustes::completar(&mut d)?;
        }
        for ((h, nc), (numero, p, descripcion)) in handles.iter().zip(&capa_cogo).zip(&cogo) {
            let imagen = estilo.dibujo.then(|| imagen::crear(estilo, numero.unwrap_or_default(), *p, descripcion.unwrap_or_default())).transpose()?;
            let comun = d.get_entity_mut(*h).ok_or("Falta un punto COGO")?.common_mut();
            comun.layer = capas[*nc].nombre.clone();
            comun.layer_handle = Some(capas[*nc].handle);
            comun.graphic_data = imagen;
        }
    }
    DwgWriter::write_to_vec(&d).map_err(err)
}

thread_local! {
    static ENTRADA: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static SALIDA: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Sitio para un dibujo de `n` bytes.
#[no_mangle]
pub extern "C" fn reservar(n: usize) -> *mut u8 {
    ENTRADA.with_borrow_mut(|v| {
        *v = vec![0; n];
        v.as_mut_ptr()
    })
}

/// Escribe el dibujo copiado en `reservar`: 1 si `salida` es el DWG, 0 si es el texto de un error.
#[no_mangle]
pub extern "C" fn escribir() -> u32 {
    let r = dibujo(&ENTRADA.take());
    let bien = r.is_ok();
    SALIDA.set(r.unwrap_or_else(String::into_bytes));
    bien.into()
}

#[no_mangle]
pub extern "C" fn salida() -> *const u8 {
    SALIDA.with_borrow(|v| v.as_ptr())
}

#[no_mangle]
pub extern "C" fn tam_salida() -> usize {
    SALIDA.with_borrow(|v| v.len())
}
