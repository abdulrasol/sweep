//! Global caches of more developer tools and Adobe apps (PLAN 2.24 and 2.25).
//!
//! Only folders the tool documents as a cache are listed. Several of these tools keep
//! sign-ins or cluster settings right next to the cache; those files are in [`PROTECTED`].

use super::{GlobalRule, Safety};
use Safety::{Review, Safe};

const NONE: &[&str] = &[];
const ADOBE: &[&str] = &[
    "Adobe Premiere Pro",
    "Adobe Premiere Pro 2024",
    "Adobe Premiere Pro 2025",
    "Adobe Premiere Pro 2026",
    "Adobe Premiere Pro 2027",
    "Adobe After Effects",
    "Adobe After Effects 2024",
    "Adobe After Effects 2025",
    "Adobe After Effects 2026",
    "Adobe After Effects 2027",
];

const fn rule(
    module: &'static str,
    label: &'static str,
    home_rel: &'static str,
    category: &'static str,
    safety: Safety,
    blocked: &'static [&'static str],
    note: &'static str,
) -> GlobalRule {
    GlobalRule {
        module,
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
    // ----- Compilers and linters --------------------------------------------
    rule("tool_caches", "sccache", "Library/Caches/Mozilla.sccache", "Build Cache", Safe, &["sccache"],
        "Compiled objects shared between builds. The next build of each project is slower."),
    rule("tool_caches", "ccache", "Library/Caches/ccache", "Build Cache", Safe, &["ccache"],
        "Compiled C and C++ objects shared between builds. The next build of each project is slower."),
    rule("tool_caches", "golangci-lint", "Library/Caches/golangci-lint", "Build Cache", Safe, &["golangci-lint"], ""),
    rule("tool_caches", "pre-commit", ".cache/pre-commit", "Package Cache", Review, &["pre-commit"],
        "Hook environments installed by pre-commit. They are downloaded and built again on your next commit, so that commit needs the internet."),
    rule("tool_caches", "Trivy", "Library/Caches/trivy", "Download Cache", Review, &["trivy"],
        "Vulnerability databases and scan results. The next scan downloads the databases again."),
    // ----- Clusters ----------------------------------------------------------
    rule("devops", "Helm", "Library/Caches/helm", "Package Cache", Safe, &["helm"], ""),
    rule("devops", "Kubernetes", ".kube/cache", "Tool Cache", Safe, &["kubectl"],
        "API details kubectl remembers for each cluster. Your cluster settings and sign-ins are kept."),
    rule("devops", "minikube", ".minikube/cache", "Download Cache", Review, &["minikube"],
        "Kubernetes images and binaries downloaded by minikube. The next minikube start downloads them again. Your clusters are kept."),
    // ----- JVM ------------------------------------------------------------------
    rule("android", "Kotlin/Native", ".konan", "Toolchains", Review, &["studio", "java"],
        "Kotlin/Native compilers and libraries used by Kotlin Multiplatform. The next build downloads what it needs again, which can be several GB and slow."),
    rule("java", "Coursier", "Library/Caches/Coursier/v1", "Package Cache", Review, &["java"],
        "Scala dependencies. They are downloaded again on the next build. Java versions installed by Coursier are kept."),
    rule("java", "Ivy", ".ivy2/cache", "Package Cache", Review, &["java"],
        "Ivy and sbt dependencies. They are downloaded again on the next build. Packages you published locally are kept."),
    // ----- JavaScript -----------------------------------------------------------
    rule("node", "Expo Go for simulators", ".expo/ios-simulator-app-cache", "Download Cache", Safe, NONE, ""),
    rule("node", "Expo Go for Android", ".expo/android-apk-cache", "Download Cache", Safe, NONE, ""),
    rule("node", "node-gyp", "Library/Caches/node-gyp", "Download Cache", Safe, NONE, ""),
    rule("node", "Prisma engines", ".cache/prisma", "Download Cache", Safe, NONE, ""),
    rule("node", "TypeScript", "Library/Caches/typescript", "Package Cache", Safe, NONE,
        "Type definitions your editor downloads for JavaScript files. It downloads them again."),
    // ----- Other languages -----------------------------------------------------
    rule("ruby", "Bundler", ".bundle/cache", "Package Cache", Safe, &["bundle"], ""),
    rule("ruby", "RubyGems downloads", ".gem/ruby/*/cache", "Package Cache", Safe, &["gem", "bundle"],
        "Downloaded .gem files. The installed gems are kept."),
    rule("python", "pyenv downloads", ".pyenv/cache", "Download Cache", Safe, &["pyenv"],
        "Python source archives downloaded by pyenv. The installed Python versions are kept."),
    rule("dotnet", "NuGet", ".nuget/packages", "Package Cache", Safe, &["dotnet"],
        "NuGet packages. They are downloaded again on the next restore."),
    // ----- Adobe ------------------------------------------------------------------
    rule("adobe", "Adobe media cache", "Library/Application Support/Adobe/Common/Media Cache Files", "Media Cache", Review, ADOBE,
        "Converted copies of the media in your projects. Premiere Pro and After Effects build them again when you open a project, which is slow for large ones. Your original media is kept."),
    rule("adobe", "Adobe media cache index", "Library/Application Support/Adobe/Common/Media Cache", "Media Cache", Review, ADOBE,
        "The index of the Adobe media cache. Remove it together with the media cache files."),
];

pub(super) fn rules() -> impl Iterator<Item = &'static GlobalRule> {
    RULES.iter()
}

