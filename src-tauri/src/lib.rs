mod access;
mod cleanup_engine;
mod disk_map;
mod history;
mod preview;
mod shell;

use cleanup_engine::{CleanupItem, DeleteMode, Env, Removed, Safety, ScannedItem};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use sysinfo::{Disks, System};
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;

/// Results of the last scan. Deletion only ever acts on items stored here.
#[derive(Default)]
struct ScanStore {
    items: HashMap<String, ScannedItem>,
    allowed_roots: Vec<PathBuf>,
    /// Unix seconds when the last full scan finished.
    scanned_at: Option<i64>,
    /// Bumped on every scan, so a failed cleanup never puts an item back into a newer scan.
    generation: u64,
    /// For each duplicate-file item, the paths of the other copies of that file. A copy is
    /// only removed while at least one of them still exists (PLAN 4.3b).
    duplicate_siblings: HashMap<String, Vec<PathBuf>>,
}

/// Flag for the scan that is running now, so the UI can cancel it (PLAN 3.5).
#[derive(Default)]
struct ScanControl(Mutex<Arc<AtomicBool>>);

struct SysState {
    sys: Mutex<System>,
    disk_cache: Mutex<Option<(Instant, u64, u64)>>,
}

const DISK_REFRESH: Duration = Duration::from_secs(30);

fn lock_err<T>(_: T) -> String {
    "Internal state is unavailable. Restart Sweep.".to_string()
}

#[tauri::command]
async fn scan_environment(
    store: State<'_, Mutex<ScanStore>>,
    control: State<'_, ScanControl>,
    on_event: tauri::ipc::Channel<cleanup_engine::ScanProgress>,
    path: String,
    modules: Vec<String>,
    ignored_paths: Vec<String>,
    max_depth: Option<usize>,
) -> Result<Vec<CleanupItem>, String> {
    let base = PathBuf::from(&path);
    if path.is_empty() || !base.is_dir() {
        return Err("Choose an existing folder to scan.".to_string());
    }

    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut guard = control.0.lock().map_err(lock_err)?;
        *guard = cancelled.clone();
    }

    let result = tauri::async_runtime::spawn_blocking(move || {
        let env = Env::from_system();
        let running = cleanup_engine::running_process_names();
        let flag = &cancelled;
        let progress = |event| {
            let _ = on_event.send(event);
        };
        let hooks = cleanup_engine::ScanHooks {
            cancelled: &|| flag.load(Ordering::Relaxed),
            progress: &progress,
        };
        cleanup_engine::scan_directory_with_options(
            &base,
            &modules,
            &ignored_paths,
            &env,
            &running,
            &hooks,
            cleanup_engine::ScanOptions { max_depth },
        )
    })
    .await
    .map_err(|e| format!("Scan failed: {e}"))?;

    let Some(result) = result else {
        return Err("Scan cancelled.".to_string());
    };

    let items: Vec<CleanupItem> = result.items.iter().map(|s| s.item.clone()).collect();
    let mut guard = store.lock().map_err(lock_err)?;
    guard.items = result
        .items
        .into_iter()
        .map(|s| (s.item.id.clone(), s))
        .collect();
    guard.allowed_roots = result.allowed_roots;
    guard.scanned_at = Some(history::now_secs());
    guard.generation += 1;
    Ok(items)
}

/// Look for big files under `path` (the home folder when empty). The results join the
/// items of the last scan, so they are removed through `cleanup_item` like any other
/// item, but only ever to the Trash (PLAN 4.3).
#[tauri::command]
async fn find_large_files(
    store: State<'_, Mutex<ScanStore>>,
    control: State<'_, ScanControl>,
    path: String,
    min_mb: u64,
    ignored_paths: Vec<String>,
) -> Result<Vec<CleanupItem>, String> {
    let base = search_base(&path)?;
    let min_bytes = min_mb.clamp(10, 100_000).saturating_mul(1_000_000);

    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut guard = control.0.lock().map_err(lock_err)?;
        *guard = cancelled.clone();
    }

    let search_base = base.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let flag = &cancelled;
        let progress = |_: cleanup_engine::ScanProgress| {};
        let hooks = cleanup_engine::ScanHooks {
            cancelled: &|| flag.load(Ordering::Relaxed),
            progress: &progress,
        };
        cleanup_engine::find_large_files(&search_base, min_bytes, &ignored_paths, &hooks)
    })
    .await
    .map_err(|e| format!("Search failed: {e}"))?;

    let Some(found) = result else {
        return Err("Search cancelled.".to_string());
    };

    let items: Vec<CleanupItem> = found.iter().map(|s| s.item.clone()).collect();
    let mut guard = store.lock().map_err(lock_err)?;
    guard.items.retain(|_, v| v.item.module != "large_files");
    guard
        .items
        .extend(found.into_iter().map(|s| (s.item.id.clone(), s)));
    add_search_roots(&mut guard, base);
    Ok(items)
}

