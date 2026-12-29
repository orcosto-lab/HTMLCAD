//! Los ajustes generales de Civil 3D («Editar configuración de dibujo»), que acadrust deja sin escribir.
//!
//! Civil 3D 2027 los completa al abrir el dibujo, según acadrust; Civil 3D 2021 no: REVISION da 136 errores en
//! `AeccDbRootSettingsNode` (272 si no se corrigen, porque los cuenta en las dos fases). Los valores son los que pone
//! REVISION al corregirlos en un dibujo en metros, y son iguales a los de un dibujo métrico hecho con Civil 3D.
use crate::registro::{Bits, Registro};
use acadrust::objects::ObjectType;
use acadrust::CadDocument;

enum Valor {
    Entero(u32),
    Decimal(f64),
    Octeto(u8),
    /// Un punto en 0, 0.
    Origen,
    /// 64 bits a uno.
    Unos,
    /// Un texto vacío, que va con los demás textos del objeto.
    Texto,
    /// Una referencia nula, que ya está entre las del nodo que escribe acadrust.
    Referencia,
}
use Valor::*;

/// En el orden en que los guarda Civil 3D.
#[rustfmt::skip]
const AJUSTES: [(u32, Valor); 140] = [
    (0x0203_4488, Decimal(0.0)), (0x0F03_43E4, Referencia), (0x0303_4444, Octeto(0)), (0x0D03_42CA, Entero(2706)),
    (0x0D03_4242, Entero(2433)), (0x0D03_4286, Entero(2593)), (0x0D03_4583, Entero(2467)), (0x0103_4181, Entero(4)),
    (0x0D03_440D, Entero(2657)), (0x0303_43CD, Octeto(0)), (0x0D03_4066, Entero(2593)), (0x0303_4441, Octeto(0)),
    (0x0D03_47C2, Entero(2433)), (0x0103_42C1, Entero(2)), (0x0D03_4283, Entero(2466)), (0x0D03_4580, Entero(0)),
    (0x0D03_4140, Entero(96)), (0x0D03_43D7, Entero(0)), (0x1303_43E8, Unos), (0x0D03_46C0, Entero(302)),
    (0x0D03_4280, Entero(0)), (0x0D03_41C5, Entero(2450)), (0x0D03_40C6, Entero(2593)), (0x0D03_4082, Entero(2433)),
    (0x0103_4401, Entero(3)), (0x0103_43F0, Entero(0)), (0x0303_43C7, Octeto(1)), (0x0D43_4060, Entero(2)),
    (0x0303_4490, Octeto(0)), (0x0403_43E6, Texto), (0x0103_4541, Entero(3)), (0x0D03_4206, Entero(2593)),
    (0x0D03_41C2, Entero(2433)), (0x0103_4101, Entero(2)), (0x0303_43C4, Octeto(0)), (0x0603_4486, Origen),
    (0x0403_43E3, Texto), (0x0203_4801, Decimal(30.0)), (0x0103_4241, Entero(2)), (0x0D03_4203, Entero(2470)),
    (0x0D03_41D0, Entero(0)), (0x0D03_40C0, Entero(2)), (0x0D03_4346, Entero(2593)), (0x0D03_4302, Entero(2433)),
    (0x0303_43D2, Octeto(1)), (0x0603_4483, Origen), (0x0403_43E0, Texto), (0x0103_47C1, Entero(2)),
    (0x0D03_4211, Entero(2708)), (0x0D03_4200, Entero(179)), (0x0D03_4046, Entero(2593)), (0x0303_43CF, Octeto(1)),
    (0x0303_4443, Octeto(0)), (0x0D03_42C9, Entero(2674)), (0x0D03_4582, Entero(2433)), (0x0D03_41CA, Entero(2706)),
    (0x0D03_4186, Entero(2593)), (0x0D03_4142, Entero(2433)), (0x0103_4081, Entero(3)), (0x0D03_4340, Entero(202)),
    (0x0D03_46C2, Entero(2433)), (0x0D03_42C6, Entero(2593)), (0x0D03_4282, Entero(2433)), (0x0103_41C1, Entero(6)),
    (0x0D03_4183, Entero(2468)), (0x0D03_4040, Entero(2)), (0x0D03_43D6, Entero(536870912)), (0x0D03_4062, Entero(2433)),
    (0x1303_43E7, Unos), (0x0D03_42C3, Entero(2474)), (0x0D03_41C4, Entero(2549)), (0x0D03_4191, Entero(2708)),
    (0x0D03_4180, Entero(179)), (0x0103_4301, Entero(0)), (0x0D03_4406, Entero(2593)), (0x0D03_43D3, Entero(1)),
    (0x0203_448F, Decimal(6367400.0)), (0x0103_4485, Entero(0)), (0x0D03_4546, Entero(2593)), (0x0103_42CB, Entero(0)),
    (0x0D03_42D1, Entero(2707)), (0x0D03_42C0, Entero(2)), (0x0D03_4205, Entero(2450)), (0x0D03_4106, Entero(2593)),
    (0x0D03_40C2, Entero(2433)), (0x0303_43D4, Octeto(0)), (0x0303_448C, Octeto(0)), (0x0103_4482, Entero(0)),
    (0x0303_43E2, Octeto(0)), (0x0D03_42CE, Entero(2689)), (0x0D03_4246, Entero(2593)), (0x0103_4581, Entero(2)),
    (0x0D03_4202, Entero(2433)), (0x0D03_41CF, Entero(2785)), (0x0103_4141, Entero(2)), (0x0203_4489, Decimal(0.0)),
    (0x0D03_47C6, Entero(2593)), (0x0103_46C1, Entero(3)), (0x0D03_4540, Entero(25)), (0x0D03_4243, Entero(2467)),
    (0x0103_4281, Entero(2)), (0x0D03_4100, Entero(55)), (0x0D03_4342, Entero(2433)), (0x0103_4061, Entero(4)),
    (0x0303_4442, Octeto(0)), (0x0D03_4240, Entero(0)), (0x0D03_4086, Entero(2593)), (0x0D03_4042, Entero(2433)),
    (0x0303_43CB, Octeto(0)), (0x1303_43E9, Unos), (0x0D03_47C0, Entero(240)), (0x0D03_420A, Entero(2706)),
    (0x0D03_41C6, Entero(2593)), (0x0D03_4182, Entero(2433)), (0x0103_40C1, Entero(3)), (0x0103_43F1, Entero(0)),
    (0x0303_43C8, Octeto(1)), (0x0D03_448D, Entero(1)), (0x0D03_42C2, Entero(2433)), (0x0103_4201, Entero(6)),
    (0x0D03_41C3, Entero(2470)), (0x0D03_4080, Entero(2)), (0x0D03_4306, Entero(2593)), (0x0603_4487, Origen),
    (0x0203_4802, Decimal(30.0)), (0x0D03_4204, Entero(2545)), (0x0D03_41D1, Entero(2708)), (0x0D03_41C0, Entero(179)),
    (0x0103_4341, Entero(3)), (0x0D03_4402, Entero(2433)), (0x0603_4484, Origen), (0x0403_43E1, Texto),
    (0x0D03_4542, Entero(2433)), (0x0D03_4586, Entero(2593)), (0x0D03_418A, Entero(2706)), (0x0D03_4146, Entero(2593)),
    (0x0D03_4102, Entero(2433)), (0x0D03_4300, Entero(190)), (0x0103_4041, Entero(4)), (0x0303_43D0, Octeto(1)),
];