/// Settings, sign-ins and installed tools that sit next to these caches.
pub(super) const PROTECTED: &[&str] = &[
    ".kube",
    ".kube/config",
    ".minikube/machines",
    ".minikube/profiles",
    ".expo",
    ".expo/state.json",
    ".ivy2/local",
    ".pyenv/versions",
    ".nuget/NuGet",
    ".bundle/config",
    "Library/Caches/Coursier/jvm",
    "Library/Caches/Coursier/arc",
];

#[cfg(all(test, unix))]
mod tests {
    use super::super::test_util::{find, scan_home, write};
    use super::super::{delete_path_with, protected_paths, DeleteMode};
    use super::*;
    use std::collections::HashSet;
    use tempfile::TempDir;

    fn modules() -> Vec<&'static str> {
        let set: HashSet<&str> = RULES.iter().map(|r| r.module).collect();
        set.into_iter().collect()
    }

    #[test]
    fn every_cache_is_found_with_its_level() {
        let d = TempDir::new().unwrap();
        for r in RULES {
            write(
                &d.path().join(r.home_rel.replace('*', "3.3.0")).join("blob"),
                5000,
            );
        }
        let found = scan_home(d.path(), &modules(), &HashSet::new());
        for r in RULES {
            let rel = r.home_rel.replace('*', "3.3.0");
            let item = &find(&found, &rel).expect(&rel).item;
            assert_eq!(
                (item.status, item.module.as_str()),
                (r.safety, r.module),
                "{rel}"
            );
        }
        assert_eq!(found.items.len(), RULES.len());
    }

    #[test]
    fn settings_and_installed_tools_are_never_listed_or_deleted() {
        let d = TempDir::new().unwrap();
        for rel in PROTECTED {
            let p = d.path().join(rel);
            if p.exists() {
                continue;
            }
            write(&p.join("keep"), 5000);
        }
        write(
            &d.path().join(
                "Library/Application Support/Adobe/Common/Motion Graphics Templates/mine.mogrt",
            ),
            5000,
        );
        write(&d.path().join(".gem/ruby/3.3.0/gems/rails/a.rb"), 5000);
        write(&d.path().join(".gem/credentials"), 5000);
        let r = scan_home(d.path(), &modules(), &HashSet::new());
        assert!(
            r.items.is_empty(),
            "{:?}",
            r.items.iter().map(|i| &i.item.path).collect::<Vec<_>>()
        );

        // Even a scanned item that points at one of them is refused.
        write(&d.path().join(".kube/cache/blob"), 5000);
        let r = scan_home(d.path(), &["devops"], &HashSet::new());
        let protected = protected_paths(&d.path().canonicalize().unwrap());
        for rel in PROTECTED {
            let mut item = r.items[0].clone();
            let path = d.path().join(rel);
            item.item.path = path.to_string_lossy().into_owned();
            item.canonical = path.canonicalize().unwrap();
            let refused = delete_path_with(
                &item,
                &[d.path().canonicalize().unwrap()],
                &protected,
                DeleteMode::Permanent,
                &|_| Ok(()),
            );
            assert!(refused.is_err(), "{rel}");
            assert!(path.exists(), "{rel}");
        }
    }
}
