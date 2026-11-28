# Custom Linux headless Godot source build — M0.2 evidence

This reproduces the *kind* of source build used in the [continuation report](reports/M0.2-continuation.md), not an official Godot binary. It deliberately disables graphics, fonts, audio and accessibility and cannot verify Compatibility rendering, Windows export, offline behaviour, or hardware performance. It requires Linux x86_64, Git, Python 3 with pip, make, GCC/G++, network access to GitHub and PyPI, significant disk space and build time. The commands are a reconstruction from the recorded successful build, not a separately rerun end-to-end reproducibility test. Exact binary hashes may vary with compiler and environment; verify source identities and retain the actual output.

```sh
# Choose a new disposable directory outside the repository; do not reuse or delete user data.
WORK="$(mktemp -d)"
git clone --depth 1 --branch 4.7.2-stable https://github.com/godotengine/godot.git "$WORK/godot"
git -C "$WORK/godot" rev-parse HEAD
# Expected upstream tag commit: ed1daf0bf001b61586d9930840f2f1394092c079
git clone --depth 1 --branch pkgconf-3.0.11 https://github.com/pkgconf/pkgconf.git "$WORK/pkgconf"
git -C "$WORK/pkgconf" rev-parse HEAD
# Observed pkgconf tag commit: f4e5305910aed8100c5b51ec4c73fd8fd1cb73a9
python3 -m pip install --target "$WORK/scons" 'scons==4.8.1'
make -C "$WORK/pkgconf" -f Makefile.lite -j2 \
  SYSTEM_LIBDIR=/usr/lib/x86_64-linux-gnu SYSTEM_INCLUDEDIR=/usr/include \
  PKG_DEFAULT_PATH=/usr/lib/x86_64-linux-gnu/pkgconfig:/usr/share/pkgconfig
mkdir -p "$WORK/bin"
ln -s "$WORK/pkgconf/pkgconf-lite" "$WORK/bin/pkg-config"
(
  cd "$WORK/godot" || exit 1
  PATH="$WORK/bin:$PATH" PYTHONPATH="$WORK/scons" python3 -m SCons \
    platform=linuxbsd target=editor optimize=none debug_symbols=no lto=none \
    x11=no wayland=no vulkan=no opengl3=no alsa=no pulseaudio=no dbus=no \
    speechd=no fontconfig=no udev=no accesskit=no -j2
)
"$WORK/godot/bin/godot.linuxbsd.editor.x86_64" --version
sha256sum "$WORK/godot/bin/godot.linuxbsd.editor.x86_64"
```

The original build exited 0 and produced version `4.7.2.stable.custom_build.ed1daf0bf`; the original local binary hash is recorded in the report. The official archive hashes are upstream metadata only; official archives were not obtained or verified in this environment. To run the project checks, replace `godot` in [the spike instructions](../feasibility/godot/README.md) with the resulting executable. Import in this stripped environment reported 10 disabled-fontconfig errors and 2 theme warnings despite exit 0. Do not include these build files or binaries in Git.
