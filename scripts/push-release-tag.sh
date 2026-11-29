#!/usr/bin/env bash
set -euo pipefail

release_tag=${1:-}
if [[ $# != 1 || ! "$release_tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "Usage: bash scripts/push-release-tag.sh v<version>" >&2
  exit 1
fi

release_ref="refs/tags/$release_tag"
release_object=$(git rev-parse --verify "$release_ref^{tag}")
release_commit=$(git rev-parse --verify "$release_ref^{commit}")

# Gitea is the source of the mirror. The tag must point to a commit already on its main branch.
git fetch --no-tags origin refs/heads/main
if ! git merge-base --is-ancestor "$release_commit" FETCH_HEAD; then
  echo "$release_tag does not point to a commit on origin/main." >&2
  exit 1
fi

git push origin "$release_ref:$release_ref"
release_expected="$release_object"$'\t'"$release_ref"
if [[ "$(git ls-remote --refs origin "$release_ref")" != "$release_expected" ]]; then
  echo "Could not verify $release_tag on Gitea." >&2
  exit 1
fi

for release_attempt in {1..12}; do
  if release_mirrored=$(git ls-remote --refs github "$release_ref"); then
    if [[ "$release_mirrored" == "$release_expected" ]]; then
      echo "$release_tag verified on Gitea and GitHub."
      exit 0
    fi
    if [[ -n "$release_mirrored" ]]; then
      echo "GitHub has a different tag object for $release_tag. Check the mirror before continuing." >&2
      exit 1
    fi
  fi
  if (( release_attempt < 12 )); then
    sleep 5
  fi
done

echo "$release_tag is on Gitea. Run Synchronize now in Gitea Mirror Settings and retry this command." >&2
exit 1
