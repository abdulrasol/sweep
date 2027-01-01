//! Removing an app together with the files it left in the Library (PLAN 4.24).
//!
//! A file belongs to an app when its name is the app's bundle id, or in a few folders
//! exactly the app's name. Nothing is guessed from similar names. Everything is `Danger`
//! and only goes to the Trash, so a wrong choice can be put back. Folders that hold
//! something protected (messages, browser profiles) are reported as kept, never offered.
//!
//! Apps the user already dragged to the Trash are listed too, with only their files.

use super::{
    disk_usage_cancellable, is_real_dir, stable_id, visible_name, Action, CleanupItem, Safety,
    ScannedItem,
};
use rayon::prelude::*;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub(super) const MODULE: &str = "uninstall";
/// `file_type` of the item that is the app itself.
pub const APP: &str = "App";

/// Library folders where an entry is named after the bundle id.
const BY_ID: &[(&str, &str)] = &[
    ("Containers", "App data"),
    ("Group Containers", "App data"),
    ("Application Support", "App data"),
    ("Caches", "Cache"),
    ("HTTPStorages", "Cache"),
    ("WebKit", "Website data"),
    ("Cookies", "Website data"),
    ("Logs", "Logs"),
    ("Preferences", "Settings"),
    ("Saved Application State", "Settings"),
    ("Application Scripts", "Settings"),
    ("LaunchAgents", "Background item"),
];
/// Library folders where an entry may be named after the app instead.
const BY_NAME: &[&str] = &["Application Support", "Caches", "Logs"];
/// Folders several apps of one company share.
const SHARED_NAMES: &[&str] = &[
    "adobe",
    "apple",
    "google",
    "jetbrains",
    "microsoft",
    "mozilla",
];

/// One app and the files that go with it.
#[derive(Debug, Clone, Serialize)]
pub struct AppFiles {
    pub id: String,
    pub name: String,
    pub version: String,
    /// The app is already in the Trash; only its files are listed.
    pub in_trash: bool,
    pub blocked_by: Option<String>,
    pub bytes: u64,
    /// The app first, then its files, largest first.
    pub items: Vec<CleanupItem>,
    /// Folders Sweep keeps because they hold messages or browser profiles.
    pub kept: Vec<String>,
}

struct App {
    path: PathBuf,
    id: String,
    name: String,
    /// `CFBundleName`, such as "Code" for Visual Studio Code.
    short_name: Option<String>,
    version: String,
    in_trash: bool,
}

pub struct Places {
    pub home: PathBuf,
    /// Folders with installed apps.
    pub apps: Vec<PathBuf>,
}

impl Places {
    pub fn of_this_mac(home: &Path) -> Places {
        Places {
            home: home.to_path_buf(),
            apps: vec![PathBuf::from("/Applications"), home.join("Applications")],
        }
    }
}

