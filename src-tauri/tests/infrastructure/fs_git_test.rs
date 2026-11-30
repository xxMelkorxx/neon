use std::fs;
use std::path::Path;
use std::process::Command;

use agywarp_lib::domain::enums::GitFileStatus;
use agywarp_lib::domain::ports::filesystem::FileSystemProvider;
use agywarp_lib::domain::ports::git::GitProvider;
use agywarp_lib::infrastructure::fs::local_fs::LocalFileSystemProvider;
use agywarp_lib::infrastructure::git::cli_git::CliGitProvider;

#[test]
fn local_fs_lists_reads_writes_and_deletes_safely() {
    let root = std::env::temp_dir().join("agywarp_local_fs_test");
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(root.join("docs")).unwrap();
    fs::create_dir_all(root.join(".git/objects")).unwrap();
    fs::write(root.join("docs/note.md"), "hello").unwrap();

    let fs_prov = LocalFileSystemProvider::new();
    let entries = fs_prov.list_directory(&root, Path::new(""), true).unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].name, "docs");
    assert!(entries[0].is_dir);

    let content = fs_prov
        .read_file(&root, Path::new("docs/note.md"), 1024)
        .unwrap();
    assert_eq!(content, "hello");

    fs_prov
        .write_file(&root, Path::new("docs/note.md"), "updated")
        .unwrap();
    assert_eq!(
        fs_prov
            .read_file(&root, Path::new("docs/note.md"), 1024)
            .unwrap(),
        "updated"
    );

    assert!(fs_prov
        .read_file(&root, Path::new("../outside.txt"), 1024)
        .is_err());

    let renamed = fs_prov
        .rename_entry(&root, Path::new("docs/note.md"), "renamed.md")
        .unwrap();
    assert_eq!(renamed, "docs/renamed.md");
    assert!(!root.join("docs/note.md").exists());
    assert!(root.join("docs/renamed.md").exists());
    assert!(fs_prov
        .rename_entry(&root, Path::new("docs/renamed.md"), "../escape.md")
        .is_err());

    fs_prov
        .delete_entry(&root, Path::new("docs/renamed.md"))
        .unwrap();
    assert!(!root.join("docs/renamed.md").exists());

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn cli_git_reads_branches_and_creates_new_branch() {
    let repo = std::env::temp_dir().join("agywarp_cli_git_test");
    let _ = fs::remove_dir_all(&repo);
    fs::create_dir_all(&repo).unwrap();

    Command::new("git").args(["init", "-b", "main"]).current_dir(&repo).output().unwrap();
    Command::new("git").args(["config", "user.email", "test@example.com"]).current_dir(&repo).output().unwrap();
    Command::new("git").args(["config", "user.name", "Test"]).current_dir(&repo).output().unwrap();
    fs::write(repo.join(".gitignore"), "*.log\nignored_dir/\n").unwrap();
    fs::write(repo.join("README.md"), "# Test").unwrap();
    Command::new("git").args(["add", "."]).current_dir(&repo).output().unwrap();
    Command::new("git").args(["commit", "-m", "initial commit"]).current_dir(&repo).output().unwrap();

    fs::write(repo.join("README.md"), "# Updated").unwrap();
    fs::write(repo.join("untracked.txt"), "new").unwrap();
    fs::write(repo.join("debug.log"), "ignored").unwrap();
    fs::create_dir_all(repo.join("ignored_dir")).unwrap();
    fs::write(repo.join("ignored_dir/a.txt"), "x").unwrap();

    let git = CliGitProvider::new();
    let status = git.get_status(&repo, 10).unwrap();
    assert!(status.is_repo);
    assert_eq!(status.current_branch.as_deref(), Some("main"));
    assert_eq!(status.commits.len(), 1);
    assert_eq!(status.commits[0].message, "initial commit");
    assert_eq!(
        status.file_statuses.get("README.md"),
        Some(&GitFileStatus::Modified)
    );
    assert_eq!(
        status.file_statuses.get("untracked.txt"),
        Some(&GitFileStatus::Untracked)
    );
    assert_eq!(
        status.file_statuses.get("debug.log"),
        Some(&GitFileStatus::Ignored)
    );
    assert_eq!(
        status.file_statuses.get("ignored_dir"),
        Some(&GitFileStatus::Ignored)
    );

    git.create_branch(&repo, "feat/phase-2").unwrap();
    let after = git.get_status(&repo, 10).unwrap();
    assert_eq!(after.current_branch.as_deref(), Some("feat/phase-2"));
    assert_eq!(after.branches.len(), 2);

    git.checkout_branch(&repo, "main").unwrap();
    assert_eq!(
        git.get_status(&repo, 10).unwrap().current_branch.as_deref(),
        Some("main")
    );

    let _ = fs::remove_dir_all(&repo);
}
