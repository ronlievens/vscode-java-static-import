# Java Static Import

Stap 1 controleert de verbinding met de Java-taalserver. Open een opgeslagen Java-bronbestand en voer **Java Static Import: Inspect Project** uit. Je krijgt de JDT-projectnaam en het aantal opgeloste classpath-entries terug. De extensie wijzigt geen code. Quick Fixes en completion staan in de [backlog](docs/backlog/backlog.md).

## Bouwen

Gebruik JDK 25 voor Maven en de taalserver, Maven 3.9.15, Node.js 22 of hoger, npm en VS Code 1.100 of hoger met **Language Support for Java by Red Hat**. Het gekozen [JDT.LS-target](https://download.eclipse.org/jdtls/milestones/1.63.0/repository/) bevat JDT Core 3.48 met JavaSE-25. De Java-versie van het geopende project mag lager liggen.

Voer in de hoofdmap uit met toegang tot npm, Maven Central en Eclipse p2.

```sh
npm install
npm run build
npm test
```

- `mvn clean package` bouwt de bundel vanuit de hoofdmap of vanuit `jdtls-plugin/`.
- `npm run build:server` bouwt de Maven-module en kopieert de JAR naar `server/jdtls-plugin-1.0.0.jar`.
- `npm run compile` compileert TypeScript naar `out/extension.js`.
- `npm run build` voert de serverbuild en TypeScript-compilatie uit. Voor F5 moet de JAR al bestaan.
- `npm test` compileert TypeScript en test de commandobrug met een gesimuleerde VS Code-API.

### Bouwen tegen de lokaal geïnstalleerde taalserver

Met `JDTLS_HOME` wijst het Maven-profiel `jdtls-local` naar de map die `plugins/` bevat. Zonder die variabele gebruikt Maven de vaste p2-release. Beide routes gebruiken Tycho. In offline modus moeten de Maven-plugins en npm-afhankelijkheden al lokaal aanwezig zijn.

Op macOS met Homebrew, een eerder gedownloade Maven 3.9.15 en redhat.java 1.58.0 voor Apple Silicon kun je in zsh de geteste route gebruiken.

```sh
export JAVA_HOME="$(brew --prefix openjdk@25)/libexec/openjdk.jdk/Contents/Home"
maven_bins=("$HOME"/.m2/wrapper/dists/apache-maven-3.9.15-bin/*/apache-maven-3.9.15/bin)
export PATH="${maven_bins[1]}:$JAVA_HOME/bin:$PATH"
export JDTLS_HOME="$HOME/.vscode/extensions/redhat.java-1.58.0-darwin-arm64/server"
mvn -version
mvn -o clean package
MAVEN_ARGS=-o npm run build
npm test
```

## Testen in VS Code

1. Open de repository, bouw beide onderdelen en start **Java Static Import** met F5.
2. Open in het nieuwe venster de projectmap van een Maven-project met `pom.xml`. Wacht tot redhat.java de import in Standard-modus afrondt.
3. Open een bestand onder `src/main/java`. Voer via het commandopalet **Java Static Import: Inspect Project** uit.
4. Controleer de projectnaam en het aantal. Herhaal met een Gradle-project met `build.gradle` of `build.gradle.kts` en een andere projectnaam.
5. Open een tekstbestand en voer het commando uit. Je hoort één waarschuwing te zien.

Het Maven-testproject `probe` gaf deze waarde terug.

```json
{"projectName":"probe","classpathEntryCount":7}
```

De telling omvat ook bronmappen en de Java-runtime. De waarde verschilt per project. JDT slaat bij deze telling onopgeloste entries over.

## Problemen oplossen

| Symptoom | Controle |
|---|---|
| Maven 3.10.2 meldt `Invalid Collect Request` | Gebruik Maven 3.9.15. De nieuwere resolver weigert de classifier `lib/ant-antlr.jar` van de geneste Ant-bundel in dit target. |
| Maven herkent `eclipse-plugin` niet | Controleer de eerste Tycho-downloadfout en de JDK in `mvn -version`. |
| Commando ontbreekt in JDT.LS | Controleer het JAR-pad, herstart de Extension Host en bekijk **Java: Open Java Language Server Log File**. |
| Geen project of geen antwoord | Open de projectmap, gebruik Standard-modus en wacht op de Maven- of Gradle-import. |
| Na een wijziging draait oude Java-code | Bouw met `npm run build:server` en herstart de Extension Host. |

Stop de debug-sessie om de ontwikkelversie uit te schakelen. Bij een geïnstalleerde versie kun je Java Static Import uitschakelen en het venster herladen. redhat.java blijft geïnstalleerd.

Zie ook de [architectuur](docs/architecture/ARCHITECTURE.md).
