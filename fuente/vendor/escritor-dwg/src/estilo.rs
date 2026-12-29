//! El estilo propio de los puntos COGO: uno de punto (el aspa) y otro de etiqueta (número, cota y código), con su nombre.
//!
//! Son copias de los estilos «Standard» que escribe acadrust, que se quedan como están, salvo la cota, que va en pies.
//! Con un nombre propio, al insertar el dibujo en otro que ya lo tiene manda el del dibujo que recibe.
//! Las medidas de la etiqueta se guardan en papel: Civil 3D las multiplica por la escala de anotación, y la inicial de un
//! dibujo métrico («1:1») es 1000.
use crate::registro::{bits, sustituir, Registro};
use acadrust::classes::aec::civil::create::{point_creation_settings, set_point_creation_settings, set_point_group_styles};
use acadrust::classes::aec::civil::{add_label_style, set_label_style};
use acadrust::classes::ToolsetObject;
use acadrust::objects::ObjectType;
use acadrust::types::Handle;
use acadrust::CadDocument;

/// Medidas en las unidades del dibujo.
pub struct Estilo {
    pub nombre: String,
    pub altura: f64,
    pub aspa: f64,
    /// De la marca al texto, en X.
    pub desfase: f64,
    /// Entre un texto y otro.
    pub hueco: f64,
    /// Número, cota y código.
    pub visible: [bool; 3],
    /// Si cada punto lleva guardado el dibujo de su aspa y su etiqueta.
    pub dibujo: bool,
}

const FORMA: &str = "Los estilos de Civil 3D no tienen la forma esperada";
const PAPEL: f64 = 1000.0;
/// Propiedades de Civil 3D que muestran los textos de la etiqueta: número y cota (el tercero, con nombre, es la descripción).
const NUMERO: u32 = 0x0100_5001;
const COTA: u32 = 0x0200_5002;
/// Formato de la cota: en pies y en metros.
const EN_PIES: &str = "(2097|";
const EN_METROS: &str = "(2098|";

/// Lo que abre los datos de los objetos de Civil 3D.
const VERSION: u16 = 0x04BE;
/// Claves de la colección de estilos de punto, de su estilo «Standard» y del propio, que por llevar nombre tiene el bit alto a uno.
const COLECCION: u32 = 35;
const STANDARD: u32 = 30;
const PROPIO: u32 = 0x8006_0001;
/// Tipo de referencia de una colección a sus estilos.
const HIJO: u8 = 2;

/// La marca de un estilo de punto: tipo 3 (aspa), sin giro, tamaño, a qué se refiere el tamaño y 1 (marca de AutoCAD).
fn marca(tam: f64, medida: u8) -> Vec<bool> {
    bits(|b| {
        b.corto(3);
        b.decimal(0.0);
        b.decimal(tam);
        b.octetos(&[medida, 1]);
    })
}
const EN_PAPEL: u8 = 0;
const ESCALA_FIJA: u8 = 3;

fn civil(d: &CadDocument, h: Handle) -> Option<&ToolsetObject> {
    match d.objects.get(&h) {
        Some(ObjectType::Civil(a)) => Some(a),
        _ => None,
    }
}

/// El objeto de Civil 3D de esa clase que cumple `f`.
fn buscar(d: &CadDocument, clase: &str, f: impl Fn(&ToolsetObject) -> bool) -> Result<Handle, String> {
    d.objects.keys().copied().find(|h| civil(d, *h).is_some_and(|a| a.dxf_name == clase && f(a))).ok_or_else(|| FORMA.into())
}

/// Crea los dos estilos y los deja como los del dibujo y los del grupo «_All Points». Hay que llamarla antes de añadir los
/// puntos, que toman los del dibujo. `metrico`: en pies o pulgadas la etiqueta conserva sus medidas, porque no se conoce la
/// escala inicial de Civil 3D.
pub fn crear(d: &mut CadDocument, e: &Estilo, metrico: bool) -> Result<(), String> {
    // guardar los ajustes de creación de puntos, sin cambiarlos, hace que acadrust escriba los estilos «Standard» y el grupo
    let ajustes = point_creation_settings(d).unwrap_or_default();
    set_point_creation_settings(d, &ajustes).map_err(|x| x.to_string())?;

    let punto = crear_punto(d, e, metrico)?;
    let etiqueta = crear_etiqueta(d, e, metrico)?;

    // los del dibujo, que toman los puntos y los grupos nuevos: las dos últimas referencias (etiqueta y punto) de los ajustes de
    // los puntos y del nodo de los grupos
    for nodo in [
        buscar(d, "AECC_SETTINGS_NODE", |a| a.decode().strings.first().is_some_and(|t| t == "AeccPoints"))?,
        buscar(d, "AECC_POINT_GROUP_NODE", |_| true)?,
    ] {
        let refs = civil(d, nodo).ok_or(FORMA)?.typed_handles();
        let [.., le, lp] = refs[..] else { return Err(FORMA.into()) };
        let par = |h1: Handle, h2: Handle| {
            bits(|b| {
                b.referencia(le.1, h1);
                b.referencia(lp.1, h2);
            })
        };
        let mut r = Registro::leer(d, nodo).ok_or(FORMA)?;
        if !sustituir(&mut r.referencias, 0, &par(Handle::new(le.0), Handle::new(lp.0)), par(etiqueta, punto)) {
            return Err(FORMA.into());
        }
        r.escribir(d, nodo);
    }
    let grupo = buscar(d, "AECC_POINT_PG", |_| true)?;
    set_point_group_styles(d, grupo, punto.value(), etiqueta.value()).map_err(|x| x.to_string())
}

