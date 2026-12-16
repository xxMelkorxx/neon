use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::domain::enums::GitFileStatus;
use crate::domain::errors::DomainError;
use crate::domain::models::{GitBranch, GitCommit, GitStatusSummary};
use crate::domain::ports::git::GitProvider;
use crate::utils::process::new_background_command;

const FIELD_SEP: char = '\x1f';

/// CLI-backed `GitProvider` delegating to the local `git` executable.
#[derive(Clone, Default)]
pub struct CliGitProvider;

impl CliGitProvider {
    /// Creates a new `CliGitProvider`.
    ///
    /// # Returns
    /// Initialized Git provider.
    pub fn new() -> Self {
        Self
    }

    fn run_git(repo_path: &Path, args: &[&str]) -> Result<String, DomainError> {
        let output = new_background_command("git")
            .args(args)
            .current_dir(repo_path)
            .output()
            .map_err(|err| DomainError::Filesystem(format!("Failed to execute git: {err}")))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(DomainError::Filesystem(if stderr.is_empty() {
                "Git command failed".to_string()
            } else {
                stderr
            }));
        }

        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    fn ref_exists(repo_path: &Path, ref_name: &str) -> bool {
        new_background_command("git")
            .args(["show-ref", "--verify", "--quiet", ref_name])
            .current_dir(repo_path)
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }

    fn insert_ancestor_dirs(path: &str, dirs: &mut HashSet<String>) {
        let mut cursor = path;
        while let Some(idx) = cursor.rfind('/') {
            let parent = &cursor[..idx];
            if parent.is_empty() || !dirs.insert(parent.to_string()) {
                break;
            }
            cursor = parent;
        }
    }

    fn mark_ignored_only_dirs(repo_path: &Path, statuses: &mut HashMap<String, GitFileStatus>) {
        let mut non_ignored_dirs: HashSet<String> = HashSet::new();

        if let Ok(tracked_raw) = Self::run_git(repo_path, &["ls-files", "-z"]) {
            for tracked in tracked_raw.split('\0') {
                if !tracked.is_empty() {
                    Self::insert_ancestor_dirs(tracked, &mut non_ignored_dirs);
                }
            }
        }

        let mut ignored_paths: Vec<String> = Vec::new();
        for (path, status) in statuses.iter() {
            if *status == GitFileStatus::Ignored {
                ignored_paths.push(path.clone());
            } else {
                Self::insert_ancestor_dirs(path, &mut non_ignored_dirs);
            }
        }

        for path in ignored_paths {
            let mut cursor = path.as_str();
            while let Some(idx) = cursor.rfind('/') {
                let parent = &cursor[..idx];
                if parent.is_empty() || non_ignored_dirs.contains(parent) {
                    break;
                }
                statuses
                    .entry(parent.to_string())
                    .or_insert(GitFileStatus::Ignored);
                cursor = parent;
            }
        }
    }

    fn parse_porcelain_statuses(raw: &str, prefix: &str) -> HashMap<String, GitFileStatus> {
        let mut statuses = HashMap::new();
        let mut parts = raw.split('\0');
        while let Some(entry) = parts.next() {
            if entry.len() < 4 {
                continue;
            }
            let code = &entry[0..2];
            let raw_path = entry[3..].trim_end_matches('/').replace('\\', "/");
            let path = if prefix.is_empty() {
                raw_path
            } else if let Some(stripped) = raw_path.strip_prefix(prefix) {
                stripped.to_string()
            } else {
                continue;
            };
            if path.is_empty() {
                continue;
            }

            let status = match code {
                "!!" => GitFileStatus::Ignored,
                "??" => GitFileStatus::Untracked,
                "UU" | "AA" | "DD" | "AU" | "UA" | "DU" | "UD" => GitFileStatus::Conflicted,
                _ => {
                    let bytes = code.as_bytes();
                    if bytes[0] == b'R' || bytes[0] == b'C' {
                        let _ = parts.next();
                    }
                    if bytes[0] == b'A' && bytes[1] == b' ' {
                        GitFileStatus::Added
                    } else {
                        GitFileStatus::Modified
                    }
                }
            };
            statuses.insert(path, status);
        }
        statuses
    }
}

