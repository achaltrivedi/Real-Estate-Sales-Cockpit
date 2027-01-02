# Website fonts

Self-hosted woff2 files loaded by `../fonts.ts` through `next/font/local`, so builds never fetch from Google Fonts.
(`next/font/google` broke builds intermittently when Google answered with font URLs that had no file extension.)

| Files | Family | Source | Licence |
| --- | --- | --- | --- |
| `cormorant-garamond-*.woff2` | Cormorant Garamond, variable weight, upright + italic, latin subset | Google Fonts (v21) | [OFL-cormorant-garamond.txt](OFL-cormorant-garamond.txt) |
| `jost-latin.woff2` | Jost, variable weight, latin subset | Google Fonts | [OFL-jost.txt](OFL-jost.txt) |
| `ibm-plex-sans-arabic-*.woff2` | IBM Plex Sans Arabic 300/400/500, arabic + latin subsets | Google Fonts | [OFL-ibm-plex-sans-arabic.txt](OFL-ibm-plex-sans-arabic.txt) |

All three are licensed under the SIL Open Font License 1.1, which requires the licence to travel with the files.
