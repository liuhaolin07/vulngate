import { describe, expect, it } from "vitest";
import { JvmLockfileAdapter } from "../src/lockfiles/maven-gradle.js";

describe("JvmLockfileAdapter (Maven & Gradle)", () => {
  const adapter = new JvmLockfileAdapter();

  it("parses pom.xml dependencies and interpolates <properties> versions", () => {
    const pom = `
<project>
  <groupId>com.example</groupId>
  <artifactId>demo</artifactId>
  <version>1.0.0</version>
  <properties>
    <log4j.version>2.23.1</log4j.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.apache.logging.log4j</groupId>
      <artifactId>log4j-core</artifactId>
      <version>\${log4j.version}</version>
    </dependency>
    <dependency>
      <groupId>com.fasterxml.jackson.core</groupId>
      <artifactId>jackson-databind</artifactId>
      <version>2.18.2</version>
    </dependency>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>unresolved-dep</artifactId>
      <version>\${missing.version}</version>
    </dependency>
  </dependencies>
</project>
`;
    const deps = adapter.parse(pom, "pom.xml");
    expect(deps).toContainEqual({
      name: "log4j-core",
      version: "2.23.1",
      sourceFile: "pom.xml",
      ecosystem: "other",
    });
    expect(deps).toContainEqual({
      name: "org.apache.logging.log4j:log4j-core",
      version: "2.23.1",
      sourceFile: "pom.xml",
      ecosystem: "other",
    });
    expect(deps).toContainEqual({
      name: "jackson-databind",
      version: "2.18.2",
      sourceFile: "pom.xml",
      ecosystem: "other",
    });
    expect(deps.some((d) => d.name === "unresolved-dep")).toBe(false);
  });

  it("parses Groovy and Kotlin Gradle dependency coordinates", () => {
    const gradle = `
dependencies {
  implementation 'org.springframework.boot:spring-boot-starter-web:3.4.1'
  implementation("com.google.guava:guava:33.3.1-jre")
}
`;
    const deps = adapter.parse(gradle, "build.gradle.kts");
    expect(deps.some((d) => d.name === "spring-boot-starter-web" && d.version === "3.4.1")).toBe(true);
    expect(deps.some((d) => d.name === "guava" && d.version === "33.3.1-jre")).toBe(true);
  });
});
