//! Files received in chat apps, sorted by type (PLAN 4.23).
//!
//! WhatsApp keeps the media of its chats in one folder, and the Telegram apps save
//! what the user downloads in `~/Downloads/Telegram…`. Both may be the only copy, so
//! every file is `Danger`, is never selected on its own and only goes to the Trash.

use super::large::{build_item, collect_files, Found};
use super::{is_real_dir, ScanHooks, ScannedItem};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

pub(super) const MODULE: &str = "chat_files";
/// Files listed for each kind, largest first. The totals still count every file.
const MAX_PER_KIND: usize = 300;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatApp {
    WhatsApp,
    Telegram,
}

impl ChatApp {
    pub fn parse(s: &str) -> Option<ChatApp> {
        match s {
            "whatsapp" => Some(ChatApp::WhatsApp),
            "telegram" => Some(ChatApp::Telegram),
            _ => None,
        }
    }

    /// Folders with the app's files. Links are never followed.
    fn folders(self, home: &Path) -> Vec<PathBuf> {
        match self {
            ChatApp::WhatsApp => children(&home.join("Library/Group Containers"), |name| {
                name.starts_with("group.net.whatsapp.WhatsApp") && name.ends_with(".shared")
            })
            .into_iter()
            .map(|p| p.join("Message"))
            .filter(|p| is_real_dir(p))
            .map(|p| p.join("Media"))
            .filter(|p| is_real_dir(p))
            .collect(),
            // "Telegram Desktop", "Telegram Lite" or just "Telegram".
            ChatApp::Telegram => children(&home.join("Downloads"), |name| {
                name.to_lowercase().starts_with("telegram")
            }),
        }
    }

    fn note(self) -> &'static str {
        match self {
            ChatApp::WhatsApp => "It goes missing from the chat on this Mac. WhatsApp can only get it back while your phone still has it.",
            ChatApp::Telegram => "You downloaded it from Telegram.",
        }
    }

    fn blocked_if_running(self) -> &'static [&'static str] {
        match self {
            ChatApp::WhatsApp => super::apps::WHATSAPP,
            ChatApp::Telegram => &[],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Kind {
    Photo,
    Video,
    Audio,
    Document,
    Other,
}

const KINDS: [Kind; 5] = [
    Kind::Video,
    Kind::Photo,
    Kind::Document,
    Kind::Audio,
    Kind::Other,
];

impl Kind {
    pub fn of(path: &Path) -> Kind {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_lowercase)
            .unwrap_or_default();
        match ext.as_str() {
            "jpg" | "jpeg" | "png" | "heic" | "heif" | "webp" | "gif" | "tif" | "tiff" | "bmp"
            | "avif" => Kind::Photo,
            "mp4" | "mov" | "m4v" | "3gp" | "mkv" | "avi" | "webm" => Kind::Video,
            "opus" | "ogg" | "oga" | "m4a" | "mp3" | "aac" | "wav" | "flac" | "amr" | "caf" => {
                Kind::Audio
            }
            "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "pages" | "numbers"
            | "key" | "txt" | "rtf" | "csv" | "epub" | "odt" | "ods" | "odp" => Kind::Document,
            _ => Kind::Other,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Kind::Photo => "Photo",
            Kind::Video => "Video",
            Kind::Audio => "Audio",
            Kind::Document => "Document",
            Kind::Other => "Other",
        }
    }
}

/// Totals of one kind, over every file and not only the listed ones.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KindTotal {
    pub kind: Kind,
    pub count: usize,
    pub bytes: u64,
}

pub struct ChatFiles {
    /// False when this Mac has no folder of the app.
    pub found: bool,
    pub kinds: Vec<KindTotal>,
    pub items: Vec<ScannedItem>,
}

/// The files `app` keeps under `home`, last changed before `changed_before` (unix seconds)
/// when it is given. `Ok(None)` when cancelled.
pub fn chat_files(
    home: &Path,
    app: ChatApp,
    changed_before: Option<i64>,
    hooks: &ScanHooks<'_>,
) -> Result<Option<ChatFiles>, String> {
    let folders = app.folders(home);
    let mut found: Vec<Found> = Vec::new();
    for folder in &folders {
        fs::read_dir(folder).map_err(|_| {
            "Sweep cannot read this folder. Allow Full Disk Access in Privacy and Security, then open Sweep again."
                .to_string()
        })?;
        let Some(files) = collect_files(folder, 1, &|_: &Path| false, hooks) else {
            return Ok(None);
        };
        found.extend(files);
    }
    if let Some(limit) = changed_before {
        found.retain(|f| f.modified.is_some_and(|m| m < limit));
    }
    found.sort_by(|a, b| b.size.cmp(&a.size).then_with(|| a.path.cmp(&b.path)));

    let mut by_kind: Vec<(Kind, Vec<Found>)> = KINDS.iter().map(|k| (*k, Vec::new())).collect();
    for file in found {
        let kind = Kind::of(&file.path);
        if let Some((_, files)) = by_kind.iter_mut().find(|(k, _)| *k == kind) {
            files.push(file);
        }
    }
    let kinds = by_kind
        .iter()
        .map(|(kind, files)| KindTotal {
            kind: *kind,
            count: files.len(),
            bytes: files.iter().map(|f| f.size).sum(),
        })
        .collect();
    let items = by_kind
        .into_iter()
        .flat_map(|(kind, files)| {
            files
                .into_iter()
                .take(MAX_PER_KIND)
                .filter_map(move |file| to_item(app, kind, file))
        })
        .collect();
    Ok(Some(ChatFiles {
        found: !folders.is_empty(),
        kinds,
        items,
    }))
}

