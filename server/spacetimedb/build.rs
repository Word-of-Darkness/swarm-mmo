fn main() {
    // `AUTOSTART` is read at compile time via `option_env!` (reducers are
    // deterministic and can't read the host environment at runtime). Declare it
    // here so changing the env var forces a rebuild even when the sources are
    // otherwise unchanged.
    println!("cargo:rerun-if-env-changed=AUTOSTART");
}
