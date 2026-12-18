# ADR 001 · Gebruik het projectmodel van redhat.java

**Besluit** De extensie levert één OSGi-bundel aan de bestaande Java-taalserver. Tycho bouwt tegen de vaste p2-release van JDT.LS 1.63.0. De bundel gebruikt JDK 25, passend bij de meegeleverde JDT Core.

**Reden** Maven en Gradle kunnen meerdere modules en verschillende classpaths hebben. De URI van de actieve compilatie-eenheid bepaalt welk project JDT ziet. Een eigen parser voor beide buildsystemen zou deze keuze en de resolutie van afhankelijkheden moeten dupliceren.

**Gevolgen** We tellen de entries van `getResolvedClasspath(true)`. Containers worden uitgewerkt en onopgeloste entries overgeslagen. De uitkomst is geen telling van gedeclareerde dependencies. De handler gebruikt de interne API's `JDTUtils` en `IDelegateCommandHandler`. Controleer bij een targetwijziging de bundelregistratie en beide projecttypen uit SI-04. Houd het inspectiecontract intact bij het toevoegen van zoeksuggesties.
