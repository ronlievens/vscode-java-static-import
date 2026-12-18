# Java Static Import · backlog

Als Java-ontwikkelaar wil ik bij een onbekende statische methode of constante meteen de juiste import kiezen. De extensie gebruikt het projectmodel van redhat.java. Stap 1 eindigt bij projectinspectie. Zoeken, Quick Fixes en completion vallen in volgende stappen.

## Prioritering

WSJF = (gebruikerswaarde + tijdkritiek + risicoreductie of nieuwe mogelijkheden) / omvang. G, T, R en O zijn relatieve schattingen op de schaal 1, 2, 3, 5, 8, 13. Kies per iteratie de hoogste score waarvan de afhankelijkheden klaar zijn. Herzie de scores na feedback of een meting. Bij gelijke scores gaat de kleinste story eerst.

| ID | Story | G | T | R | O | WSJF | Vereist |
|---|---|---:|---:|---:|---:|---:|---|
| SI-01 | Bundel bouwen en laden | 8 | 13 | 13 | 2 | 17,0 | Geen |
| SI-02 | Actief project inspecteren | 13 | 8 | 13 | 3 | 11,3 | SI-01 |
| SI-03 | Fouten herkenbaar afhandelen | 8 | 5 | 8 | 2 | 10,5 | SI-02 |
| SI-04 | Maven en Gradle bewijzen | 8 | 8 | 13 | 3 | 9,7 | SI-02 |
| SI-05 | Onbekend symbool herkennen | 13 | 8 | 8 | 5 | 5,8 | SI-03, SI-04 |
| SI-06 | Statische leden vinden | 13 | 8 | 13 | 8 | 4,3 | SI-05 |
| SI-07 | Quick Fix toepassen | 13 | 5 | 3 | 5 | 4,2 | SI-06 |
| SI-08 | Meerdere kandidaten vergelijken | 8 | 3 | 1 | 3 | 4,0 | SI-07 |
| SI-09 | Verouderde resultaten negeren | 8 | 3 | 8 | 5 | 3,8 | SI-06 |
| SI-10 | VSIX en compatibiliteit controleren | 5 | 3 | 3 | 3 | 3,7 | SI-08, SI-09 |
| SI-11 | Aanvullen tijdens typen | 8 | 2 | 3 | 8 | 1,6 | SI-08, SI-09 |

## Werkwijze

Leg per scenario eerst de invoer en verwachte uitvoer vast. Schrijf een test die faalt om de beschreven reden. Bouw de kleinste wijziging die de test laat slagen. Refactor en draai alle regressietests. Een story is klaar als de acceptatiecriteria aantoonbaar slagen en het bijbehorende contract en de testinstructies actueel zijn. Een geblokkeerde test blijft open.

## Stap 1 · Walking skeleton

### SI-01 · Bundel bouwen en laden

Als beheerder wil ik één JAR naast de TypeScript-extensie leveren zodat redhat.java de plugin bij het opstarten kan laden.

- **Eerste test** Verwijder de bundel uit een tijdelijke build en laat de controle op het pad in `contributes.javaExtensions` falen.
- **Acceptatie** Een schone checkout bouwt met `mvn clean package` en na `npm install` met `npm run build`. De JAR in `server/` bevat het manifest, `plugin.xml` en de handlerclass. De standaardserver meldt `java.staticimport.find` als beschikbaar commando. Er start geen tweede taalserver.

### SI-02 · Actief project inspecteren

Als ontwikkelaar wil ik zien welk project mijn bestand bezit en hoeveel classpath-entries JDT heeft opgelost.

- **Eerste test** Open een bestand onder een pad met spaties. Controleer dat de TypeScript-handler exact één gecodeerde bestands-URI doorgeeft aan `java.execute.workspaceCommand` met `java.staticimport.find`.
- **Acceptatie** De melding en de commandoreturn zijn dezelfde JSON-string. Na parsen is `projectName` gelijk aan `IJavaProject.getElementName()` en `classpathEntryCount` gelijk aan `getResolvedClasspath(true).length`. Nul is geldig. Bronbestanden blijven ongewijzigd.

### SI-03 · Fouten herkenbaar afhandelen

Als ontwikkelaar wil ik weten waarom inspectie mislukt en wanneer ik opnieuw kan proberen.

- **Eerste test** Roep het commando aan zonder editor, met een onopgeslagen document en met een tekstbestand. Verwacht telkens één waarschuwing en nul serveraanroepen.
- **Acceptatie** Een ontbrekend project, een onbeschikbare server of ongeldige JSON geeft één foutmelding en geen succeswaarde. Een volgende poging na projectimport werkt zonder herstart. Een aanvraag zonder URI levert een argumentfout op.

### SI-04 · Maven en Gradle bewijzen

Als maintainer wil ik dezelfde inspectie in beide buildsystemen testen zodat modules elkaars classpath niet overnemen.

