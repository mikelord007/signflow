# Face detector data

`facefinder` is the unmodified v6 face detection cascade from
[Nenad Markus, pico](https://github.com/nenadmarkus/pico/blob/6ed0feb156a66965b0383fa0e1f5cf2573239567/core/facefinder)
under the included MIT license. SHA-256
`280b47a50201ab7c62d7efd4203d69d36e4a62c108bf8b702b11a7e8e2f2fae1`.

Only the desktop build embeds it. The TypeScript reader implements the
[fixed-point layout](https://github.com/nenadmarkus/pico/blob/6ed0feb156a66965b0383fa0e1f5cf2573239567/core/picornt.c)
for upright images. It locates a face locally without identifying anyone.
