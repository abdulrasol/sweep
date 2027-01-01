//! Data that chat, media and other desktop apps pile up (PLAN 2.28).
//!
//! Three sources: known folders of chat and media apps, the caches every Chromium-based
//! (Electron) app keeps next to its settings, and the temporary and cache folders of
//! sandboxed apps. Message databases are never listed; they are in [`PROTECTED`], so the
//! disk map cannot remove them, or a folder that holds them, either.

use super::{is_real_dir, Action, Candidate, Env, GlobalRule, Safety, MIN_SPLIT_CHILD_BYTES};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use Safety::{Danger, Review, Safe};

/// Category of chat media that may have no other copy. It only goes to the Trash.
pub(super) const CHAT_MEDIA: &str = "Chat Media";

const SOCIAL: &str = "social";
const OS_SYSTEM: &str = "os_system";
pub(super) const WHATSAPP: &[&str] = &["WhatsApp", "WhatsApp Business"];
const TELEGRAM: &[&str] = &["Telegram", "Telegram Desktop", "Telegram Lite"];
const TURRIT: &[&str] = &["Turrit"];
const DISCORD: &[&str] = &["Discord"];
const SIGNAL: &[&str] = &["Signal"];
const SPOTIFY: &[&str] = &["Spotify"];

const WHATSAPP_NOTE: &str = "Photos, videos, voice messages and files from your WhatsApp chats. Your messages are kept, but the media goes missing from the chats on this Mac, and WhatsApp can only get it back while your phone still has it. The safer way is inside WhatsApp: Settings, then Storage.";
const TELEGRAM_NOTE: &str = "Photos, videos and files Telegram keeps on this Mac. It downloads them again from the cloud when you open them. Media from secret chats is not in the cloud, so save what you need first.";
const SPOTIFY_NOTE: &str =
    "Songs Spotify keeps on this Mac, including the ones you downloaded for offline listening. You need to download those again.";
const ELECTRON_NOTE: &str = "Copies of pages, images and code the app makes again. Your messages, settings and sign-in are kept.";

const fn rule(
    label: &'static str,
    home_rel: &'static str,
    category: &'static str,
    safety: Safety,
    blocked: &'static [&'static str],
    note: &'static str,
) -> GlobalRule {
    GlobalRule {
        module: SOCIAL,
        label,
        home_rel,
        category,
        safety,
        blocked_if_running: blocked,
        split_children: false,
        note,
        min_bytes: 1,
    }
}

#[rustfmt::skip]
static RULES: &[GlobalRule] = &[
    rule("WhatsApp media", "Library/Group Containers/group.net.whatsapp.WhatsApp*.shared/Message/Media", CHAT_MEDIA, Danger, WHATSAPP, WHATSAPP_NOTE),
    rule("Telegram Media", "Library/Group Containers/*.ru.keepcoder.Telegram/*/account-*/postbox/media", "Media Cache", Review, TELEGRAM, TELEGRAM_NOTE),
    // Each extra account has its own folder: user_data#2, user_data#3.
    rule("Telegram Desktop Media", "Library/Application Support/Telegram Desktop/tdata/user_data*", "Media Cache", Review, TELEGRAM, TELEGRAM_NOTE),
    // Telegram Lite is Telegram Desktop from the App Store, so its data is in a container.
    rule("Telegram Lite Media", "Library/Containers/org.telegram.desktop/Data/Library/Application Support/Telegram Desktop/tdata/user_data*", "Media Cache", Review, TELEGRAM, TELEGRAM_NOTE),
    rule("Turrit Media", "Library/Group Containers/group.com.seastar.turrit/telegram-data/account-*/postbox/media", "Media Cache", Review, TURRIT, TELEGRAM_NOTE),
    rule("Discord Cache", "Library/Application Support/discord/Cache", "App Cache", Safe, DISCORD, ELECTRON_NOTE),
    rule("Discord Code Cache", "Library/Application Support/discord/Code Cache", "App Cache", Safe, DISCORD, ELECTRON_NOTE),
    rule("Discord GPU Cache", "Library/Application Support/discord/GPUCache", "App Cache", Safe, DISCORD, ELECTRON_NOTE),
    rule("Signal Cache", "Library/Application Support/Signal/Cache", "App Cache", Safe, SIGNAL, ELECTRON_NOTE),
    rule("Signal Code Cache", "Library/Application Support/Signal/Code Cache", "App Cache", Safe, SIGNAL, ELECTRON_NOTE),
    rule("Signal GPU Cache", "Library/Application Support/Signal/GPUCache", "App Cache", Safe, SIGNAL, ELECTRON_NOTE),
    rule("Spotify Cache", "Library/Caches/com.spotify.client", "Media Cache", Safe, SPOTIFY, ""),
    rule("Spotify songs", "Library/Application Support/Spotify/PersistentCache/Storage", "Media Cache", Review, SPOTIFY, SPOTIFY_NOTE),
];

