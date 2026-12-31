//! Caches of sandboxed Mac apps (PLAN 2.21).
//!
//! App Store apps keep their caches in `~/Library/Containers/<app>/Data/Library/Caches`
//! instead of `~/Library/Caches`. Each folder in there is one item. Everything else in
//! the container is the app's documents and settings, and is never listed. Apple's own
//! containers are skipped, since system services use them while the Mac runs.

use super::{is_real_dir, Action, Candidate, Env, Safety, MIN_SPLIT_CHILD_BYTES};
use std::collections::HashSet;
use std::fs;

const MODULE: &str = "os_system";

pub(super) fn collect(env: &Env, enabled: &HashSet<&str>, out: &mut Vec<Candidate>) {
    if !enabled.contains(MODULE) {
        return;
    }
    let Ok(containers) = fs::read_dir(env.home.join("Library/Containers")) else {
        return;
    };
    for container in containers.flatten() {
        let app = container.file_name().to_string_lossy().into_owned();
        if app.starts_with("com.apple.") {
            continue;
        }
        // Checked one level at a time: containers hold links to the real Desktop,
        // Documents and so on, and no link may lead out of the container.
        let mut caches = container.path();
        let real = is_real_dir(&caches)
            && ["Data", "Library", "Caches"].iter().all(|part| {
                caches.push(part);
                is_real_dir(&caches)
            });
        if !real {
            continue;
        }
        let Ok(entries) = fs::read_dir(&caches) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !is_real_dir(&path) {
                continue;
            }
            out.push(Candidate {
                path,
                file_type: app.clone(),
                category: "App Store App Cache".to_string(),
                safety: Safety::Review,
                description: format!(
                    "Cache folder of the app {app}. Usually rebuilt by the app, but close the app first and review before removing."
                ),
                blocked_if_running: Vec::new(),
                project_root: None,
                action: Action::DeletePath,
                known_size: None,
                min_bytes: MIN_SPLIT_CHILD_BYTES,
                group: super::module_group(MODULE),
                module: MODULE,
                catch_all: true,
            });
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::test_util::{find, scan_home, write};
    use super::*;
    use tempfile::TempDir;

    const BIG: usize = 11 * 1024 * 1024;

    #[test]
    fn lists_big_caches_and_never_app_data() {
        let d = TempDir::new().unwrap();
        let containers = d.path().join("Library/Containers");
        let app = containers.join("com.example.notes/Data");
        write(&app.join("Library/Caches/com.example.notes/blob"), BIG);
        // Negative: documents, settings, a small cache and Apple's own containers.
        write(&app.join("Documents/notes.db"), BIG);
        write(&app.join("Library/Application Support/store.sqlite"), BIG);
        write(&app.join("Library/Caches/tiny/x"), 5000);
        write(
            &containers.join("com.apple.mail/Data/Library/Caches/com.apple.mail/blob"),
            BIG,
        );

        let r = scan_home(d.path(), &[MODULE], &HashSet::new());
        assert_eq!(r.items.len(), 1);
        let item = &find(&r, "Library/Caches/com.example.notes").unwrap().item;
        assert_eq!(item.status, Safety::Review);
        assert_eq!(item.file_type, "com.example.notes");
    }

    #[test]
    fn links_out_of_the_container_are_not_followed() {
        let d = TempDir::new().unwrap();
        write(&d.path().join("Documents/work/film.mov"), BIG);
        let data = d.path().join("Library/Containers/com.example.a/Data");
        fs::create_dir_all(data.join("Library")).unwrap();
        std::os::unix::fs::symlink(d.path().join("Documents"), data.join("Library/Caches"))
            .unwrap();
        let caches = d
            .path()
            .join("Library/Containers/com.example.b/Data/Library/Caches");
        fs::create_dir_all(&caches).unwrap();
        std::os::unix::fs::symlink(d.path().join("Documents/work"), caches.join("work")).unwrap();

        assert!(scan_home(d.path(), &[MODULE], &HashSet::new())
            .items
            .is_empty());
    }
}