/// Every app that is not Apple's, largest first, with its removable items. `None` when
/// cancelled.
pub fn apps_with_files(
    places: &Places,
    own_id: &str,
    protected: &[PathBuf],
    running: &HashSet<String>,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> Option<(Vec<AppFiles>, Vec<ScannedItem>)> {
    let apps = installed(places);
    let files = files_by_app(&places.home, &apps);
    let mut result: Vec<(AppFiles, Vec<ScannedItem>)> = apps
        .par_iter()
        .zip(files)
        .filter(|(app, files)| {
            let theirs = !app.id.to_lowercase().starts_with("com.apple.")
                && !app.id.eq_ignore_ascii_case(own_id);
            theirs && !(app.in_trash && files.is_empty())
        })
        .filter_map(|(app, files)| measure(app, files, protected, running, cancelled))
        .collect();
    if cancelled() {
        return None;
    }
    result.sort_by(|(a, _), (b, _)| b.bytes.cmp(&a.bytes).then_with(|| a.name.cmp(&b.name)));
    let (apps, items): (Vec<AppFiles>, Vec<Vec<ScannedItem>>) = result.into_iter().unzip();
    Some((apps, items.into_iter().flatten().collect()))
}

fn measure(
    app: &App,
    files: Vec<(PathBuf, &'static str)>,
    protected: &[PathBuf],
    running: &HashSet<String>,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> Option<AppWithItems> {
    let process = visible_stem(&app.path);
    let blocked_by = running.contains(&process.to_lowercase()).then_some(process);
    let mut kept = Vec::new();
    let mut items = Vec::new();
    if !app.in_trash {
        items.extend(item(app, &app.path, APP, process, &blocked_by, cancelled));
    }
    let mut data: Vec<ScannedItem> = Vec::new();
    for (path, kind) in files {
        let Ok(canonical) = fs::canonicalize(&path) else {
            continue;
        };
        if protected.iter().any(|p| p.starts_with(&canonical)) {
            kept.push(path.to_string_lossy().into_owned());
        } else {
            data.extend(item(app, &path, kind, process, &blocked_by, cancelled));
        }
    }
    data.sort_by_key(|s| std::cmp::Reverse(s.item.size_bytes));
    items.extend(data);
    if items.is_empty() {
        return None;
    }
    let info = AppFiles {
        id: stable_id(&app.path.to_string_lossy()),
        name: app.name.clone(),
        version: app.version.clone(),
        in_trash: app.in_trash,
        blocked_by: blocked_by.map(str::to_string),
        bytes: items.iter().map(|s| s.item.size_bytes).sum(),
        items: items.iter().map(|s| s.item.clone()).collect(),
        kept,
    };
    Some((info, items))
}

type AppWithItems = (AppFiles, Vec<ScannedItem>);

fn item(
    app: &App,
    path: &Path,
    kind: &str,
    process: &'static str,
    blocked_by: &Option<&'static str>,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> Option<ScannedItem> {
    let canonical = fs::canonicalize(path).ok()?;
    let text = path.to_string_lossy().into_owned();
    Some(ScannedItem {
        item: CleanupItem {
            id: stable_id(&text),
            path: text,
            file_type: kind.to_string(),
            category: "App Files".to_string(),
            group: "System & Apps".to_string(),
            module: MODULE.to_string(),
            size_bytes: disk_usage_cancellable(path, cancelled),
            status: Safety::Danger,
            description: format!("Belongs to {}. It is moved to the Trash.", app.name),
            blocked_by: blocked_by.map(str::to_string),
            last_active: None,
        },
        canonical,
        blocked_if_running: vec![process],
        action: Action::DeletePath,
        in_project: false,
    })
}

/// The app's file name without `.app`: the name `running_process_names` reports.
/// Kept for the life of the program, once for each different app.
fn visible_stem(app: &Path) -> &'static str {
    static NAMES: Mutex<Option<HashSet<&'static str>>> = Mutex::new(None);
    let stem = app
        .file_stem()
        .map(|s| without_marks(&s.to_string_lossy()))
        .unwrap_or_default();
    let mut guard = NAMES.lock().unwrap_or_else(|e| e.into_inner());
    let names = guard.get_or_insert_with(HashSet::new);
    if let Some(known) = names.get(stem.as_str()) {
        return known;
    }
    let kept: &'static str = Box::leak(stem.into_boxed_str());
    names.insert(kept);
    kept
}

fn without_marks(name: &str) -> String {
    name.replace(['\u{200e}', '\u{200f}'], "")
}

// ----- Finding the apps -----------------------------------------------------------------

fn installed(places: &Places) -> Vec<App> {
    let mut apps = Vec::new();
    for dir in &places.apps {
        for path in dirs_in(dir) {
            if is_app(&path) {
                apps.extend(read_app(&path, false));
            } else {
                // Some companies put their apps in a folder of their own.
                let inner = dirs_in(&path).into_iter().filter(|p| is_app(p));
                apps.extend(inner.filter_map(|p| read_app(&p, false)));
            }
        }
    }
    for path in dirs_in(&places.home.join(".Trash")) {
        if is_app(&path) {
            if let Some(app) = read_app(&path, true) {
                // An old version in the Trash must not offer the files of the new one.
                if !apps
                    .iter()
                    .any(|a: &App| a.id.eq_ignore_ascii_case(&app.id))
                {
                    apps.push(app);
                }
            }
        }
    }
    apps
}

fn is_app(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("app"))
}

fn read_app(path: &Path, in_trash: bool) -> Option<App> {
    let info = plist::Value::from_file(path.join("Contents/Info.plist")).ok()?;
    let info = info.as_dictionary()?;
    let text = |key: &str| {
        info.get(key)
            .and_then(|v| v.as_string())
            .map(|s| without_marks(s).trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let id = text("CFBundleIdentifier")?;
    // The id becomes part of file names, and one with no dot could match anything.
    let valid = id.contains('.')
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    if !valid {
        return None;
    }
    let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned())?;
    Some(App {
        path: path.to_path_buf(),
        id,
        name: without_marks(&stem),
        short_name: text("CFBundleName"),
        version: text("CFBundleShortVersionString").unwrap_or_default(),
        in_trash,
    })
}

// ----- Finding their files --------------------------------------------------------------

/// The Library entries of each app, in the order of `apps`.
fn files_by_app(home: &Path, apps: &[App]) -> Vec<Vec<(PathBuf, &'static str)>> {
    let mut by_id: HashMap<String, Vec<usize>> = HashMap::new();
    let mut by_name: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, app) in apps.iter().enumerate() {
        by_id.entry(app.id.to_lowercase()).or_default().push(i);
        let names: HashSet<String> = [Some(&app.name), app.short_name.as_ref()]
            .into_iter()
            .flatten()
            .map(|n| visible_name(n))
            .collect();
        for name in names {
            by_name.entry(name).or_default().push(i);
        }
    }
    let mut files = vec![Vec::new(); apps.len()];
    let library = home.join("Library");
    for (folder, kind) in BY_ID {
        for path in entries_in(&library.join(folder)) {
            let Some(name) = path.file_name().map(|n| n.to_string_lossy().to_lowercase()) else {
                continue;
            };
            let mut owners = owner_by_id(&name, folder == &"Group Containers", &by_id);
            if owners.is_none() && BY_NAME.contains(folder) {
                owners = Some(name.as_str())
                    .filter(|n| n.chars().count() >= 3 && !SHARED_NAMES.contains(n))
                    .and_then(|n| by_name.get(n));
            }
            // Two copies of an app, or two apps with one name: not clear whose it is.
            if let Some([only]) = owners.map(Vec::as_slice) {
                files[*only].push((path, *kind));
            }
        }
    }
    files
}

/// The apps with the longest bundle id that `name` equals or continues after a dot, so
/// `com.a.app.helper` goes to `com.a.app` unless an app with that very id is installed.
fn owner_by_id<'a>(
    name: &str,
    is_group: bool,
    by_id: &'a HashMap<String, Vec<usize>>,
) -> Option<&'a Vec<usize>> {
    let mut name = name;
    if is_group {
        // "TEAMID1234.com.a.app" or "group.com.a.app".
        if let Some((team, rest)) = name.split_once('.') {
            if team.len() == 10 && team.chars().all(|c| c.is_ascii_alphanumeric()) {
                name = rest;
            }
        }
        name = name.strip_prefix("group.").unwrap_or(name);
    }
    let mut prefix = name;
    loop {
        if let Some(owners) = by_id.get(prefix) {
            // "com.company" would claim everything of that company.
            if prefix == name || prefix.split('.').count() >= 3 {
                return Some(owners);
            }
        }
        prefix = prefix.rsplit_once('.')?.0;
    }
}

