/* POSIX sh, because it runs on every machine. Values come as arguments and are never put in the text. */

/** Arguments: the folders to search, or none for home. Prints the agents installed and the clones up to two folders below. */
export const scanScript = `
for agent in claude codex opencode; do command -v "$agent" >/dev/null 2>&1 && printf 'agent\\t%s\\n' "$agent"; done
if [ $# -gt 0 ]; then find "$@" -maxdepth 3 -mindepth 1 -name node_modules -prune -o -type d -name .git -print -prune -o -type d -name '.?*' -prune 2>/dev/null
# macOS asks for permission when a program looks inside its personal folders.
else find "$HOME" -maxdepth 3 -mindepth 1 \\( -name node_modules -o -name Library -o -name Applications -o -name Desktop -o -name Documents -o -name Downloads -o -name Movies -o -name Music -o -name Pictures -o -name Public \\) -prune \\
  -o -type d -name .git -print -prune -o -type d -name '.?*' -prune 2>/dev/null
fi |
while IFS= read -r git; do
  url=$(git --git-dir="$git" config --get remote.origin.url) && printf 'repo\\t%s\\t%s\\n' "\${git%/.git}" "$url"
done
exit 0
`

/**
 * Arguments: clone, kind, number, branch or ref, repository. Prints the folder where the agent starts and, for a review,
 * the commit of the PR on the next line. A review starts next to its worktree, in a folder with the PR as text: the
 * agent needs neither the network nor the account, and no file written by the author of the PR is in place to be loaded.
 */
export const prepareScript = `
set -eu
export GIT_TERMINAL_PROMPT=0
clone=$1 kind=$2 number=$3 ref=$4 repo=$5
cd "$clone"
fail() { printf '%s\\n' "$1" >&2; exit 1; }
git fetch --quiet origin
# The default branch may have changed since the clone.
git remote set-head origin --auto >/dev/null
[ ! -L .worktree ] || fail 'A pasta .worktree é um symlink.'
git check-ignore --quiet .worktree/ || { mkdir -p .git/info; printf '\\n/.worktree/\\n' >> .git/info/exclude; }
folder="$clone/.worktree/$kind-$number"
if [ -e "$folder" ]; then
  [ -f "$folder/.git" ] && [ ! -L "$folder" ] || fail "A pasta $folder existe e não é uma worktree."
  [ "$(git -C "$folder" rev-parse --path-format=absolute --git-common-dir)" = "$(git rev-parse --path-format=absolute --git-common-dir)" ] || fail "A worktree $folder é de outro clone."
  if [ "$kind" = develop ]; then
    branch=$(git -C "$folder" symbolic-ref --quiet --short HEAD) || branch='nenhuma branch'
    [ "$branch" = "$ref" ] || fail "A worktree $folder está em $branch, e não em $ref. Volte para essa branch ou remova a worktree."
  fi
fi
if [ "$kind" = develop ]; then
  if [ ! -e "$folder" ]; then
    if git show-ref --verify --quiet "refs/heads/$ref"; then git worktree add --quiet "$folder" "$ref"
    else git worktree add --quiet --no-track -b "$ref" "$folder" refs/remotes/origin/HEAD; fi
  fi
else
  command -v gh >/dev/null 2>&1 || fail 'O gh não está instalado neste computador.'
  export GH_PROMPT_DISABLED=1
  git fetch --quiet origin "+refs/pull/$number/head:$ref"
  commit=$(git rev-parse --verify "$ref^{commit}")
  # The commit and not the branch, which already has the changes of a PR that was merged.
  base=$(gh pr view "$number" -R "$repo" --json baseRefOid --jq .baseRefOid)
  git cat-file -e "$base^{commit}" 2>/dev/null || git fetch --quiet origin "$base"
  if [ -e "$folder" ]; then
    [ -z "$(git -C "$folder" status --porcelain)" ] || fail "A worktree $folder tem mudanças. Confira antes de revisar de novo."
    git -C "$folder" checkout --quiet --detach refs/remotes/origin/HEAD
  else git worktree add --quiet --detach "$folder" refs/remotes/origin/HEAD; fi
  # A new folder each time: an older review keeps its text, and nothing is ever deleted.
  pull=$(mktemp -d "$folder-pull.XXXXXX")
  gh pr view "$number" -R "$repo" --json number,title,body,author,baseRefName,headRefName,comments,reviews > "$pull/pull.json"
  changes() { git -c core.quotePath=off diff --no-color --no-ext-diff --no-textconv "$@" "$base...$commit"; }
  changes > "$pull/changes.diff"
  [ -s "$pull/changes.diff" ] || fail 'O PR não tem mudanças para revisar.'
  changes --unified=1000000 > "$pull/files.diff"
  printf '%s\\n%s' "$pull" "$commit"
  exit 0
fi
printf '%s' "$folder"
`

/** Argument: the folder of a review. Prints what the agent wrote, if it is a plain file. Ends with 3 when it is too large, instead of cutting it. */
export const reviewScript = `
cd "$1" && [ -f review.md ] && [ ! -L review.md ] || exit 1
[ "$(wc -c < review.md)" -le 250000 ] || exit 3
cat review.md
`

/** Argument: the folder where Codex will start. Prints its MCP servers, which run outside of its sandbox. */
export const serversScript = `
cd "$1" && codex --disable plugins --disable apps mcp list --json
`