/// Lo que cierra el nodo de acadrust: sin ajustes propios (`BL 0`, `B 0`) y sin lista de estilos (`BL 0`).
const SIN_AJUSTES: [bool; 5] = [true, false, false, true, false];
/// Los textos vacíos que acompañan a los ajustes (los de tipo `Texto` y uno más).
const TEXTOS: usize = 5;

/// Escribe los ajustes en el nodo raíz de ajustes que ha creado acadrust.
pub fn completar(d: &mut CadDocument) -> Result<(), String> {
    const FORMA: &str = "Los ajustes de Civil 3D no tienen la forma esperada";
    let nodo = d.objects.iter().find_map(|(h, o)| matches!(o, ObjectType::Civil(a) if a.dxf_name == "AECC_ROOT_SETTINGS_NODE").then_some(*h)).ok_or(FORMA)?;
    let mut r = Registro::leer(d, nodo).filter(|r| r.datos.ends_with(&SIN_AJUSTES)).ok_or(FORMA)?;
    r.datos.truncate(r.datos.len() - SIN_AJUSTES.len());

    let mut n = Bits(r.datos);
    n.entero(0);
    n.0.push(true); // con ajustes propios
    n.entero(AJUSTES.len() as u32);
    for (clave, valor) in &AJUSTES {
        n.entero(*clave);
        match valor {
            Entero(v) => n.entero(*v),
            Decimal(v) => n.decimal(*v),
            Octeto(v) => n.octetos(&[*v]),
            Origen => n.octetos(&[0; 16]),
            Unos => n.octetos(&[0xFF; 8]),
            Texto | Referencia => {}
        }
    }
    n.0.push(false);
    n.entero(0); // la lista de estilos la hace Civil 3D al abrir el dibujo
    r.datos = n.0;
    for _ in 0..TEXTOS {
        r.textos.extend([true, false]);
    }
    r.escribir(d, nodo);
    Ok(())
}
