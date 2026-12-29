//! El dibujo ya hecho de cada punto COGO (aspa y textos), que Civil 3D guarda dentro del punto para los programas que no lo
//! conocen. OpenCAD Studio, por ejemplo, muestra ese dibujo y no sabe hacer la etiqueta con su tamaño.
//!
//! Las posiciones son las que calcula Civil 3D con el estilo propio: los textos, uno debajo de otro y a la derecha del aspa,
//! con la cota centrada en el punto.
use crate::estilo::Estilo;
use acadrust::classes::aec::civil::create::NO_ELEVATION;
use acadrust::entities::{CheckedProxyGraphicRecord, CheckedProxyGraphics, ProxyGraphicCommand as C, ProxyStyledUnicodeText};
use acadrust::types::Vector3;

const POR_CAPA: u32 = 256;

/// Los textos son el número, la cota y el código; los vacíos y los que el estilo no enseña no se dibujan, pero guardan su sitio.
pub fn crear(e: &Estilo, numero: u32, p: Vector3, codigo: &str) -> Result<Vec<u8>, String> {
    let (z, cota) = if p.z == NO_ELEVATION { (0.0, String::new()) } else { (p.z, format!("{:.3}", p.z)) };
    let textos = [&numero.to_string(), &cota, codigo];
    let v = |x: f64, y: f64| Vector3::new(p.x + x, p.y + y, z);
    let brazo = e.aspa * std::f64::consts::FRAC_1_SQRT_2;
    let mut partes = vec![
        C::ColorIndex(POR_CAPA),
        C::Fill(false),
        C::Polyline(vec![v(-brazo, -brazo), v(brazo, brazo)]),
        C::Polyline(vec![v(-brazo, brazo), v(brazo, -brazo)]),
        C::Fill(true),
    ];
    for (k, t) in textos.iter().enumerate() {
        let t: String = t.replace('\t', " ").chars().filter(|c| !c.is_control()).collect(); // el dibujo no admite los de control
        if t.is_empty() || !e.visible[k] {
            continue;
        }
        partes.push(C::StyledUnicodeText(Box::new(ProxyStyledUnicodeText {
            position: v(brazo + e.desfase + e.hueco, (1.0 - k as f64) * (e.altura + 2.0 * e.hueco) - e.altura / 2.0),
            normal: Vector3::UNIT_Z,
            direction: Vector3::UNIT_X,
            declared_length: t.encode_utf16().count() as i32,
            text: t,
            processing_mode: 1,
            height: e.altura,
            width_factor: 1.0,
            oblique_angle: 0.0,
            tracking: 1.0,
            text_flags: [false; 5],
            bold: false,
            italic: false,
            charset: 1,
            pitch_family: 0,
            family: String::new(),
            font_file: "txt.shx".into(),
            big_font_file: String::new(),
        })));
    }
    CheckedProxyGraphics { records: partes.into_iter().map(CheckedProxyGraphicRecord::Command).collect() }.encode_checked().map_err(crate::err)
}
