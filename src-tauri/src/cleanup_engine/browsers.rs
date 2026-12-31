//! Web browser caches and Chrome's downloaded AI model (PLAN 2.20).
//!
//! Chromium keeps its disk cache under `~/Library/Caches`, at the same relative path
//! its profiles have under `~/Library/Application Support` (see Chromium's
//! `docs/user_data_dir.md`), so these folders never hold bookmarks, passwords, cookies
//! or history. Those live in the profile folders, which are in [`PROTECTED`].

use super::{GlobalRule, Safety};
use Safety::{Review, Safe};

const MODULE: &str = "browsers";

const fn cache(
    label: &'static str,
    home_rel: &'static str,
    blocked: &'static [&'static str],
) -> GlobalRule {
    GlobalRule {
        module: MODULE,
        label,
        home_rel,
        category: "Browser Cache",
        safety: Safe,
        blocked_if_running: blocked,
        split_children: false,
        note: "Copies of pages and images the browser downloads again. Bookmarks, passwords, cookies and history are kept.",
        min_bytes: 1,
    }
}

const fn chrome_model(home_rel: &'static str) -> GlobalRule {
    GlobalRule {
        module: MODULE,
        label: "Chrome AI model",
        home_rel,
        category: "AI Model Cache",
        safety: Review,
        blocked_if_running: CHROME,
        split_children: false,
        note: "The AI model Chrome downloads for its on-device features (about 4 GB). Chrome downloads it again unless you turn off On-device AI in Chrome's Settings, under System.",
        min_bytes: 1,
    }
}

const CHROME: &[&str] = &["Google Chrome"];
const EDGE: &[&str] = &["Microsoft Edge"];
const ARC: &[&str] = &["Arc"];
const SAFARI: &[&str] = &["Safari"];
const OPERA: &[&str] = &["Opera"];

static RULES: &[GlobalRule] = &[
    cache("Google Chrome", "Library/Caches/Google/Chrome", CHROME),
    cache(
        "Google Chrome Beta",
        "Library/Caches/Google/Chrome Beta",
        &["Google Chrome Beta"],
    ),
    cache(
        "Google Chrome Canary",
        "Library/Caches/Google/Chrome Canary",
        &["Google Chrome Canary"],
    ),
    cache("Chromium", "Library/Caches/Chromium", &["Chromium"]),
    cache(
        "Brave",
        "Library/Caches/BraveSoftware/Brave-Browser",
        &["Brave Browser"],
    ),
    cache("Microsoft Edge", "Library/Caches/Microsoft Edge", EDGE),
    cache(
        "Microsoft Edge",
        "Library/Caches/com.microsoft.edgemac",
        EDGE,
    ),
    cache("Arc", "Library/Caches/Arc", ARC),
    cache("Arc", "Library/Caches/company.thebrowser.Browser", ARC),
    cache("Vivaldi", "Library/Caches/Vivaldi", &["Vivaldi"]),
    cache("Opera", "Library/Caches/com.operasoftware.Opera", OPERA),
    cache("Firefox", "Library/Caches/Firefox", &["firefox"]),
    cache("Safari", "Library/Caches/com.apple.Safari", SAFARI),
    cache(
        "Safari",
        "Library/Containers/com.apple.Safari/Data/Library/Caches/com.apple.Safari",
        SAFARI,
    ),
    chrome_model("Library/Application Support/Google/Chrome/OptGuideOnDeviceModel"),
    chrome_model("Library/Application Support/Google/Chrome/*/OptGuideOnDeviceModel"),
];

pub(super) fn rules() -> impl Iterator<Item = &'static GlobalRule> {
    RULES.iter()
}

/// Folders with the user's browser data. They and their ancestors are never deleted.
pub(super) const PROTECTED: &[&str] = &[
    "Library/Application Support/Google/Chrome/Default",
    "Library/Application Support/Google/Chrome Beta/Default",
    "Library/Application Support/Google/Chrome Canary/Default",
    "Library/Application Support/Chromium/Default",
    "Library/Application Support/BraveSoftware/Brave-Browser/Default",
    "Library/Application Support/Microsoft Edge/Default",
    "Library/Application Support/Arc/User Data/Default",
    "Library/Application Support/Vivaldi/Default",
    "Library/Application Support/com.operasoftware.Opera",
    "Library/Application Support/Firefox/Profiles",
    "Library/Safari",
    "Library/Containers/com.apple.Safari",
];

#[cfg(all(test, unix))]
mod tests {
    use super::super::test_util::{find, scan_home, write};
    use super::*;
    use std::collections::HashSet;
    use tempfile::TempDir;

    const CACHES: &[&str] = &[
        "Library/Caches/Google/Chrome",
        "Library/Caches/BraveSoftware/Brave-Browser",
        "Library/Caches/Microsoft Edge",
        "Library/Caches/Arc",
        "Library/Caches/Firefox",
        "Library/Containers/com.apple.Safari/Data/Library/Caches/com.apple.Safari",
    ];

    #[test]
    fn browser_caches_are_safe_and_browsing_data_stays() {
        let d = TempDir::new().unwrap();
        for rel in CACHES {
            write(&d.path().join(rel).join("Default/Cache/data_0"), 5000);
        }
        let support = d.path().join("Library/Application Support");
        // Negative: everything the user would miss.
        for rel in [
            "Google/Chrome/Default/Bookmarks",
            "Google/Chrome/Default/Login Data",
            "Google/Chrome/Default/Cookies",
            "Google/Chrome/Default/IndexedDB/site/db",
            "Firefox/Profiles/x.default/places.sqlite",
            "Firefox/Profiles/x.default/logins.json",
        ] {
            write(&support.join(rel), 5000);
        }
        write(&d.path().join("Library/Safari/Bookmarks.plist"), 5000);

        let r = scan_home(d.path(), &[MODULE], &HashSet::new());
        for rel in CACHES {
            assert_eq!(find(&r, rel).expect(rel).item.status, Safe, "{rel}");
        }
        assert_eq!(r.items.len(), CACHES.len());
    }

    #[test]
    fn chrome_model_is_review_wherever_chrome_put_it() {
        let d = TempDir::new().unwrap();
        let chrome = d.path().join("Library/Application Support/Google/Chrome");
        write(
            &chrome.join("OptGuideOnDeviceModel/2025.8.8/weights.bin"),
            5000,
        );
        write(
            &chrome.join("Default/OptGuideOnDeviceModel/weights.bin"),
            5000,
        );
        // Negative: the profile next to the model stays.
        write(&chrome.join("Default/History"), 5000);

        let r = scan_home(d.path(), &[MODULE], &HashSet::new());
        assert_eq!(r.items.len(), 2);
        for i in &r.items {
            assert_eq!(i.item.status, Review);
            assert!(i.item.path.ends_with("OptGuideOnDeviceModel"));
        }
    }

    #[test]
    fn a_running_browser_blocks_only_its_own_rows() {
        let d = TempDir::new().unwrap();
        for rel in CACHES {
            write(&d.path().join(rel).join("x"), 5000);
        }
        let running = HashSet::from(["google chrome".to_string()]);
        let r = scan_home(d.path(), &[MODULE], &running);
        let blocked = |rel| find(&r, rel).unwrap().item.blocked_by.clone();
        assert_eq!(
            blocked("Caches/Google/Chrome").as_deref(),
            Some("Google Chrome")
        );
        assert_eq!(blocked("Caches/Firefox"), None);
    }
}