pub(super) fn rules() -> impl Iterator<Item = &'static GlobalRule> {
    RULES.iter()
}

/// Messages and sign-in keys. They and their ancestors are never deleted. May contain `*`.
pub(super) const PROTECTED: &[&str] = &[
    "Library/Group Containers/group.net.whatsapp.WhatsApp*.shared/ChatStorage.sqlite",
    "Library/Group Containers/*.ru.keepcoder.Telegram/*/account-*/postbox/db",
    "Library/Application Support/Telegram Desktop/tdata/key_datas",
    "Library/Containers/org.telegram.desktop/Data/Library/Application Support/Telegram Desktop/tdata/key_datas",
    "Library/Group Containers/group.com.seastar.turrit/telegram-data/account-*/postbox/db",
    "Library/Application Support/Signal/sql",
    "Library/Application Support/Signal/attachments.noindex",
    "Library/Messages/chat.db",
    "Library/Messages/Attachments",
];

/// Cache folders Chromium keeps inside an app's data folder. `Service Worker`, `IndexedDB`
/// and `Local Storage` are left out: apps keep offline work and sign-ins there.
const CHROMIUM_CACHES: &[&str] = &[
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnGraphiteCache",
    "DawnWebGPUCache",
];

/// Temporary files touched more recently than this may still be in use.
const TEMP_MIN_AGE: Duration = Duration::from_secs(24 * 60 * 60);

pub(super) fn collect(env: &Env, enabled: &HashSet<&str>, out: &mut Vec<Candidate>) {
    if !enabled.contains(OS_SYSTEM) {
        return;
    }
    let library = env.home.join("Library");
    electron_caches(&library.join("Application Support"), out);
    for container in third_party(&library.join("Containers")) {
        if let Some(data) = descend(&container, &["Data"]) {
            if let Some(tmp) = descend(&data, &["tmp"]) {
                temp_files(&tmp, &name_of(&container), out);
            }
            if let Some(support) = descend(&data, &["Library", "Application Support"]) {
                electron_caches(&support, out);
            }
        }
    }
    for group in third_party(&library.join("Group Containers")) {
        let Some(caches) = descend(&group, &["Library", "Caches"]) else {
            continue;
        };
        for path in real_dirs(&caches) {
            out.push(candidate(
                path,
                name_of(&group),
                "App Cache",
                "Cache folder shared by the app's parts. Usually rebuilt by the app, but close the app first and review before removing.",
            ));
        }
    }
}

fn electron_caches(support: &Path, out: &mut Vec<Candidate>) {
    for app in real_dirs(support) {
        // Both folders together mark a Chromium data folder; `Cache` alone could be anything.
        if !is_real_dir(&app.join("Code Cache")) || !is_real_dir(&app.join("GPUCache")) {
            continue;
        }
        for name in CHROMIUM_CACHES {
            let path = app.join(name);
            if is_real_dir(&path) {
                out.push(candidate(
                    path,
                    name_of(&app),
                    "App Cache",
                    "Copies of pages, images and code the app makes again. Close the app first.",
                ));
            }
        }
    }
}

fn temp_files(tmp: &Path, app: &str, out: &mut Vec<Candidate>) {
    let Some(cutoff) = SystemTime::now().checked_sub(TEMP_MIN_AGE) else {
        return;
    };
    let Ok(entries) = fs::read_dir(tmp) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if untouched_since(&path, cutoff) {
            out.push(candidate(
                path,
                app.to_string(),
                "Temporary Files",
                "Temporary files the app left behind, not touched for at least a day. Close the app first and review before removing.",
            ));
        }
    }
}

/// True for a real file or folder in which nothing changed after `cutoff`. Anything
/// that cannot be read counts as in use.
fn untouched_since(path: &Path, cutoff: SystemTime) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    if meta.file_type().is_symlink() || !(meta.is_dir() || meta.is_file()) {
        return false;
    }
    walkdir::WalkDir::new(path).into_iter().all(|entry| {
        entry
            .ok()
            .and_then(|e| e.metadata().ok())
            .and_then(|m| m.modified().ok())
            .is_some_and(|modified| modified <= cutoff)
    })
}

