#!/bin/sh
set -eu
cd "$(dirname "$0")"
cp="target/classes:$(find "${MAVEN_REPO_LOCAL:-$HOME/.m2/repository}/p2/osgi/bundle" -name '*.jar' | paste -sd: -)"
javac --release 17 -cp "$cp" -d target/test-classes src/test/java/com/github/ronlievens/vscodejavastaticimport/StaticImportTest.java
java -ea -cp "target/test-classes:$cp" com.github.ronlievens.vscodejavastaticimport.StaticImportTest
