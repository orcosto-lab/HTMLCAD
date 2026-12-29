//! Los bits de un objeto de Civil 3D ya escrito por acadrust, para completar lo que su API no deja cambiar.
use acadrust::objects::ObjectType;
use acadrust::types::Handle;
use acadrust::CadDocument;

/// Bits en el orden del DWG.
#[derive(Default)]
pub struct Bits(pub Vec<bool>);

impl Bits {
    pub fn octetos(&mut self, b: &[u8]) {
        self.0.extend(b.iter().flat_map(|x| (0..8).rev().map(move |k| x >> k & 1 == 1)));
    }
    /// BS (solo hasta 255)
    pub fn corto(&mut self, v: u8) {
        self.0.extend([false, true]);
        self.octetos(&[v]);
    }
    /// BL
    pub fn entero(&mut self, v: u32) {
        match v {
            0 => self.0.extend([true, false]),
            1..=255 => self.corto(v as u8),
            _ => {
                self.0.extend([false, false]);
                self.octetos(&v.to_le_bytes());
            }
        }
    }
    /// BD
    pub fn decimal(&mut self, v: f64) {
        if v == 0.0 {
            self.0.extend([true, false]);
        } else if v == 1.0 {
            self.0.extend([false, true]);
        } else {
            self.0.extend([false, false]);
            self.octetos(&v.to_le_bytes());
        }
    }
    /// TU (solo hasta 255 letras)
    pub fn texto(&mut self, t: &str) {
        let u: Vec<u16> = t.encode_utf16().collect();
        if u.is_empty() {
            self.0.extend([true, false]);
        } else {
            self.corto(u.len() as u8);
        }
        for x in u {
            self.octetos(&x.to_le_bytes());
        }
    }
    /// H, con el tipo de referencia (0: el propio objeto)
    pub fn referencia(&mut self, tipo: u8, h: Handle) {
        let b = h.value().to_be_bytes();
        let b = &b[b.iter().take_while(|x| **x == 0).count()..];
        self.octetos(&[tipo << 4 | b.len() as u8]);
        self.octetos(b);
    }
}

/// Los bits que escribe `f`.
pub fn bits(f: impl FnOnce(&mut Bits)) -> Vec<bool> {
    let mut b = Bits::default();
    f(&mut b);
    b.0
}

/// Cambia la primera vez que sale `viejo` a partir de `desde`; `false` si no está.
pub fn sustituir(b: &mut Vec<bool>, desde: usize, viejo: &[bool], nuevo: Vec<bool>) -> bool {
    let Some(i) = b[desde..].windows(viejo.len()).position(|v| v == viejo) else { return false };
    b.splice(desde + i..desde + i + viejo.len(), nuevo);
    true
}

/// Un objeto en sus tres partes: datos | textos | tamaño de los textos (RS) | 1 | referencias, con el último byte relleno de unos.
pub struct Registro {
    pub datos: Vec<bool>,
    pub textos: Vec<bool>,
    pub referencias: Vec<bool>,
}

impl Registro {
    /// `None` si no tiene la forma esperada.
    pub fn leer(d: &CadDocument, objeto: Handle) -> Option<Self> {
        let Some(ObjectType::Civil(a)) = d.objects.get(&objeto) else { return None };
        let mut b = Bits::default();
        b.octetos(a.raw_dwg_data.as_ref()?);
        let b = b.0;
        let referencias = b.len().checked_sub(usize::try_from(a.raw_dwg_handle_bits).ok()?)?;
        let fin_textos = referencias.checked_sub(17)?;
        let octeto = |i: usize| b[i..i + 8].iter().fold(0usize, |v, x| v << 1 | usize::from(*x));
        let tam = octeto(fin_textos) | octeto(fin_textos + 8) << 8;
        let textos = fin_textos.checked_sub(tam)?;
        // cada referencia dice cuántos octetos ocupa; lo que queda, menos de un octeto, es relleno
        let mut fin = referencias;
        while fin + 8 <= b.len() {
            fin += 8 + 8 * (octeto(fin) & 15);
        }
        if !b[referencias - 1] || tam >= 0x7000 || fin == referencias || fin > b.len() {
            return None;
        }
        Some(Self { datos: b[..textos].to_vec(), textos: b[textos..fin_textos].to_vec(), referencias: b[referencias..fin].to_vec() })
    }

    pub fn escribir(self, d: &mut CadDocument, objeto: Handle) {
        let Some(ObjectType::Civil(a)) = d.objects.get_mut(&objeto) else { return };
        let mut n = Bits(self.datos);
        n.0.extend(&self.textos);
        n.octetos(&(self.textos.len() as u16).to_le_bytes());
        n.0.push(true);
        let inicio = n.0.len();
        n.0.extend(self.referencias);
        n.0.resize(n.0.len().next_multiple_of(8), true);
        a.raw_dwg_handle_bits = (n.0.len() - inicio) as i64;
        a.raw_dwg_data = Some(n.0.chunks(8).map(|c| c.iter().fold(0, |v, x| v << 1 | u8::from(*x))).collect());
    }
}
