import com.android.tools.build.bundletool.commands.BuildApksCommand;
import com.android.tools.build.bundletool.model.Password;
import com.android.tools.build.bundletool.model.SigningConfiguration;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.jar.JarFile;
import java.util.zip.CRC32;

/** Standard JDK ZIP/JAR verification and the pinned bundletool API, without discovery of debug keys. */
class PlayArtifacts {
  public static void main(String[] args) {
    try {
      switch (args[0]) {
        case "archive" -> archive(Path.of(args[1]), args[2], utf8(args[3]), utf8(args[4]));
        case "signer" -> signer(Path.of(args[1]), Path.of(args[2]));
        case "apks" -> apks(args);
        default -> throw new IllegalArgumentException("Unknown inspection operation");
      }
    } catch (Exception failure) {
      // Signing-provider diagnostics can include private paths, aliases or values.
      System.err.println(failure instanceof InspectionFailure ? failure.getMessage()
          : args[0].equals("archive") ? "ZIP/JAR integrity or authentication failed."
          : "APK generation or signing configuration failed. Check the local inputs.");
      System.exit(1);
    }
  }

  private static String utf8(String encoded) {
    return new String(Base64.getDecoder().decode(encoded), StandardCharsets.UTF_8);
  }

  private static void check(boolean passed, String message) throws InspectionFailure {
    if (!passed) throw new InspectionFailure(message);
  }

  private static class InspectionFailure extends Exception {
    InspectionFailure(String message) {
      super(message);
    }
  }

  private static Properties properties(Path path) throws IOException {
    var properties = new Properties();
    try (var input = Files.newInputStream(path)) {
      properties.load(input);
    }
    return properties;
  }