fn candidate(path: PathBuf, app: String, category: &str, description: &str) -> Candidate {
    Candidate {
        path,
        file_type: app,
        category: category.to_string(),
        safety: Review,
        description: description.to_string(),
        blocked_if_running: Vec::new(),
        project_root: None,
        action: Action::DeletePath,
        known_size: None,
        min_bytes: MIN_SPLIT_CHILD_BYTES,
        group: super::module_group(OS_SYSTEM),
        module: OS_SYSTEM,
        catch_all: true,
    }
}

/// App folders in `dir` that are not Apple's: system services use those while the Mac runs.
fn third_party(dir: &Path) -> Vec<PathBuf> {
    real_dirs(dir)
        .into_iter()
        .filter(|p| !name_of(p).contains("com.apple."))
        .collect()
}

/// Follow `parts` one level at a time, so that no link can lead out of `base`.
fn descend(base: &Path, parts: &[&str]) -> Option<PathBuf> {
    let mut path = base.to_path_buf();
    for part in parts {
        path.push(part);
        if !is_real_dir(&path) {
            return None;
        }
    }
    Some(path)
}

fn real_dirs(dir: &Path) -> Vec<PathBuf> {
    if !is_real_dir(dir) {
        return Vec::new();
    }
    fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| is_real_dir(p))
                .collect()
        })
        .unwrap_or_default()
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::test_util::{find, scan_home, write};
    use super::super::{
        delete_mode_for, delete_path_with, map_item, protected_paths, visible_name, DeleteMode,
    };
    use super::*;
    use tempfile::TempDir;

    const BIG: usize = 11 * 1024 * 1024;
    const WA: &str = "Library/Group Containers/group.net.whatsapp.WhatsApp.shared";
    const TG: &str =
        "Library/Group Containers/6N38VWS5BX.ru.keepcoder.Telegram/appstore/account-1/postbox";

    const LITE: &str = "Library/Containers/org.telegram.desktop/Data/Library/Application Support/Telegram Desktop/tdata";
    const TURRIT_BOX: &str =
        "Library/Group Containers/group.com.seastar.turrit/telegram-data/account-1/postbox";

    fn age(path: &Path, days: u64) {
        let when = SystemTime::now() - Duration::from_secs(days * 24 * 60 * 60);
        fs::File::open(path).unwrap().set_modified(when).unwrap();
    }

    #[test]
    fn chat_media_is_listed_and_messages_never_are() {
        let d = TempDir::new().unwrap();
        let h = d.path();
        write(&h.join(WA).join("Message/Media/chat/a/1.mp4"), 5000);
        write(&h.join(TG).join("media/file"), 5000);
        let tdata = h.join("Library/Application Support/Telegram Desktop/tdata");
        write(&tdata.join("user_data/cache/0"), 5000);
        write(&tdata.join("user_data#2/cache/0"), 5000);
        write(&h.join(LITE).join("user_data/cache/0"), 5000);
        write(&h.join(TURRIT_BOX).join("media/file"), 5000);
        let spotify = h.join("Library/Application Support/Spotify");
        write(&spotify.join("PersistentCache/Storage/ab/x.file"), 5000);
        // Negative: messages, sign-ins, Signal's own attachments and Spotify's settings.
        write(&h.join(WA).join("ChatStorage.sqlite"), 5000);
        write(&h.join(WA).join("Message/other.bin"), 5000);
        write(&h.join(TG).join("db/db_sqlite"), 5000);
        write(&tdata.join("key_datas"), 5000);
        write(&h.join(LITE).join("key_datas"), 5000);
        write(&h.join(TURRIT_BOX).join("db/db_sqlite"), 5000);
        let signal = h.join("Library/Application Support/Signal");
        write(&signal.join("attachments.noindex/a/b"), 5000);
        write(&signal.join("sql/db.sqlite"), 5000);
        write(&spotify.join("Users/me/prefs"), 5000);

        let r = scan_home(h, &[SOCIAL], &HashSet::new());
        assert_eq!(r.items.len(), 7);
        let media = &find(&r, "Message/Media").unwrap().item;
        assert_eq!(media.status, Danger);
        for rel in [
            &format!("{TG}/media"),
            "Application Support/Telegram Desktop/tdata/user_data",
            "tdata/user_data#2",
            &format!("{LITE}/user_data"),
            &format!("{TURRIT_BOX}/media"),
        ] {
            assert_eq!(find(&r, rel).unwrap().item.status, Review, "{rel}");
        }
        assert_eq!(find(&r, "Cache/Storage").unwrap().item.status, Review);
    }

    #[test]
    fn whatsapp_media_only_goes_to_the_trash_and_waits_for_the_app() {
        let d = TempDir::new().unwrap();
        write(&d.path().join(WA).join("Message/Media/chat/1.mp4"), 5000);
        let running = HashSet::from([visible_name("\u{200e}WhatsApp")]);
        let r = scan_home(d.path(), &[SOCIAL], &running);
        let item = &r.items[0].item;
        assert_eq!(item.blocked_by.as_deref(), Some("WhatsApp"));
        assert!(delete_mode_for(item, DeleteMode::Permanent) == DeleteMode::TrashOnly);
        // Negative: a normal cache keeps the mode the user chose.
        let mut cache = item.clone();
        cache.category = "App Cache".to_string();
        assert!(delete_mode_for(&cache, DeleteMode::Permanent) == DeleteMode::Permanent);
    }

    #[test]
    fn a_folder_that_holds_messages_is_never_removed() {
        let d = TempDir::new().unwrap();
        let home = fs::canonicalize(d.path()).unwrap();
        write(&home.join(WA).join("ChatStorage.sqlite"), 10);
        write(&home.join(WA).join("Message/Media/1.mp4"), 10);
        write(&home.join(TG).join("db/db_sqlite"), 10);
        write(&home.join(LITE).join("key_datas"), 10);
        write(&home.join(TURRIT_BOX).join("db/db_sqlite"), 10);
        let protected = protected_paths(&home);
        let try_remove = |rel: &str| {
            let item = map_item(&home.join(rel), 10).unwrap();
            delete_path_with(
                &item,
                std::slice::from_ref(&home),
                &protected,
                DeleteMode::TrashOnly,
                &|p| fs::remove_dir_all(p).map_err(|e| e.to_string()),
            )
        };
        for rel in [
            WA,
            TG,
            "Library/Group Containers/6N38VWS5BX.ru.keepcoder.Telegram",
            LITE,
            "Library/Containers/org.telegram.desktop",
            "Library/Group Containers/group.com.seastar.turrit",
        ] {
            assert!(try_remove(rel).unwrap_err().contains("protected"), "{rel}");
        }
        assert_eq!(try_remove(&format!("{WA}/Message/Media")), Ok(true));
        assert!(home.join(WA).join("ChatStorage.sqlite").exists());
    }

    #[test]
    fn electron_caches_are_found_for_any_app() {
        let d = TempDir::new().unwrap();
        let support = d.path().join("Library/Application Support");
        let boxed = d
            .path()
            .join("Library/Containers/com.example.b/Data/Library/Application Support/B");
        for app in [support.join("SomeChat"), boxed] {
            write(&app.join("Cache/Cache_Data/f"), BIG);
            write(&app.join("Code Cache/js/f"), BIG);
            write(&app.join("GPUCache/f"), 10);
            // Negative: sign-in and offline data of the same app.
            write(&app.join("Local Storage/leveldb/f"), BIG);
            write(&app.join("IndexedDB/f"), BIG);
            write(&app.join("Service Worker/CacheStorage/f"), BIG);
        }
        // Negative: a folder called Cache in an app that is not Chromium-based.
        write(&support.join("Notes/Cache/f"), BIG);

        let r = scan_home(d.path(), &[OS_SYSTEM], &HashSet::new());
        assert_eq!(r.items.len(), 4);
        assert!(r.items.iter().all(|i| i.item.status == Review));
        assert!(find(&r, "SomeChat/Cache").is_some());
        assert!(find(&r, "B/Code Cache").is_some());
    }

    #[test]
    fn temp_and_group_caches_skip_recent_files_links_and_apple() {
        let d = TempDir::new().unwrap();
        let lib = d.path().join("Library");
        let tmp = lib.join("Containers/com.example.a/Data/tmp");
        write(&tmp.join("old/f"), BIG);
        age(&tmp.join("old/f"), 3);
        age(&tmp.join("old"), 3);
        let group = lib.join("Group Containers/group.example");
        write(&group.join("Library/Caches/images/f"), BIG);
        // Negative: one fresh file inside an old folder, a link, group data and Apple.
        write(&tmp.join("busy/f"), BIG);
        age(&tmp.join("busy"), 3);
        write(&d.path().join("Documents/work/f"), BIG);
        std::os::unix::fs::symlink(d.path().join("Documents/work"), tmp.join("link")).unwrap();
        write(&group.join("store.sqlite"), BIG);
        write(
            &lib.join("Group Containers/group.com.apple.notes/Library/Caches/x/f"),
            BIG,
        );

        let r = scan_home(d.path(), &[OS_SYSTEM], &HashSet::new());
        assert_eq!(r.items.len(), 2);
        assert!(find(&r, "tmp/old").is_some());
        assert!(find(&r, "Library/Caches/images").is_some());
    }
}
