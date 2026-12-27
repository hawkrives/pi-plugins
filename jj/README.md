# Jujutsu

jj repositories in Pi Roam's Changes tab, colocated with git or not. Needs `jj` (0.48 tested) on the machine read.

- **Stack**: the commits from where `@` left `trunk()` (with no remote: a local `main` or `master`) up to `@`.
  `@` shows as the uncommitted changes while it isn't empty.
- **Snapshots**: a refresh records the files on disk in `@`, as any jj command does.
- **Git**: this backend outranks git's. A git repository nested inside a jj one is still read by git.