/// One chat app's files for the UI.
#[derive(serde::Serialize)]
struct ChatFilesResult {
    found: bool,
    kinds: Vec<cleanup_engine::chat_files::KindTotal>,
    items: Vec<CleanupItem>,
}

/// Photos, videos and documents a chat app keeps, largest first (PLAN 4.23). The UI names
/// the app, never a folder.
#[tauri::command]
async fn list_chat_files(
    store: State<'_, Mutex<ScanStore>>,
    control: State<'_, ScanControl>,
    app: String,
    older_than_days: u32,
) -> Result<ChatFilesResult, String> {
    use cleanup_engine::chat_files::{chat_files, ChatApp};
    let app = ChatApp::parse(&app).ok_or("Unknown app.")?;
    let home = dirs::home_dir().ok_or("Cannot find your home folder.")?;
    let changed_before =
        (older_than_days > 0).then(|| history::now_secs() - i64::from(older_than_days) * 86_400);

    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut guard = control.0.lock().map_err(lock_err)?;
        *guard = cancelled.clone();
    }
    let search_home = home.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let progress = |_: cleanup_engine::ScanProgress| {};
        let hooks = cleanup_engine::ScanHooks {
            cancelled: &|| cancelled.load(Ordering::Relaxed),
            progress: &progress,
        };
        chat_files(&search_home, app, changed_before, &hooks)
    })
    .await
    .map_err(|e| format!("Search failed: {e}"))??
    .ok_or("Search cancelled.")?;

    let items = result.items.iter().map(|s| s.item.clone()).collect();
    let mut guard = store.lock().map_err(lock_err)?;
    guard.items.retain(|_, v| v.item.module != "chat_files");
    guard
        .items
        .extend(result.items.into_iter().map(|s| (s.item.id.clone(), s)));
    add_search_roots(&mut guard, home);
    Ok(ChatFilesResult {
        found: result.found,
        kinds: result.kinds,
        items,
    })
}

/// Installed apps with the files each one keeps in the Library (PLAN 4.24).
#[tauri::command]
async fn list_apps(
    app: tauri::AppHandle,
    store: State<'_, Mutex<ScanStore>>,
    control: State<'_, ScanControl>,
) -> Result<Vec<cleanup_engine::uninstall::AppFiles>, String> {
    use cleanup_engine::uninstall::{apps_with_files, Places};
    let home = dirs::home_dir().ok_or("Cannot find your home folder.")?;
    let own_id = app.config().identifier.clone();

    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut guard = control.0.lock().map_err(lock_err)?;
        *guard = cancelled.clone();
    }
    let (apps, items) = tauri::async_runtime::spawn_blocking(move || {
        apps_with_files(
            &Places::of_this_mac(&home),
            &own_id,
            &cleanup_engine::protected_paths(&home),
            &cleanup_engine::running_process_names(),
            &|| cancelled.load(Ordering::Relaxed),
        )
    })
    .await
    .map_err(|e| format!("Search failed: {e}"))?
    .ok_or("Search cancelled.")?;

    let mut guard = store.lock().map_err(lock_err)?;
    guard.items.retain(|_, v| v.item.module != "uninstall");
    guard
        .items
        .extend(items.into_iter().map(|s| (s.item.id.clone(), s)));
    // The apps themselves are outside the home folder. Only listed items can be removed.
    add_search_roots(&mut guard, PathBuf::from("/Applications"));
    Ok(apps)
}

