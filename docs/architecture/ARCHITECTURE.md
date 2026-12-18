# Projectinspectie

De VS Code-extensie bezit het editorcommando en de meldingen. redhat.java beheert de server en laadt de bundel uit `contributes.javaExtensions`. JDT.LS importeert de projecten. De Java-handler leest per verzoek het model van de actieve compilatie-eenheid. Er is geen eigen index of opgeslagen projectstatus.

## Contract

| Onderdeel | Afspraak |
|---|---|
| Editorcommando | `javaStaticImport.inspectProject` leest het actieve opgeslagen Java-bestand |
| Transport | `java.execute.workspaceCommand` met commandonaam `java.staticimport.find` en één URI-string |
| Server | `JDTUtils.resolveCompilationUnit(uri)` → `getJavaProject()` |
| Resultaat | JSON-string met niet-lege `projectName` en niet-negatieve gehele `classpathEntryCount` |
| Fouten | Ongeldige argumenten of ontbrekend project geven een commandofout. De client toont de fout en retourneert `undefined`. |
| Grenzen | Eén URI per aanvraag, alleen lezen. Geen AST-zoekactie, kandidaatselectie of documentwijziging. |

Een nog lopende projectimport kan een onvolledige telling geven. Herhaal de inspectie zodra het project gereed is. Controleer bij updates van redhat.java of de interne JDT.LS-interface nog beschikbaar is.

[Sequentiediagram](inspect.mmd) · [Besluit over integratie](adr/001-jdtls.md)