fn to_item(app: ChatApp, kind: Kind, file: Found) -> Option<ScannedItem> {
    let mut scanned = build_item(file, MODULE, "Chat File", "System & Apps", app.note())?;
    scanned.item.file_type = kind.label().to_string();
    scanned.item.description = app.note().to_string();
    scanned.blocked_if_running = app.blocked_if_running().to_vec();
    Some(scanned)
}

fn children(dir: &Path, wanted: impl Fn(&str) -> bool) -> Vec<PathBuf> {
    if !is_real_dir(dir) {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| wanted(&e.file_name().to_string_lossy()))
        .map(|e| e.path())
        .filter(|p| is_real_dir(p))
        .collect();
    found.sort();
    found
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::test_util::write;
    use super::super::{delete_mode_for, DeleteMode, Safety, ScanProgress};
    use super::*;
    use tempfile::TempDir;

    const WA: &str = "Library/Group Containers/group.net.whatsapp.WhatsApp.shared";

    fn list(home: &Path, app: ChatApp, before: Option<i64>) -> ChatFiles {
        let progress = |_: ScanProgress| {};
        let hooks = ScanHooks {
            cancelled: &|| false,
            progress: &progress,
        };
        chat_files(home, app, before, &hooks).unwrap().unwrap()
    }

    fn total(files: &ChatFiles, kind: Kind) -> usize {
        files.kinds.iter().find(|k| k.kind == kind).unwrap().count
    }

    #[test]
    fn whatsapp_files_are_sorted_by_kind_and_messages_never_listed() {
        let d = TempDir::new().unwrap();
        let media = d.path().join(WA).join("Message/Media/chat/a/6");
        for name in [
            "1.jpg", "2.JPG", "3.mp4", "4.pdf", "5.opus", "6.apk", "noext",
        ] {
            write(&media.join(name), 5000);
        }
        // Negative: the message database, a file next to Media, and a link out of it.
        write(&d.path().join(WA).join("ChatStorage.sqlite"), 5000);
        write(&d.path().join(WA).join("Message/x.jpg"), 5000);
        write(&d.path().join("Pictures/mine.jpg"), 5000);
        std::os::unix::fs::symlink(d.path().join("Pictures"), media.join("link")).unwrap();

        let files = list(d.path(), ChatApp::WhatsApp, None);
        assert!(files.found);
        assert_eq!(files.items.len(), 7);
        assert_eq!(total(&files, Kind::Photo), 2);
        for kind in [Kind::Video, Kind::Document, Kind::Audio] {
            assert_eq!(total(&files, kind), 1);
        }
        assert_eq!(total(&files, Kind::Other), 2);
        for s in &files.items {
            assert!(s.item.path.contains("/Message/Media/"));
            assert_eq!(s.item.status, Safety::Danger);
            assert_eq!(s.blocked_if_running, super::super::apps::WHATSAPP);
            assert_eq!(
                delete_mode_for(&s.item, DeleteMode::Permanent),
                DeleteMode::TrashOnly
            );
        }
    }

    #[test]
    fn telegram_downloads_only_come_from_its_own_folders() {
        let d = TempDir::new().unwrap();
        let downloads = d.path().join("Downloads");
        write(&downloads.join("Telegram Lite/film.mp4"), 9000);
        write(&downloads.join("telegram/photo.png"), 5000);
        // Negative: other downloads, and a link that is only named like the folder.
        write(&downloads.join("invoice.pdf"), 5000);
        write(&downloads.join("Work/plan.pdf"), 5000);
        std::os::unix::fs::symlink(downloads.join("Work"), downloads.join("Telegram X")).unwrap();

        let files = list(d.path(), ChatApp::Telegram, None);
        assert_eq!(files.items.len(), 2);
        assert_eq!(total(&files, Kind::Document), 0);
        assert!(files.items[0].item.path.ends_with("film.mp4"));
    }

    #[test]
    fn age_filter_and_missing_app() {
        let d = TempDir::new().unwrap();
        write(&d.path().join("Downloads/Telegram/new.mp4"), 5000);
        assert!(list(d.path(), ChatApp::Telegram, Some(1_000_000))
            .items
            .is_empty());
        assert!(!list(d.path(), ChatApp::WhatsApp, None).found);
    }
}