  private static String fingerprint(java.security.cert.Certificate certificate) throws Exception {
    return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded()));
  }

  private static void signer(Path configuration, Path relativeTo) throws Exception {
    var properties = properties(configuration);
    var keystore = KeyStore.getInstance(
        relativeTo.resolve(properties.getProperty("storeFile")).toFile(),
        properties.getProperty("storePassword").toCharArray());
    var alias = properties.getProperty("keyAlias");
    check(keystore.isKeyEntry(alias), "The configured alias must identify an existing signing key.");
    var certificate = (X509Certificate) keystore.getCertificate(alias);
    certificate.checkValidity();
    System.out.println(fingerprint(certificate));
  }

  private static void apks(String[] args) throws Exception {
    var command = BuildApksCommand.builder()
        .setBundlePath(Path.of(args[1]))
        .setDeviceSpec(Path.of(args[2]))
        .setOutputFile(Path.of(args[3]));
    if (args.length == 5) {
      var config = Path.of(args[4]);
      var properties = properties(config);
      command.setSigningConfiguration(SigningConfiguration.extractFromKeystore(
          config.getParent().resolve(properties.getProperty("storeFile")),
          properties.getProperty("keyAlias"), password(properties, "storePassword"),
          password(properties, "keyPassword")));
    }
    command.build().execute();
  }

  private static Optional<Password> password(Properties properties, String name) {
    return Optional.of(new Password(
        () -> new KeyStore.PasswordProtection(properties.getProperty(name).toCharArray())));
  }

  // For a bundle every payload entry must have the same expected signer. An APK is
  // authenticated separately with apksigner, which supports APK signature schemes.
  private static void archive(Path path, String signer, String english, String chinese) throws Exception {
    try (var zip = new JarFile(path.toFile(), !signer.equals("apk"))) {
      var names = new HashSet<String>();
      var entries = zip.entries();
      var bytes = new byte[65536];
      while (entries.hasMoreElements()) {
        var entry = entries.nextElement();
        var name = entry.getName();
        check(!name.matches("(?s).*[\\x00-\\x1f\\\\].*") && !name.startsWith("/")
                && !Arrays.asList(name.split("/")).contains("..") && names.add(name),
            "Ambiguous or unsafe ZIP entry.");
        if (entry.isDirectory()) continue;
        var signatureMetadata = name.toUpperCase(Locale.ROOT).matches(
            "META-INF/(MANIFEST\\.MF|[^/]+\\.(SF|RSA|DSA|EC)|SIG-[^/]+)");
        if (signer.equals("unsigned")) {
          check(!signatureMetadata, "Unsigned Play output contains JAR signature metadata.");
        }
        boolean library = name.matches("(base/)?lib/[^/]+/[^/]+\\.so");
        boolean javascript = name.equals("base/assets/index.android.bundle") || name.equals("assets/index.android.bundle");
        var crc = new CRC32();
        var digest = MessageDigest.getInstance("SHA-256");
        try (var input = zip.getInputStream(entry)) {
          if (javascript || library) {
            int limit = javascript ? 32 * 1024 * 1024 : 256 * 1024 * 1024;
            check(entry.getSize() > 0 && entry.getSize() < limit, "Unexpected entry size: " + name);
            var content = input.readNBytes((int) entry.getSize() + 1);
            crc.update(content);
            if (library) {
              checkElf(content, name);
              check(!signer.equals("apk") || entry.getMethod() == 0,
                  "Generated APK compresses a native library: " + name);
              System.out.println("library\t" + name + "\t" + HexFormat.of().formatHex(digest.digest(content)));
            } else {
              checkJavascript(content, english, chinese);
            }
          } else {
            int count;
            while ((count = input.read(bytes)) != -1) crc.update(bytes, 0, count);
          }
          check(crc.getValue() == entry.getCrc(), "ZIP CRC mismatch: " + name);
        }
        if (!signatureMetadata && !signer.equals("apk") && !signer.equals("unsigned")) {
          var signers = entry.getCodeSigners();
          check(signers != null && signers.length == 1, "Missing or ambiguous JAR signer: " + name);
          var certificate = (X509Certificate) signers[0].getSignerCertPath().getCertificates().get(0);
          certificate.checkValidity();
          check(signer.equals(fingerprint(certificate)), "Unexpected upload certificate: " + name);
        }
        System.out.println("file\t" + name);
      }
    }
  }

  private static void checkJavascript(byte[] content, String english, String chinese) throws Exception {
    var table = new String(content, StandardCharsets.ISO_8859_1);
    check(table.contains(english) && (
        table.contains(new String(chinese.getBytes(StandardCharsets.UTF_16LE), StandardCharsets.ISO_8859_1))
            || table.contains(new String(chinese.getBytes(StandardCharsets.UTF_8), StandardCharsets.ISO_8859_1))),
        "Packaged JavaScript is missing a bilingual catalog sample.");
    check(!table.contains("reviewControlled") && !table.contains("memory://remilo-preview"),
        "Packaged JavaScript contains preview fixtures.");
  }

  private static void checkElf(byte[] content, String name) throws Exception {
    String invalid = "Invalid 64-bit ELF or incorrect ABI: " + name;
    var elf = ByteBuffer.wrap(content).order(ByteOrder.LITTLE_ENDIAN);
    int machine = name.contains("/arm64-v8a/") ? 183 : name.contains("/x86_64/") ? 62 : -1;
    check(content.length >= 64 && elf.getInt(0) == 0x464c457f && elf.get(4) == 2
        && elf.get(5) == 1 && elf.getShort(18) == machine, invalid);
    long offset = elf.getLong(32);
    int size = Short.toUnsignedInt(elf.getShort(54));
    int count = Short.toUnsignedInt(elf.getShort(56));
    check(offset >= 64 && offset <= content.length && size >= 56 && count > 0
        && size * (long) count <= content.length - offset, invalid);
    boolean loadable = false;
    for (int index = 0; index < count; index++) {
      int header = (int) offset + index * size;
      if (elf.getInt(header) != 1) continue; // PT_LOAD
      loadable = true;
      long alignment = elf.getLong(header + 48);
      long fileOffset = elf.getLong(header + 8);
      long address = elf.getLong(header + 16);
      check(alignment >= 16384 && Long.bitCount(alignment) == 1
          && (fileOffset & 16383) == (address & 16383),
          "ELF load segment " + index + " is not 16 KB aligned: " + name);
    }
    check(loadable, invalid);
  }
}