fn listed_path(store: &Mutex<ScanStore>, id: &str) -> Result<PathBuf, String> {
    let guard = store.lock().map_err(lock_err)?;
    guard
        .items
        .get(id)
        .map(|s| PathBuf::from(&s.item.path))
        .ok_or_else(|| "This item is not part of the last scan. Scan again.".to_string())
}

/// A picture of a listed file, as raw image bytes (PLAN 4.23).
#[tauri::command]
async fn item_thumbnail(
    store: State<'_, Mutex<ScanStore>>,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    let path = listed_path(&store, &id)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || preview::thumbnail(&path))
        .await
        .map_err(|e| format!("Preview failed: {e}"))??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Show a listed file in Quick Look (PLAN 4.23).
#[tauri::command]
fn quick_look_item(store: State<'_, Mutex<ScanStore>>, id: String) -> Result<(), String> {
    preview::quick_look(&listed_path(&store, &id)?)
}

/// The folder a large-file or duplicate search runs in: the home folder when `path` is empty.
fn search_base(path: &str) -> Result<PathBuf, String> {
    let base = if path.is_empty() {
        dirs::home_dir().ok_or("Cannot find your home folder.")?
    } else {
        PathBuf::from(path)
    };
    if !base.is_dir() {
        return Err("Choose an existing folder to search.".to_string());
    }
    Ok(base)
}

/// Sizes of the direct children of one folder, for the disk map (PLAN 4.4).
/// Read-only: nothing here removes files.
#[tauri::command]
async fn get_disk_map(
    control: State<'_, ScanControl>,
    path: String,
) -> Result<disk_map::DiskMap, String> {
    let base = search_base(&path)?;

    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut guard = control.0.lock().map_err(lock_err)?;
        *guard = cancelled.clone();
    }

    let result = tauri::async_runtime::spawn_blocking(move || {
        let flag = &cancelled;
        let map = disk_map::disk_map(&base, &|| flag.load(Ordering::Relaxed));
        (map, flag.load(Ordering::Relaxed))
    })
    .await
    .map_err(|e| format!("Disk map failed: {e}"))?;

    match result {
        (Some(map), _) => Ok(map),
        (None, true) => Err("Search cancelled.".to_string()),
        (None, false) => Err("Sweep cannot read this folder.".to_string()),
    }
}

