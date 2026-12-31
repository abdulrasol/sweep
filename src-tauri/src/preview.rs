//! Pictures of listed files, and Quick Look (PLAN 4.23).
//!
//! Both take an item id, never a path. macOS draws the picture with `qlmanage`, the
//! same thumbnails Finder shows; a small web image is sent as it is.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

/// Larger images get a drawn thumbnail instead.
const MAX_IMAGE_BYTES: u64 = 3_000_000;
const THUMB_TIMEOUT: Duration = Duration::from_secs(10);

fn is_web_image(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| ["jpg", "jpeg", "png", "gif", "webp"].contains(&e.to_lowercase().as_str()))
}

/// Bytes of a picture of `path`. An error means there is none to show.
pub fn thumbnail(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if meta.file_type().is_symlink() {
        return Err("No preview for a link.".to_string());
    }
    if meta.is_file() && is_web_image(path) && meta.len() <= MAX_IMAGE_BYTES {
        return fs::read(path).map_err(|e| e.to_string());
    }
    if !cfg!(target_os = "macos") {
        return Err("No preview on this system.".to_string());
    }
    let dir = temp_dir()?;
    let picture = draw(path, &dir);
    let _ = fs::remove_dir_all(&dir);
    picture
}

/// A new, empty folder of our own. `create_dir` fails if the name is taken.
fn temp_dir() -> Result<PathBuf, String> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let name = format!(
        "sweep-thumb-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    );
    let dir = std::env::temp_dir().join(name);
    fs::create_dir(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn draw(path: &Path, dir: &Path) -> Result<Vec<u8>, String> {
    let mut child = Command::new("/usr/bin/qlmanage")
        .args(["-t", "-s", "320", "-o"])
        .arg(dir)
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < THUMB_TIMEOUT => {
                std::thread::sleep(Duration::from_millis(30));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The preview took too long.".to_string());
            }
        }
    }
    let picture = fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|e| e.path())
        .find(|p| p.extension().is_some_and(|e| e == "png"))
        .ok_or("This file has no preview.")?;
    fs::read(picture).map_err(|e| e.to_string())
}

/// Open `path` in a Quick Look window. It shows the file and never runs it.
pub fn quick_look(path: &Path) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Err("Quick Look is only on the Mac.".to_string());
    }
    let mut child = Command::new("/usr/bin/qlmanage")
        .arg("-p")
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Could not open Quick Look: {e}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn small_images_are_sent_as_they_are_and_links_never() {
        let d = tempfile::TempDir::new().unwrap();
        let photo = d.path().join("a.JPG");
        fs::write(&photo, b"picture").unwrap();
        assert_eq!(thumbnail(&photo).unwrap(), b"picture");
        let link = d.path().join("b.jpg");
        std::os::unix::fs::symlink(&photo, &link).unwrap();
        assert!(thumbnail(&link).is_err());
        assert!(thumbnail(&d.path().join("missing.jpg")).is_err());
    }
}