- **Eerste test** Start de Extension Host met twee kleine projecten met verschillende namen en afhankelijkheden. Laat de test falen als beide bestanden dezelfde projectnaam opleveren.
- **Acceptatie** Maven en Gradle leveren elk hun eigen naam. Voeg aan één project een lokale JAR zonder transitieve afhankelijkheden toe en herlaad. Alleen daar stijgt de telling met één. Herhaal met een bestand in een submodule. Bewaar serverversie en uitkomsten bij de test.

## Stap 2 · Eerste bruikbare Quick Fix

### SI-05 · Onbekend symbool herkennen

Als ontwikkelaar wil ik alleen suggesties voor een onopgeloste referentie op de cursor.

- **Eerste test** Markeer het bereik van `assertEquals` in `assertEquals(1, actual)` en verwacht de naam, soort methode en twee argumenten. Verwacht voor `PI` in `double x = PI;` de soort veld.
- **Acceptatie** Alleen het gevraagde bereik telt. Commentaar, strings, gekwalificeerde aanroepen en al opgeloste namen leveren geen kandidaten. Leg een afzonderlijk zoekcontract vast dat de inspectie uit SI-02 behoudt.

### SI-06 · Statische leden vinden

Als ontwikkelaar wil ik uitsluitend toegankelijke leden uit de classpath van de actieve module zien.

- **Eerste test** Maak een bibliotheek met een publieke statische methode, een gelijknamige instantiemethode in een andere klasse en een privéconstante. Verwacht uitsluitend de publieke statische kandidaat.
- **Acceptatie** Filter op naam, zichtbaarheid, soort en toepasselijke argumenten. Vind ook publieke statische velden. Sluit testafhankelijkheden uit voor productiecode. Groepeer overloads met hetzelfde importpad. Een project zonder de bibliotheek krijgt een lege lijst.

### SI-07 · Quick Fix toepassen

Als ontwikkelaar wil ik via Quick Fix één expliciete statische import toevoegen.

- **Eerste test** Vergelijk de volledige Java-bron voor en na het kiezen van `import static java.lang.Math.PI;`. Alleen de importsectie mag wijzigen.
- **Acceptatie** Behoud package, commentaar, regelafbrekingen en importvolgorde. Voeg geen duplicaat toe bij een bestaande expliciete of dekkende wildcardimport. Na compilatie verdwijnt de oorspronkelijke fout. Eén Undo herstelt het bestand.

### SI-08 · Meerdere kandidaten vergelijken

Als ontwikkelaar wil ik bij naamconflicten zelf de klasse kiezen.

- **Eerste test** Definieer `a.Check.ok` en `b.Check.ok` met gelijke signatuur en verwacht twee onderscheidbare acties in stabiele volgorde.
- **Acceptatie** Toon per actie het volledige importpad. Annuleren wijzigt niets. Selectie importeert alleen het gekozen lid. Bied geen import aan die een bestaande aanroep ambigu maakt.

## Stap 3 · Betrouwbaarheid en completion

### SI-09 · Verouderde resultaten negeren

Als ontwikkelaar wil ik door kunnen typen zonder dat een oude zoekactie mijn nieuwe tekst wijzigt.

- **Eerste test** Vertraag antwoord A, wijzig de documentversie en lever antwoord B vóór A. Alleen B mag zichtbaar zijn.
- **Acceptatie** Annuleren stopt de zoekactie en geeft geen foutmelding. Een gewijzigde classpath levert na refresh actuele kandidaten. Meet de p95-responstijd over 100 warme aanvragen op een vastgelegde fixture. Gebruik 250 ms als eerste te toetsen streefwaarde.

### SI-10 · VSIX en compatibiliteit controleren

Als beheerder wil ik vóór distributie weten of de verpakte extensie met de ondersteunde versies werkt.

- **Eerste test** Bouw een VSIX zonder JAR in een tijdelijke map. De pakketcontrole moet falen voordat installatie start.
- **Acceptatie** CI bouwt een schoon pakket en test installatie, SI-02 en SI-07 in Maven en Gradle met de vastgelegde en de nieuwste ondersteunde redhat.java. Schakel de extensie uit, herstart en controleer dat gewone Java-completion blijft werken.

### SI-11 · Aanvullen tijdens typen

Als ontwikkelaar wil ik een statisch lid kunnen aanvullen en tegelijk importeren.

- **Eerste test** Typ `assertEqu` met een beschikbare JUnit-afhankelijkheid en kies `assertEquals`. Controleer vervangingsbereik en import als één bewerking.
- **Acceptatie** Eén suggestie per uniek importpad, zonder dubbele suggesties van redhat.java. Annuleren of uitschakelen van deze functie laat tekst en bestaande Quick Fixes intact. Verifieer ook een veld en een bestand zonder kandidaten.
