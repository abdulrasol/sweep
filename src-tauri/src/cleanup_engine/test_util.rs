//! Helpers shared by the engine's test modules.

use super::{scan_directory, Env, ScanResult, ScannedItem};
use std::collections::HashSet;
use std::fs;
use std::path::Path;

pub fn write(p: &Path, bytes: usize) {
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, vec![7u8; bytes]).unwrap();
}

/// Scan a fake home folder. The projects folder is an empty folder inside it.
pub fn scan_home(home: &Path, modules: &[&str], running: &HashSet<String>) -> ScanResult {
    let projects = home.join("projects");
    fs::create_dir_all(&projects).unwrap();
    let env = Env {
        home: home.to_path_buf(),
    };
    let modules: Vec<String> = modules.iter().map(|m| m.to_string()).collect();
    scan_directory(&projects, &modules, &[], &env, running)
}

pub fn find<'a>(r: &'a ScanResult, suffix: &str) -> Option<&'a ScannedItem> {
    r.items.iter().find(|i| i.item.path.ends_with(suffix))
}
