# Notices for what the fastfetch executables contain

fastfetch's release archives carry only fastfetch's own `LICENSE`, which is copied unchanged into
every package. The files here add the notices for components its executables embed or ship
without one. Each is copied into every platform package, under `licenses/`.

| File | Component | License | Source |
| --- | --- | --- | --- |
| `yyjson.txt` | yyjson, the JSON parser | MIT | <https://github.com/ibireme/yyjson> |
| `libsixel.txt` | libsixel, image output | MIT | fastfetch's `src/3rdparty/sixel/LICENSE` |
| `amd-adl-sdk.txt` | AMD Display Library SDK | MIT | fastfetch's `src/3rdparty/display-library/adl_sdk.h` |
| `lua.txt` | `lua55.dll`, next to the Windows executable | MIT | <https://www.lua.org/license.html> |
| `pawnio.txt`, `COPYING.LGPL-2.1` | PawnIO module inside the Windows executable | LGPL-2.1-or-later | fastfetch's `src/3rdparty/pawnio/` |

widecharwidth, whose tables the executables embed, is public domain and needs no notice.
