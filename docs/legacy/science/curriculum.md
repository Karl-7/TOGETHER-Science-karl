# Curriculum links (Skolverket physics)

Proposed mappings from experiment packages to the Swedish physics syllabi. **None of these has been reviewed by a
teacher or by Skolverket.** Every mapping is stored in the manifests as a `CurriculumLink` with
`reviewed: false`. A mapping only says "this experiment can support teaching of this content item"; it never
claims that the experiment covers the item or that anyone has approved it.

## Sources read

Both documents were read on 2026-12-04 from Skolverket's syllabus service. Quotes below are verbatim Swedish.

| Syllabus | Code | URL read | Footer / basis |
|---|---|---|---|
| Fysik, grundskolan | GRGRFYS01 | https://syllabuswebb.skolverket.se/subject/GRGRFYS01/4/pdf | version 4 on the syllabus service (page footer shows no SKOLFS number; version 1 of the same text carries SKOLFS 2010:37) |
| Fysik, gymnasieskolan and komvux (Gy25) | FYSK | https://syllabuswebb.skolverket.se/subject/FYSK/2/pdf | SKOLFS 2024:155 |

**Open check before review:** a web search lists an amendment, SKOLFS 2025:479, to the Gy25 physics plan. It has
not been compared with the text below. Whether version 4 of GRGRFYS01 is the version in force for the
current school year has not been confirmed either. A reviewer should check both before setting `reviewed: true`.

Skolverket's own pages state: "Läroplanen Lgy25 gäller för utbildningar som börjar från och med 1 juli 2025."
(https://www.skolverket.se/undervisning/gymnasieskolan)

## Grundskolan, årskurs 7-9 (GRGRFYS01)

Content items used (headings as in the syllabus):

- *Fysiken och vardagslivet*: "Krafter, rörelser och rörelseförändringar i vardagliga situationer och hur
  kunskaper om detta kan användas, till exempel i frågor om trafiksäkerhet."
- *Fysiken och vardagslivet*: "Ljusets utbredning, reflektion och brytning i vardagliga sammanhang.
  Förklaringsmodeller för hur ögat uppfattar färg."
- *Fysiken och världsbilden*: "De fysikaliska modellernas och teoriernas användbarhet, begränsningar,
  giltighet och föränderlighet."
- *Fysikens metoder och arbetssätt*: "Systematiska undersökningar. Formulering av enkla frågeställningar,
  planering, utförande och utvärdering."
- *Fysikens metoder och arbetssätt*: "Mätningar och mätinstrument och hur de kan kombineras för att mäta
  storheter, till exempel fart, tryck och effekt."
- *Fysikens metoder och arbetssätt*: "Sambandet mellan fysikaliska undersökningar och utvecklingen av
  begrepp, modeller och teorier."

## Gymnasieskolan, Gy25 (FYSK)

Levels: Nivå 1a1 (FYSK1A10X, 100 p), Nivå 1a2 (FYSK1A20X, 50 p), Nivå 1b (FYSK1B00X, 150 p), Nivå 2
(FYSK2000X, 100 p).

- Nivå 1a1 and 1b, *Krafter och rörelse*: "Likformig och likformigt accelererad rätlinjig rörelse. Krafter och
  impuls som orsak till förändring av hastighet och rörelsemängd."
- Nivå 2, *Krafter och rörelse*: "Harmonisk svängning och centralrörelse samt tvådimensionell rörelse i
  gravitationsfält och i elektriska fält."
- All levels, *Fysikens arbetsmetoder*: "Laborationer och experiment. Insamling av data från observationer,
  mätningar och simuleringar. Formulering av frågeställningar samt planering, riskbedömning och utförande av
  systematiska undersökningar. Bearbetning av data, värdering av metod och resultat samt redovisning med olika
  uttrycksformer."
- All levels, *Fysikens arbetsmetoder*: "Beräkningar, regressionsanalys och analys av grafer.
  Storleksuppskattningar, enhetsanalys och mätnoggrannhet." (Nivå 2 adds "och felberäkningar".)
- All levels, *Fysikens arbetsmetoder*: "Fysikaliska och matematiska modeller som beskrivning av verkligheten.
  Modellers och teoriers giltighet samt det experimentella arbetets betydelse för deras utveckling över tid."

## Proposed mapping per package

| Package | GRGRFYS01 (åk 7-9) | FYSK (Gy25) |
|---|---|---|
| `mechanics.pendulum-period` | Mätningar och mätinstrument; Systematiska undersökningar; modellernas användbarhet och giltighet | Nivå 2 Harmonisk svängning; arbetsmetoder: regressionsanalys, mätnoggrannhet, modellers giltighet |
| `mechanics.hidden-length` | Sambandet mellan undersökningar och modeller | Nivå 2 Harmonisk svängning; modeller som beskrivning av verkligheten |
| `kinematics.constant-speed` | Krafter, rörelser och rörelseförändringar; mätningar … fart | Nivå 1a1/1b Likformig rätlinjig rörelse; analys av grafer |
| `engineering.repeatability-vs-distance` (and its dark-target fork) | Mätningar och mätinstrument; utvärdering | arbetsmetoder: värdering av metod och resultat, mätnoggrannhet |
| `optics.sixty-four-pixels` | Ljusets utbredning, reflektion …; mätinstrument | arbetsmetoder: insamling av data, värdering av metod |
| `computing.sampling-and-aliasing` | Mätningar och mätinstrument | Nivå 2 Harmonisk svängning (signal); arbetsmetoder: bearbetning av data, värdering av metod |
| Drafts (tilt, cooling, CO₂) | Systematiska undersökningar | arbetsmetoder | 

The drafts carry no curriculum links in their manifests until they have been tested.
