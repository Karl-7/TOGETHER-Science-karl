# Lärarhandledning: Hur bestämmer längden en pendels period?

## Kort sammanfattning

Grupper om 3-5 elever mäter perioden för en matematisk pendel vid tre längder (0,40, 0,60 och 0,80 m), tre
försök per längd. Avståndssensorn ser vikten varje gång den passerar det lägsta läget, och programmet gör om
passagerna till en period med osäkerhet. En stoppurstagning av tio svängningar ger en oberoende kontroll.
Eleverna jämför sedan båda med `T = 2π·√(L/g)` och kan som fördjupning anpassa `T = a·L^b` för att bestämma b.

## Före lektionen (10 min per station)

1. Fäst tråden ordentligt i upphängningen. En ögla över en stång som kan glida eller rulla förstör perioden.
2. Lyft sensorn på böcker till viktens höjd, minst 200 mm över bordet, riktad tvärs över svängningsplanet,
   cirka 80 mm från vikten i vila. Synfältet är en kon på 45° och sensorn rapporterar det närmaste föremålet
   var som helst i den, så bordskanten, stativet och händer måste hållas utanför konen.
3. Placera en bok eller skiva 300-400 mm bakom vikten. Utan den visar sensorn "inget mål" (32767) mellan
   passagerna, vilket programmet behandlar som saknade data.
4. Låt vikten svänga en gång utan inspelning och titta på grafen: avståndet ska sjunka till cirka 65 mm nära
   botten av varje svängning och gå tillbaka till bakgrundsvärdet nära ändlägena. Två dalar per hel svängning.

## Fysiken att lyfta fram

- **Två dalar per period.** Det vanligaste avläsningsfelet. Låt eleverna titta på vikten och grafen samtidigt
  och räkna dalarna under en hel fram-och-tillbaka-svängning.
- **Kvadratrot.** Fyra gånger längden ger dubbla perioden. Dubbla längden ger √2 ≈ 1,41 gånger.
- **Massan ingår inte.** Byt gärna till en lättare vikt av liknande storlek vid samma L.
- **Amplitud.** Vid små utslag beror T knappt på amplituden (0,2 % vid 11°). Ett medvetet utslag på 30° ger
  cirka 1,7 % längre period, vilket nätt och jämnt går att upptäcka här: ett bra samtal om modellens gränser.

## Förväntade värden (från modellen, inte mätningar)

| L (m) | Modellens T (s), g = 9,82 m/s² |
|---|---|
| 0,40 | 1,268 |
| 0,60 | 1,553 |
| 0,80 | 1,793 |

Ett väl genomfört försök brukar stämma med modellen inom cirka 1-2 %. Den vanligaste orsaken till avvikelse är
L: att mäta till viktens överkant i stället för dess mitt flyttar L 15 mm, vilket ger cirka 1,9 % i T vid
0,40 m. Om uppmätt T är längre än modellen vid alla längder, kontrollera L och amplituden först.

## Bedöma osäkerheten

- Programmet anger ett medelfel för varje sensorperiod utifrån spridningen mellan cyklerna.
- Stoppurets period (`t10 / 10`) är noggrann till ungefär ±0,02 s.
- Överensstämmelse betyder att skillnaden är jämförbar med dessa osäkerheter, inte att talen är identiska.

## Metodens begränsningar

- Varje passage måste innehålla minst två mätvärden. Standardfirmwarens 2 mätvärden per sekund missar ungefär
  hälften av passagerna, så lektionen kräver den strömmande firmwaren (15 per sekund enligt dokumentationen).
  Då får en passage två eller fler mätvärden i den rekommenderade uppställningen, men en vikt som rör sig
  snabbt genom ett brett synfält kan fortfarande missas. Programmet
  varnar när en cykel är ungefär 1,5 gånger för lång, vilket är tecknet på en missad passage.
- Perioden kräver noggrann tidsangivelse för varje mätvärde. Tills stationens tidtagning är verifierad på
  hårdvara bör sensorperioderna ses som preliminära, med stoppuret som stöd.

## Säkerhet

En liten vikt över ett bord. Håll svängningen borta från ansikten och sensorn. Avbryt om stativet vickar.
