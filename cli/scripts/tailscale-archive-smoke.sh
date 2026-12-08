#!/usr/bin/env bash
set -Eeuo pipefail

version="1.106.4"
machine="$(uname -m)"
case "$machine" in
  x86_64 | amd64)
    arch="amd64"
    expected="b2ed0c7b6109669d690ceef57e9112a0fc24f45c5cafacdc2ae999a91d1050f1"
    ;;
  aarch64 | arm64)
    arch="arm64"
    expected="60f9338104b1fef6cb1a9bfc2343ada46af245f31ec725851df267b8fa4d987d"
    ;;
  armv7l | armv7)
    arch="arm"
    expected="6ecc5b5f00c904fb2d43c4cde328093e7fce112f3b4a844012d455dc4671550a"
    ;;
  *)
    echo "Unsupported Tailscale smoke architecture: $machine" >&2
    exit 1
    ;;
esac

test_root="$(mktemp -d "${TMPDIR:-/tmp}/aideploy-tailscale-smoke.XXXXXX")"
cleanup() {
  rm -rf "$test_root"
}
trap cleanup EXIT

archive="$test_root/tailscale.tgz"
curl --fail --silent --show-error --location \
  --connect-timeout 10 --max-time 300 \
  --retry 4 --retry-delay 2 --retry-all-errors \
  "https://pkgs.tailscale.com/stable/tailscale_${version}_${arch}.tgz" -o "$archive"
if command -v sha256sum >/dev/null 2>&1; then
  actual="$(sha256sum "$archive" | awk '{print $1}')"
else
  actual="$(shasum -a 256 "$archive" | awk '{print $1}')"
fi
if [ "$actual" != "$expected" ]; then
  echo "Tailscale archive checksum mismatch: expected $expected, got $actual" >&2
  exit 1
fi

tar -xzf "$archive" -C "$test_root"
source_dir="$(find "$test_root" -mindepth 1 -maxdepth 1 -type d -name 'tailscale_*' -print -quit)"
test -x "$source_dir/tailscale"
test -x "$source_dir/tailscaled"
echo "Tailscale $version $arch archive: PASS"