/// Turns squares picked in the disk map into removable items (PLAN 4.4). Only
/// paths inside `base` are accepted, and they only ever go to the Trash.
#[tauri::command]
async fn register_map_items(
    store: State<'_, Mutex<ScanStore>>,
    base: String,
    paths: Vec<String>,
) -> Result<Vec<CleanupItem>, String> {
    let base = search_base(&base)?;
    let base_canonical =
        std::fs::canonicalize(&base).map_err(|e| format!("Cannot read the folder: {e}"))?;

    let found = tauri::async_runtime::spawn_blocking(move || {
        paths
            .iter()
            .filter_map(|p| {
                let path = PathBuf::from(p);
                let canonical = std::fs::canonicalize(&path).ok()?;
                if canonical == base_canonical || !canonical.starts_with(&base_canonical) {
                    return None;
                }
                let size = cleanup_engine::disk_usage_cancellable(&path, &|| false);
                cleanup_engine::map_item(&path, size)
            })
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| format!("Could not prepare the items: {e}"))?;

    let items: Vec<CleanupItem> = found.iter().map(|s| s.item.clone()).collect();
    let mut guard = store.lock().map_err(lock_err)?;
    guard.items.retain(|_, v| v.item.module != "disk_map");
    guard
        .items
        .extend(found.into_iter().map(|s| (s.item.id.clone(), s)));
    add_search_roots(&mut guard, base);
    Ok(items)
}

/// Removal is only allowed under the scan roots, and a search can run before any scan.
fn add_search_roots(store: &mut ScanStore, base: PathBuf) {
    let mut roots: Vec<PathBuf> = vec![base];
    roots.extend(dirs::home_dir());
    for root in roots {
        let root = std::fs::canonicalize(&root).unwrap_or(root);
        if !store.allowed_roots.contains(&root) {
            store.allowed_roots.push(root);
        }
    }
}

/// A set of identical files found by `find_duplicates`.
#[derive(serde::Serialize)]
struct DuplicateGroup {
    /// Space one copy takes on disk.
    size_each: u64,
    /// Space freed by removing every copy but one.
    wasted: u64,
    items: Vec<CleanupItem>,
}

/// Look for identical files under `path` (the home folder when empty). Like the large-file
/// search, the items join the last scan and only ever go to the Trash, and the last
/// remaining copy of a set is never removed (PLAN 4.3b).
#[tauri::command]
async fn find_duplicates(
    store: State<'_, Mutex<ScanStore>>,
    control: State<'_, ScanControl>,
    path: String,
    min_mb: u64,
    ignored_paths: Vec<String>,
) -> Result<Vec<DuplicateGroup>, String> {
    let base = search_base(&path)?;
    let min_bytes = min_mb.clamp(1, 100_000).saturating_mul(1_000_000);

    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut guard = control.0.lock().map_err(lock_err)?;
        *guard = cancelled.clone();
    }

    let search_base = base.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let flag = &cancelled;
        let progress = |_: cleanup_engine::ScanProgress| {};
        let hooks = cleanup_engine::ScanHooks {
            cancelled: &|| flag.load(Ordering::Relaxed),
            progress: &progress,
        };
        cleanup_engine::find_duplicate_files(&search_base, min_bytes, &ignored_paths, &hooks)
    })
    .await
    .map_err(|e| format!("Search failed: {e}"))?;

    let Some(found) = result else {
        return Err("Search cancelled.".to_string());
    };

    let groups: Vec<DuplicateGroup> = found
        .iter()
        .map(|g| DuplicateGroup {
            size_each: g.size_each,
            wasted: g.wasted,
            items: g.items.iter().map(|s| s.item.clone()).collect(),
        })
        .collect();

    let mut guard = store.lock().map_err(lock_err)?;
    guard.items.retain(|_, v| v.item.module != "duplicates");
    guard.duplicate_siblings.clear();
    for group in found {
        for scanned in &group.items {
            let others: Vec<PathBuf> = group
                .items
                .iter()
                .filter(|other| other.item.id != scanned.item.id)
                .map(|other| PathBuf::from(&other.item.path))
                .collect();
            guard
                .duplicate_siblings
                .insert(scanned.item.id.clone(), others);
        }
        for scanned in group.items {
            guard.items.insert(scanned.item.id.clone(), scanned);
        }
    }
    add_search_roots(&mut guard, base);
    Ok(groups)
}

/// Cancel the scan that is running now. Does not touch any files.
#[tauri::command]
fn cancel_scan(control: State<'_, ScanControl>) {
    if let Ok(flag) = control.0.lock() {
        flag.store(true, Ordering::Relaxed);
    }
}

/// Why a removal failed, and how many bytes it freed before failing (PLAN 3.7c).
#[derive(serde::Serialize, Debug)]
struct RemovalFailure {
    message: String,
    freed: u64,
}

impl From<String> for RemovalFailure {
    fn from(message: String) -> Self {
        Self { message, freed: 0 }
    }
}

impl From<&str> for RemovalFailure {
    fn from(message: &str) -> Self {
        Self {
            message: message.to_string(),
            freed: 0,
        }
    }
}