impl GitProvider for CliGitProvider {
    fn get_status(
        &self,
        repo_path: &Path,
        commit_limit: usize,
    ) -> Result<GitStatusSummary, DomainError> {
        let inside = Self::run_git(repo_path, &["rev-parse", "--is-inside-work-tree"]);
        if inside.is_err() || inside.as_deref().map(str::trim) != Ok("true") {
            return Ok(GitStatusSummary {
                is_repo: false,
                current_branch: None,
                branches: Vec::new(),
                commits: Vec::new(),
                file_statuses: HashMap::new(),
            });
        }

        let current_branch = Self::run_git(repo_path, &["rev-parse", "--abbrev-ref", "HEAD"])
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let local_raw =
            Self::run_git(repo_path, &["branch", "--format=%(refname:short)"]).unwrap_or_default();
        let mut branches: Vec<GitBranch> = local_raw
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(|name| GitBranch {
                is_current: current_branch.as_deref() == Some(name),
                is_remote: false,
                name: name.to_string(),
            })
            .collect();

        let remote_raw = Self::run_git(repo_path, &["branch", "-r", "--format=%(refname:short)"])
            .unwrap_or_default();
        for name in remote_raw
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.ends_with("/HEAD") && *line != "HEAD")
        {
            branches.push(GitBranch {
                name: name.to_string(),
                is_current: false,
                is_remote: true,
            });
        }

        let limit_str = commit_limit.max(1).to_string();
        let log_raw = Self::run_git(
            repo_path,
            &[
                "log",
                "-n",
                &limit_str,
                "--pretty=format:%h%x1f%s%x1f%D%x1f%cr",
            ],
        )
        .unwrap_or_default();

        let commits: Vec<GitCommit> = log_raw
            .lines()
            .filter_map(|line| {
                let parts: Vec<&str> = line.split(FIELD_SEP).collect();
                if parts.len() < 4 {
                    return None;
                }
                Some(GitCommit {
                    hash: parts[0].to_string(),
                    message: parts[1].to_string(),
                    refs: parts[2].to_string(),
                    relative_time: parts[3].to_string(),
                })
            })
            .collect();

        let repo_prefix = Self::run_git(repo_path, &["rev-parse", "--show-prefix"])
            .unwrap_or_default()
            .trim()
            .to_string();
        let porcelain_raw = Self::run_git(
            repo_path,
            &[
                "status",
                "--porcelain=v1",
                "-z",
                "--ignored=matching",
                "--untracked-files=all",
            ],
        )
        .unwrap_or_default();
        let mut file_statuses = Self::parse_porcelain_statuses(&porcelain_raw, &repo_prefix);
        Self::mark_ignored_only_dirs(repo_path, &mut file_statuses);

        Ok(GitStatusSummary {
            is_repo: true,
            current_branch,
            branches,
            commits,
            file_statuses,
        })
    }

    fn checkout_branch(&self, repo_path: &Path, branch_name: &str) -> Result<(), DomainError> {
        let trimmed = branch_name.trim();
        if trimmed.is_empty() || trimmed.starts_with('-') {
            return Err(DomainError::Validation(
                "Invalid Git branch name".to_string(),
            ));
        }

        let is_local = Self::ref_exists(repo_path, &format!("refs/heads/{trimmed}"));
        let is_remote =
            !is_local && Self::ref_exists(repo_path, &format!("refs/remotes/{trimmed}"));

        if is_remote {
            if let Some((_, short_name)) = trimmed.split_once('/') {
                if Self::ref_exists(repo_path, &format!("refs/heads/{short_name}")) {
                    Self::run_git(repo_path, &["checkout", short_name])?;
                } else {
                    Self::run_git(repo_path, &["checkout", "-t", trimmed])?;
                }
                return Ok(());
            }
        }

        Self::run_git(repo_path, &["checkout", trimmed])?;
        Ok(())
    }

    fn create_branch(&self, repo_path: &Path, branch_name: &str) -> Result<(), DomainError> {
        let trimmed = branch_name.trim();
        if trimmed.is_empty() || trimmed.starts_with('-') {
            return Err(DomainError::Validation(
                "Invalid Git branch name".to_string(),
            ));
        }
        Self::run_git(repo_path, &["checkout", "-b", trimmed])?;
        Ok(())
    }
}
