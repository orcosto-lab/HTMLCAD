//! Sustituto mínimo de `web-time`: la hora la da quien carga el WASM (`env.ahora`, en milisegundos desde 1970).
//! El original necesita wasm-bindgen, que añade un enlace en JavaScript solo para esto.
use std::time::Duration;

#[link(wasm_import_module = "env")]
extern "C" {
    fn ahora() -> f64;
}

fn hora() -> Duration {
    Duration::from_secs_f64((unsafe { ahora() } / 1000.0).max(0.0))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Instant(Duration);

impl Instant {
    pub fn now() -> Self {
        Instant(hora())
    }
    pub fn elapsed(&self) -> Duration {
        hora().saturating_sub(self.0)
    }
    pub fn duration_since(&self, antes: Instant) -> Duration {
        self.0.saturating_sub(antes.0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct SystemTime(Duration);

pub const UNIX_EPOCH: SystemTime = SystemTime(Duration::ZERO);

#[derive(Debug)]
pub struct SystemTimeError;

impl SystemTime {
    pub fn now() -> Self {
        SystemTime(hora())
    }
    pub fn duration_since(&self, antes: SystemTime) -> Result<Duration, SystemTimeError> {
        self.0.checked_sub(antes.0).ok_or(SystemTimeError)
    }
}