/// Delete one item from the last scan. Returns the bytes freed and whether the
/// item went to the Trash.
#[tauri::command]
async fn cleanup_item(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    store: State<'_, Mutex<ScanStore>>,
    id: String,
    mode: Option<String>,
) -> Result<Removed, RemovalFailure> {
    if !shell::may_remove(window.label()) {
        return Err("Items can only be removed from the main window.".into());
    }
    let mode = match mode {
        None => DeleteMode::Permanent,
        Some(value) => DeleteMode::parse(&value).ok_or("Unknown delete mode.")?,
    };

    // Claim the item: a second request for the same id (a double-click, or React running an
    // effect twice in development) finds nothing and never deletes the same path concurrently.
    let (item, roots, generation) = {
        let mut guard = store.lock().map_err(lock_err)?;
        // Never remove the last remaining copy of a duplicate set.
        if let Some(siblings) = guard.duplicate_siblings.get(&id) {
            let another_copy_exists = siblings.iter().any(|p| {
                std::fs::symlink_metadata(p)
                    .map(|m| m.is_file())
                    .unwrap_or(false)
            });
            if !another_copy_exists {
                return Err(
                    "This is the last remaining copy. Keep at least one copy of a duplicate set."
                        .into(),
                );
            }
        }
        let item = guard
            .items
            .remove(&id)
            .ok_or("This item is not part of the last scan, or is already being removed.")?;
        (item, guard.allowed_roots.clone(), guard.generation)
    };
    let mode = cleanup_engine::delete_mode_for(&item.item, mode);

    let item_for_task = item.clone();
    let result: Result<Removed, RemovalFailure> = tauri::async_runtime::spawn_blocking(move || {
        let running = cleanup_engine::running_process_names();
        if let Some(app) = cleanup_engine::blocking_app(&item_for_task, &running) {
            return Err(format!("Close {app} first, then try again.").into());
        }
        let home = dirs::home_dir().ok_or("Cannot find your home folder.")?;
        let protected = cleanup_engine::protected_paths(&home);
        cleanup_engine::execute(&item_for_task, &roots, &protected, mode).map_err(|message| {
            RemovalFailure {
                message,
                freed: cleanup_engine::freed_after_failure(&item_for_task),
            }
        })
    })
    .await
    .map_err(|e| RemovalFailure::from(format!("Cleanup failed: {e}")))
    .and_then(|r| r);

    // Remember what this removal freed. History is a side effect: it never changes the result.
    let outcome = match &result {
        Ok(removed) => Ok((removed.bytes, removed.trashed)),
        Err(failure) => Err(failure.freed),
    };
    if let Some(entry) = history::entry_for(&item.item, outcome, history::now_secs()) {
        match app.path().app_data_dir() {
            Ok(dir) => history::record(&dir, &entry),
            Err(e) => eprintln!("Sweep: no data folder for the cleanup history: {e}"),
        }
    }

    match result {
        Ok(removed) => Ok(removed),
        Err(err) => {
            // Give the item back so the user can retry, unless a newer scan replaced the store.
            let mut guard = store.lock().map_err(lock_err)?;
            if guard.generation == generation {
                guard.items.insert(id, item);
            }
            Err(err)
        }
    }
}

/// One tool in the menu bar panel, with the space its Safe items take.
#[derive(serde::Serialize, Debug, PartialEq, Eq)]
struct SafeTool {
    module: String,
    bytes: u64,
}

/// What the last scan found safe to clean, for the menu bar panel (PLAN 4.19).
#[derive(serde::Serialize, Debug, PartialEq, Eq)]
struct SafeSummary {
    bytes: u64,
    count: usize,
    /// Largest first.
    tools: Vec<SafeTool>,
    /// Null when nothing has been scanned since Sweep opened.
    scanned_at: Option<i64>,
}

/// Counts the items Review selects on its own: Safe, and not held open by a running app.
fn safe_summary<'a>(
    items: impl Iterator<Item = &'a CleanupItem>,
    scanned_at: Option<i64>,
) -> SafeSummary {
    let mut by_tool: HashMap<&str, u64> = HashMap::new();
    let (mut bytes, mut count) = (0, 0);
    for item in items.filter(|i| i.status == Safety::Safe && i.blocked_by.is_none()) {
        bytes += item.size_bytes;
        count += 1;
        *by_tool.entry(item.module.as_str()).or_default() += item.size_bytes;
    }
    let mut tools: Vec<SafeTool> = by_tool
        .into_iter()
        .map(|(module, bytes)| SafeTool {
            module: module.to_string(),
            bytes,
        })
        .collect();
    tools.sort_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| a.module.cmp(&b.module)));
    SafeSummary {
        bytes,
        count,
        tools,
        scanned_at,
    }
}

