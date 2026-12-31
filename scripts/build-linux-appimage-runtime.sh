#!/usr/bin/env bash
# Build the upstream static Type 2 runtime with liblzma for our xz AppImage.
# Invoked in an empty private build directory, never in the checkout.
set -euo pipefail
test "$(uname -sm)" = 'Linux x86_64'
version=fedfad51acc2860b2916a1eef32ba4a500ff31ef
base=bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab
root="$PWD"
mkdir source
cd source
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0
git init -q
git -c credential.helper= fetch --depth=1 https://github.com/AppImage/type2-runtime.git "$version"
git -c core.hooksPath=/dev/null checkout --detach FETCH_HEAD
test "$(git rev-parse HEAD)" = "$version"

# Keep the upstream SHA-256 checks for the two downloaded libraries.
deps=scripts/common/install-dependencies.sh
grep -q 70589cfd5e1cff7ccd6ac91c86c01be340b227285c5e200baa284e401eea2ca0 "$deps"
grep -q db0238c5981dabbd80ee09ae15387f390091668ca060a7bc38047912491443d3 "$deps"
sed -i "s/^FROM alpine:3.21$/FROM alpine:3.21@sha256:$base/" scripts/docker/Dockerfile
grep -Fx "FROM alpine:3.21@sha256:$base" scripts/docker/Dockerfile
sed -i 's/mimalloc-dev$/mimalloc-dev xz-dev xz-static/' scripts/docker/Dockerfile
sed -i 's/-lmimalloc$/-lmimalloc -llzma/' src/runtime/Makefile
echo "$version" > src/runtime/version
cat >> "$deps" <<'EOF'

mkdir -p /notices/libfuse /notices/squashfuse
cp fuse-3.15.0/LICENSE fuse-3.15.0/LGPL2.txt /notices/libfuse/
cp squashfuse-0.5.2/LICENSE* /notices/squashfuse/
EOF
docker build --iidfile "$root/image-id" -f scripts/docker/Dockerfile .
docker run --rm --network=none --user "$(id -u):$(id -g)" -v "$PWD:/src" -w /src \
  "$(cat "$root/image-id")" bash -ec 'bash scripts/build-runtime.sh && cp -r /notices out/notices'
install -m755 out/runtime-x86_64 "$root/runtime-x64"
cp -r out/notices "$root/notices"
cp LICENSE "$root/notices/LICENSE-type2-runtime"
cp "$0" "$root/notices/build-linux-appimage-runtime.sh"
sha256sum "$root/runtime-x64"