/// El estilo de punto: acadrust no los crea ni los copia, así que se copian los bits de «Standard».
fn crear_punto(d: &mut CadDocument, e: &Estilo, metrico: bool) -> Result<Handle, String> {
    // «Standard» es el que cuelga de la colección, que es del mismo tipo
    let standard = buscar(d, "AECC_POINT_STYLE", |a| civil(d, a.owner).is_some_and(|c| c.dxf_name == "AECC_POINT_STYLE"))?;
    let mut copia = civil(d, standard).ok_or(FORMA)?.clone();
    let coleccion = copia.owner;
    let inicio = |a: &ToolsetObject| a.main_stream().map(|m| m.1).ok_or(FORMA);
    let (en_copia, en_coleccion) = (inicio(&copia)?, inicio(civil(d, coleccion).ok_or(FORMA)?)?);
    let mut r = Registro::leer(d, standard).ok_or(FORMA)?;
    let mut c = Registro::leer(d, coleccion).ok_or(FORMA)?;

    // «versión, clave» al empezar los datos; en la colección siguen cuántos estilos tiene y la clave de cada uno
    let cabecera = |claves: &[u32]| {
        bits(|b| {
            b.0.extend([false, false]);
            b.octetos(&VERSION.to_le_bytes());
            claves.iter().for_each(|k| b.entero(*k));
        })
    };
    let cambiar = |datos: &mut Vec<bool>, i: usize, viejo: &[bool], nuevo: Vec<bool>| datos[i..].starts_with(viejo) && sustituir(datos, i, viejo, nuevo);
    let nuevo = d.allocate_handle();
    let nombre = bits(|b| b.texto(&e.nombre));
    let hijo = |h: Handle| bits(|b| b.referencia(HIJO, h));
    // la colección ordena sus estilos por el resto de la clave entre 8: el propio (1) va antes que «Standard» (6)
    let bien = cambiar(&mut r.datos, en_copia, &cabecera(&[STANDARD]), cabecera(&[PROPIO]))
        && sustituir(&mut r.datos, en_copia, &marca(if metrico { 0.0025 } else { 0.1 / 12.0 }, EN_PAPEL), marca(e.aspa, ESCALA_FIJA))
        // detrás del tipo de objeto (18 bits) va su propia referencia
        && cambiar(&mut r.datos, 18, &bits(|b| b.referencia(0, standard)), bits(|b| b.referencia(0, nuevo)))
        && cambiar(&mut c.datos, en_coleccion, &cabecera(&[COLECCION, 1, STANDARD]), cabecera(&[COLECCION, 2, PROPIO, STANDARD]))
        && sustituir(&mut c.referencias, 0, &hijo(standard), [hijo(nuevo), hijo(standard)].concat())
        // el primer texto de la colección es el suyo, vacío; después, los nombres de sus estilos
        && c.textos.starts_with(&[true, false]);
    if !bien {
        return Err(FORMA.into());
    }
    c.textos.splice(2..2, nombre.iter().copied());
    r.textos.splice(0..0, nombre);
    copia.handle = nuevo;
    d.objects.insert(nuevo, ObjectType::Civil(copia));
    r.escribir(d, nuevo);
    c.escribir(d, coleccion);
    Ok(nuevo)
}

fn crear_etiqueta(d: &mut CadDocument, e: &Estilo, metrico: bool) -> Result<Handle, String> {
    let standard = buscar(d, "AECC_LABEL_COLLECTOR_STYLE", |a| a.decode().strings.iter().any(|t| t == "AeccDbCogoPoint"))?;
    if metrico {
        set_label_style(d, standard, |l| {
            for c in l.components.iter_mut().filter(|c| c.id == COTA) {
                c.contents = c.contents.replace(EN_PIES, EN_METROS);
            }
        })
        .map_err(|x| x.to_string())?;
    }
    add_label_style(d, standard, &e.nombre, |l| {
        for c in &mut l.components {
            c.visible = e.visible[match c.id {
                NUMERO => 0,
                COTA => 1,
                _ => 2,
            }];
            if metrico {
                c.height = Some(e.altura / PAPEL);
                c.border.gap = e.hueco / PAPEL;
                if c.id == COTA {
                    c.x_offset = e.desfase / PAPEL;
                }
            }
        }
        if metrico {
            // la etiqueta que se arrastra en Civil 3D, con su flecha
            l.settings.dragged.text_height = Some(e.altura / PAPEL);
            l.settings.dragged.gap = Some(e.hueco / PAPEL);
            l.settings.leader.arrowhead_size = Some(e.altura / PAPEL);
        }
    })
    .map_err(|x| x.to_string())
}