#[tauri::command]
fn get_safe_summary(store: State<'_, Mutex<ScanStore>>) -> Result<SafeSummary, String> {
    let guard = store.lock().map_err(lock_err)?;
    Ok(safe_summary(
        guard.items.values().map(|s| &s.item),
        guard.scanned_at,
    ))
}

/// Totals of everything Sweep has removed (PLAN 4.5).
#[tauri::command]
fn get_history(app: tauri::AppHandle) -> Result<history::HistorySummary, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(history::summarize(
        &history::load(&dir),
        history::now_secs(),
    ))
}

#[tauri::command]
fn clear_history(app: tauri::AppHandle) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    history::clear(&dir).map_err(|e| format!("Could not clear the history: {e}"))
}

#[tauri::command]
fn get_app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
async fn select_directory(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_folder()
            .and_then(|f| f.into_path().ok())
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| format!("Could not open the folder picker: {e}"))
}

/// Show a scanned item in Finder (or the platform file manager).
#[tauri::command]
fn reveal_item(store: State<'_, Mutex<ScanStore>>, id: String) -> Result<(), String> {
    let path = {
        let guard = store.lock().map_err(lock_err)?;
        guard
            .items
            .get(&id)
            .map(|s| s.item.path.clone())
            .ok_or("This item is not part of the last scan. Scan again.")?
    };
    let mut cmd = if cfg!(target_os = "macos") {
        let mut c = std::process::Command::new("open");
        c.arg("-R");
        c
    } else if cfg!(target_os = "windows") {
        let mut c = std::process::Command::new("explorer");
        c.arg("/select,");
        c
    } else {
        std::process::Command::new("xdg-open")
    };
    let target = if cfg!(any(target_os = "macos", target_os = "windows")) {
        PathBuf::from(&path)
    } else {
        Path::new(&path)
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_default()
    };
    cmd.arg(target)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not show the item: {e}"))
}

