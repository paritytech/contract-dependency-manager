//! Turns the RISC-V ELF that cargo builds for one of CDM's Rust contracts into
//! the PolkaVM blob that goes on chain. This is the whole link step: the
//! PolkaVM linker reads the ELF and writes the program, stripped and
//! optimized, for the instruction set pallet-revive runs.
//!
//! Usage: `contract-link <input.elf> <output.polkavm>`, run by
//! `src/lib/scripts/build-contract-blob.sh`. It runs on the build machine and
//! is never deployed.

use polkavm_linker::{Config, TargetInstructionSet, program_from_elf};
use std::{env, fs, process::ExitCode};

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    let [input, output] = args.as_slice() else {
        eprintln!("usage: contract-link <input.elf> <output.polkavm>");
        return ExitCode::FAILURE;
    };
    match link(input, output) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("contract-link: {error}");
            ExitCode::FAILURE
        }
    }
}

fn link(input: &str, output: &str) -> Result<(), String> {
    let elf = fs::read(input).map_err(|error| format!("cannot read {input}: {error}"))?;

    let mut config = Config::default();
    config.set_strip(true);
    config.set_optimize(true);
    let blob = program_from_elf(config, TargetInstructionSet::ReviveV1, &elf)
        .map_err(|error| format!("cannot link {input}: {error}"))?;

    fs::write(output, blob).map_err(|error| format!("cannot write {output}: {error}"))
}