fn dirs_in(dir: &Path) -> Vec<PathBuf> {
    entries_in(dir)
        .into_iter()
        .filter(|p| is_real_dir(p))
        .collect()
}

/// Real files and folders in `dir`. Links are left out.
fn entries_in(dir: &Path) -> Vec<PathBuf> {
    if !is_real_dir(dir) {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut paths: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| !t.is_symlink()))
        .map(|e| e.path())
        .collect();
    paths.sort();
    paths
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::test_util::write;
    use super::super::{delete_mode_for, delete_path_with, protected_paths, DeleteMode};
    use super::*;
    use tempfile::TempDir;

    fn install(dir: &Path, name: &str, id: &str) {
        let app = dir.join(format!("{name}.app/Contents"));
        write(&app.join("MacOS/bin"), 50_000);
        let plist = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?><plist version=\"1.0\"><dict><key>CFBundleIdentifier</key><string>{id}</string><key>CFBundleShortVersionString</key><string>1.2</string><key>CFBundleName</key><string>{name} Short</string></dict></plist>"
        );
        fs::write(app.join("Info.plist"), plist).unwrap();
    }

    fn scan(home: &Path, running: &[&str]) -> (Vec<AppFiles>, Vec<ScannedItem>) {
        let places = Places {
            home: home.to_path_buf(),
            apps: vec![home.join("Applications")],
        };
        let running = running.iter().map(|s| s.to_string()).collect();
        apps_with_files(
            &places,
            "io.github.sweep",
            &protected_paths(home),
            &running,
            &|| false,
        )
        .unwrap()
    }

    fn names(app: &AppFiles, home: &Path) -> Vec<String> {
        let mut v: Vec<String> = app
            .items
            .iter()
            .map(|i| i.path.replace(&format!("{}/", home.display()), ""))
            .collect();
        v.sort();
        v
    }

    fn get<'a>(apps: &'a [AppFiles], name: &str) -> &'a AppFiles {
        apps.iter().find(|a| a.name == name).expect(name)
    }

    #[test]
    fn an_app_brings_its_own_files_and_nothing_else() {
        let d = TempDir::new().unwrap();
        let home = fs::canonicalize(d.path()).unwrap();
        let apps = home.join("Applications");
        install(&apps, "Paint", "com.acme.paint");
        install(&apps, "Paint Pro", "com.acme.paint.pro");
        install(&apps.join("Acme"), "Suite", "com.acme");
        let lib = home.join("Library");
        let mine = [
            "Library/Application Support/Paint/f",
            "Library/Caches/com.acme.paint/f",
            "Library/Logs/Paint Short/f",
            "Library/Containers/com.acme.paint.share/f",
            "Library/Group Containers/AB12CD34EF.com.acme.paint/f",
            "Library/Group Containers/group.com.acme.paint.shared/f",
        ];
        for rel in mine {
            write(&home.join(rel), 5000);
        }
        write(&lib.join("Preferences/com.acme.paint.plist"), 5000);
        write(&lib.join("Caches/com.acme.paint.pro/f"), 5000);
        // Negative: similar names, another company app, documents and a link.
        write(&lib.join("Application Support/Paint Brush/f"), 5000);
        write(&lib.join("Caches/com.acme.painter/f"), 5000);
        write(&lib.join("Caches/com.acme.other/f"), 5000);
        write(&home.join("Documents/Paint/f"), 5000);
        std::os::unix::fs::symlink(home.join("Documents/Paint"), lib.join("Logs-link")).unwrap();
        std::os::unix::fs::symlink(home.join("Documents/Paint"), lib.join("Logs/Paint")).unwrap();

        let (found, _) = scan(&home, &[]);
        assert_eq!(found.len(), 3);
        let mut want: Vec<String> = mine
            .iter()
            .map(|p| p.trim_end_matches("/f").to_string())
            .collect();
        want.push("Applications/Paint.app".into());
        want.push("Library/Preferences/com.acme.paint.plist".into());
        want.sort();
        assert_eq!(names(get(&found, "Paint"), &home), want);
        assert_eq!(get(&found, "Paint").items[0].file_type, APP);
        assert_eq!(names(get(&found, "Paint Pro"), &home).len(), 2);
        assert_eq!(names(get(&found, "Suite"), &home).len(), 1);
    }

    #[test]
    fn apple_apps_sweep_itself_and_shared_folders_are_left_out() {
        let d = TempDir::new().unwrap();
        let home = fs::canonicalize(d.path()).unwrap();
        let apps = home.join("Applications");
        install(&apps, "Pages", "com.apple.iWork.Pages");
        install(&apps, "Sweep", "io.github.sweep");
        install(&apps, "Google", "com.google.thing");
        install(&apps, "Twin", "com.one.twin");
        install(&apps.join("Other"), "Twin", "com.two.twin");
        let support = home.join("Library/Application Support");
        write(&support.join("Google/Chrome/x"), 5000);
        write(&support.join("Twin/x"), 5000);

        let (found, _) = scan(&home, &[]);
        assert_eq!(found.len(), 3);
        assert!(found.iter().all(|a| a.items.len() == 1));
    }

    #[test]
    fn messages_are_kept_and_the_rest_only_goes_to_the_trash() {
        let d = TempDir::new().unwrap();
        let home = fs::canonicalize(d.path()).unwrap();
        install(
            &home.join("Applications"),
            "\u{200e}WhatsApp",
            "net.whatsapp.WhatsApp",
        );
        let lib = home.join("Library");
        let group = lib.join("Group Containers/group.net.whatsapp.WhatsApp.shared");
        write(&group.join("ChatStorage.sqlite"), 5000);
        write(&lib.join("Containers/net.whatsapp.WhatsApp/f"), 5000);

        let (found, items) = scan(&home, &["whatsapp"]);
        let app = get(&found, "WhatsApp");
        assert_eq!(app.kept, vec![group.to_string_lossy().into_owned()]);
        assert_eq!(app.items.len(), 2);
        assert_eq!(app.blocked_by.as_deref(), Some("WhatsApp"));
        for s in &items {
            assert_eq!(
                delete_mode_for(&s.item, DeleteMode::Permanent),
                DeleteMode::TrashOnly
            );
            let moved = delete_path_with(
                s,
                std::slice::from_ref(&home),
                &protected_paths(&home),
                DeleteMode::TrashOnly,
                &|p| fs::remove_dir_all(p).map_err(|e| e.to_string()),
            );
            assert_eq!(moved, Ok(true));
        }
        assert!(group.join("ChatStorage.sqlite").exists());
    }

    #[test]
    fn an_app_in_the_trash_lists_its_files_unless_it_is_installed_again() {
        let d = TempDir::new().unwrap();
        let home = fs::canonicalize(d.path()).unwrap();
        install(&home.join(".Trash"), "Gone", "com.acme.gone");
        install(&home.join(".Trash"), "Old", "com.acme.tool");
        install(&home.join("Applications"), "Tool", "com.acme.tool");
        write(&home.join("Library/Caches/com.acme.gone/f"), 5000);
        write(&home.join("Library/Caches/com.acme.tool/f"), 5000);

        let (found, _) = scan(&home, &[]);
        assert_eq!(found.len(), 2);
        let gone = get(&found, "Gone");
        assert!(gone.in_trash);
        assert_eq!(names(gone, &home), ["Library/Caches/com.acme.gone"]);
        assert_eq!(get(&found, "Tool").items.len(), 2);
    }
}