/// Only web and email links may leave the app; never file:// or app URL schemes.
fn is_allowed_external(url: &str) -> bool {
    let scheme_ok = url.starts_with("https://") || url.starts_with("mailto:");
    scheme_ok
        && url.len() > "mailto:".len()
        && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// Open an https or mailto link with the default app. Replaces the shell plugin (PLAN 0.6).
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    if !is_allowed_external(&url) {
        return Err("Only https and email links can be opened.".to_string());
    }
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(target_os = "windows") {
        "explorer"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(&url)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open the link: {e}"))
}

/// Report whether macOS is hiding protected folders (Full Disk Access, PLAN 3.8).
/// On other systems this permission does not exist, so the answer is unknown.
#[tauri::command]
fn check_full_disk_access() -> access::FdaStatus {
    if cfg!(target_os = "macos") {
        match dirs::home_dir() {
            Some(home) => access::full_disk_access_at(&home),
            None => access::FdaStatus::Unknown,
        }
    } else {
        access::FdaStatus::Unknown
    }
}

/// Open the Full Disk Access pane in System Settings. Fixed URL, takes no arguments.
#[tauri::command]
fn open_privacy_settings() -> Result<(), String> {
    if cfg!(target_os = "macos") {
        std::process::Command::new("open")
            .arg(access::PRIVACY_URL)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not open Privacy settings: {e}"))
    } else {
        Err("Full Disk Access is only used on macOS.".to_string())
    }
}

#[derive(serde::Serialize)]
struct SystemInfo {
    os_name: String,
    os_version: String,
    cpu_usage: f32,
    ram_total: u64,
    ram_used: u64,
    disk_total: u64,
    disk_free: u64,
}

/// Space of the volume holding the home folder, counted once (PLAN 1.2).
fn home_disk_space() -> (u64, u64) {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
    let disks = Disks::new_with_refreshed_list();
    disks
        .iter()
        .filter(|d| home.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .or_else(|| disks.iter().find(|d| d.mount_point() == Path::new("/")))
        .map(|d| (d.total_space(), d.available_space()))
        .unwrap_or((0, 0))
}

#[tauri::command]
fn get_system_info(state: State<'_, SysState>) -> Result<SystemInfo, String> {
    let (cpu_usage, ram_total, ram_used) = {
        let mut sys = state.sys.lock().map_err(lock_err)?;
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        (
            sys.global_cpu_info().cpu_usage(),
            sys.total_memory(),
            sys.used_memory(),
        )
    };

    let (disk_total, disk_free) = {
        let mut cache = state.disk_cache.lock().map_err(lock_err)?;
        match *cache {
            Some((at, total, free)) if at.elapsed() < DISK_REFRESH => (total, free),
            _ => {
                let (total, free) = home_disk_space();
                *cache = Some((Instant::now(), total, free));
                (total, free)
            }
        }
    };

    Ok(SystemInfo {
        os_name: System::name().unwrap_or_else(|| "Unknown".to_string()),
        os_version: System::os_version().unwrap_or_else(|| "Unknown".to_string()),
        cpu_usage,
        ram_total,
        ram_used,
        disk_total,
        disk_free,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut sys = System::new();
    sys.refresh_cpu_usage();
    sys.refresh_memory();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_liquid_glass::init())
        .manage(shell::ShellState::default())
        .manage(Mutex::new(ScanStore::default()))
        .manage(ScanControl::default())
        .manage(SysState {
            sys: Mutex::new(sys),
            disk_cache: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            scan_environment,
            cancel_scan,
            find_large_files,
            find_duplicates,
            list_chat_files,
            list_apps,
            item_thumbnail,
            quick_look_item,
            get_disk_map,
            register_map_items,
            cleanup_item,
            get_history,
            clear_history,
            select_directory,
            open_external,
            reveal_item,
            get_system_info,
            get_app_version,
            check_full_disk_access,
            open_privacy_settings,
            get_safe_summary,
            shell::set_app_menu,
            shell::set_menu_bar_icon,
            shell::set_window_theme,
            shell::panel_action,
            shell::resize_panel
        ])
        .on_window_event(shell::on_window_event)
        .setup(|app| {
            shell::setup(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!());

    match app {
        Ok(app) => app.run(|_app, _event| {
            // A click on the Dock icon brings back a window that was closed to the menu bar.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                shell::show_main(_app);
            }
        }),
        Err(e) => eprintln!("Sweep failed to start: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::{is_allowed_external, safe_summary, SafeTool};
    use crate::cleanup_engine::{CleanupItem, Safety};

    fn item(
        module: &str,
        size_bytes: u64,
        status: Safety,
        blocked_by: Option<&str>,
    ) -> CleanupItem {
        CleanupItem {
            id: format!("{module}-{size_bytes}"),
            path: format!("/tmp/{module}"),
            file_type: module.to_string(),
            category: "Cache".to_string(),
            group: "Dev Tools".to_string(),
            module: module.to_string(),
            size_bytes,
            status,
            description: String::new(),
            blocked_by: blocked_by.map(str::to_string),
            last_active: None,
        }
    }

    #[test]
    fn panel_counts_only_safe_items_that_can_be_removed_now() {
        let items = [
            item("node", 10, Safety::Safe, None),
            item("xcode", 40, Safety::Safe, None),
            item("node", 5, Safety::Safe, None),
            item("browsers", 100, Safety::Safe, Some("Google Chrome")),
            item("ai", 200, Safety::Review, None),
            item("system", 400, Safety::Danger, None),
        ];
        let summary = safe_summary(items.iter(), Some(7));
        assert_eq!((summary.bytes, summary.count), (55, 3));
        assert_eq!(summary.scanned_at, Some(7));
        assert_eq!(
            summary.tools,
            vec![
                SafeTool {
                    module: "xcode".to_string(),
                    bytes: 40
                },
                SafeTool {
                    module: "node".to_string(),
                    bytes: 15
                },
            ]
        );
    }

    #[test]
    fn external_links() {
        assert!(is_allowed_external("https://github.com/abdulrasol"));
        assert!(is_allowed_external("mailto:abdulrsol97@gmail.com"));
        assert!(!is_allowed_external("file:///etc/passwd"));
        assert!(!is_allowed_external("x-apple.systempreferences:com.apple"));
        assert!(!is_allowed_external("http://example.com"));
        assert!(!is_allowed_external("https://a.com/ -a Calculator"));
        assert!(!is_allowed_external("mailto:"));
    }
}
